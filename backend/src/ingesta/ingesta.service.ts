import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG } from '../infra.module.js';
import { ConsumosService } from '../consumos/consumos.service.js';
import { MetodosService, type Metodo } from '../metodos/metodos.service.js';
import { coincideOrigen, leerCorreo, type Lectura } from './parser.js';

export interface Correo {
  mensaje_id: string;
  remitente: string;
  asunto: string;
  texto: string;
}

type Resultado = { estado: 'registrado' | 'duplicado' | 'ignorado' | 'error'; detalle: string | null };

@Injectable()
export class IngestaService {
  constructor(
    @Inject(PG) private pg: Pool,
    private metodos: MetodosService,
    private consumos: ConsumosService,
  ) {}

  private async activos() {
    return (await this.metodos.listar()).filter((m) => m.activo && m.lectura === 'correo' && m.formato);
  }

  // Remitentes que n8n debe buscar en el correo.
  async filtros() {
    const remitentes = [...new Set((await this.activos()).map((m) => m.formato!.remitente))];
    return { remitentes, consulta: remitentes.length ? `from:(${remitentes.join(' OR ')})` : '' };
  }

  private interpretar(c: Correo, metodos: Metodo[]) {
    const candidatos = metodos.filter((m) => coincideOrigen(m.formato!, c.remitente, c.asunto));
    if (candidatos.length === 0) {
      return { estado: 'ignorado' as const, detalle: 'ningún método de pago coincide con el remitente y asunto' };
    }
    let fallo: { metodo: Metodo; errores: string[] } | null = null;
    for (const metodo of candidatos) {
      const lectura: Lectura = leerCorreo(c.texto, metodo.formato!);
      // Con dos tarjetas del mismo banco, los últimos 4 dígitos deciden.
      if (metodo.ultimos4 && lectura.ultimos4 && metodo.ultimos4 !== lectura.ultimos4) continue;
      if (lectura.errores.length === 0) return { estado: 'registrado' as const, metodo, lectura };
      fallo ??= { metodo, errores: lectura.errores };
    }
    if (fallo) return { estado: 'error' as const, metodo: fallo.metodo, detalle: fallo.errores.join('; ') };
    return { estado: 'ignorado' as const, detalle: 'la tarjeta del correo no está registrada' };
  }

  // Idempotente por mensaje_id: releer un correo ya registrado no crea otro consumo.
  async recibir(c: Correo): Promise<Resultado> {
    const r = this.interpretar(c, await this.activos());
    const metodo = 'metodo' in r ? r.metodo! : null;
    if (r.estado === 'registrado') await this.metodos.asegurarCiclos(metodo!, r.lectura.fecha!.slice(0, 10));
    const detalle = 'detalle' in r ? r.detalle! : null;

    const cliente = await this.pg.connect();
    let nuevo = false;
    try {
      await cliente.query('BEGIN');
      await cliente.query(
        `INSERT INTO app.notificaciones (mensaje_id, remitente, asunto, estado)
         VALUES ($1, $2, $3, 'ignorado') ON CONFLICT (mensaje_id) DO NOTHING`,
        [c.mensaje_id, c.remitente, c.asunto],
      );
      // El bloqueo de la fila evita que dos envíos simultáneos registren el consumo dos veces.
      const { rows } = await cliente.query(
        `SELECT id, estado FROM app.notificaciones WHERE mensaje_id = $1 FOR UPDATE`,
        [c.mensaje_id],
      );
      const { id, estado } = rows[0] as { id: number; estado: string };
      if (estado === 'registrado') {
        await cliente.query('COMMIT');
        return { estado: 'duplicado', detalle: null };
      }
      await cliente.query(
        `UPDATE app.notificaciones SET texto = $2, estado = $3, detalle = $4, metodo_id = $5 WHERE id = $1`,
        // Solo se guarda el cuerpo si hay algo que corregir: otros correos del banco pueden traer códigos.
        [id, r.estado === 'ignorado' ? null : c.texto, r.estado, detalle, metodo?.id ?? null],
      );
      if (r.estado === 'registrado') {
        const l = r.lectura;
        await cliente.query(
          `INSERT INTO app.consumos_ingesta
             (metodo_id, notificacion_id, fecha, establecimiento, monto, moneda, nro_operacion)
           VALUES ($1, $2, ($3::timestamp AT TIME ZONE 'America/Lima'), $4, $5, $6, $7)`,
          [metodo!.id, id, l.fecha, l.establecimiento, l.monto, l.moneda, l.operacion],
        );
        nuevo = true;
      }
      await cliente.query('COMMIT');
    } catch (e) {
      await cliente.query('ROLLBACK');
      throw e;
    } finally {
      cliente.release();
    }
    if (nuevo) await this.consumos.invalidar();
    await this.pg.query(
      `UPDATE app.notificaciones SET texto = NULL
        WHERE texto IS NOT NULL AND recibido_en < now() - interval '90 days'`,
    );
    return { estado: r.estado, detalle };
  }

  // Correos que no terminaron en un consumo (30 como máximo, primero los que fallaron).
  async pendientes() {
    const { rows } = await this.pg.query(
      `SELECT id, remitente, asunto, texto, estado, detalle,
              to_char(recibido_en AT TIME ZONE 'America/Lima', 'YYYY-MM-DD"T"HH24:MI') AS recibido
         FROM app.notificaciones WHERE estado <> 'registrado'
        ORDER BY (estado = 'error') DESC, recibido_en DESC, id DESC LIMIT 30`,
    );
    return rows;
  }

  async reprocesar(id: number) {
    const { rows } = await this.pg.query(
      `SELECT mensaje_id, remitente, asunto, texto FROM app.notificaciones WHERE id = $1 AND texto IS NOT NULL`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('correo no encontrado');
    return this.recibir(rows[0] as Correo);
  }
}
