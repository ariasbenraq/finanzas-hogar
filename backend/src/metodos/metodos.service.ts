import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { PG } from '../infra.module.js';
import { PresupuestoService } from '../presupuesto/presupuesto.service.js';
import type { Formato } from '../ingesta/parser.js';
import { cicloDe, fechaPago, periodoDe, sumarDias, sumarMeses, type ReglaCiclo } from './ciclos.js';

export interface MetodoDatos extends ReglaCiclo {
  nombre: string;
  banco: string;
  tipo: 'credito' | 'debito';
  ultimos4: string | null;
  linea_credito: number | null;
  moneda_linea: 'S' | 'D';
  presupuesto: number | null;
  color: string;
  activo: boolean;
  formato: Formato | null;
}

export interface Metodo extends MetodoDatos {
  id: number;
  lectura: 'externa' | 'correo';
  es_principal: boolean;
}

export const SQL_HOY = `(now() AT TIME ZONE 'America/Lima')::date::text`;

const COLUMNAS = `id, nombre, banco, tipo, ultimos4, linea_credito::float8 AS linea_credito, moneda_linea,
  dia_corte, pago_modo, pago_valor, presupuesto::float8 AS presupuesto, lectura, formato, color,
  es_principal, activo`;

const CAMPOS = [
  'nombre', 'banco', 'tipo', 'ultimos4', 'linea_credito', 'moneda_linea', 'dia_corte', 'pago_modo',
  'pago_valor', 'presupuesto', 'color', 'activo', 'formato',
] as const;

@Injectable()
export class MetodosService {
  constructor(
    @Inject(PG) private pg: Pool,
    private presupuesto: PresupuestoService,
  ) {}

  async listar(): Promise<Metodo[]> {
    const { rows } = await this.pg.query(
      `SELECT ${COLUMNAS} FROM app.metodos_pago ORDER BY es_principal DESC, id`,
    );
    return rows as Metodo[];
  }

  // Sin id devuelve la tarjeta principal.
  async obtener(id: number | null): Promise<Metodo> {
    const { rows } = await this.pg.query(
      `SELECT ${COLUMNAS} FROM app.metodos_pago WHERE ${id == null ? 'es_principal' : 'id = $1'}`,
      id == null ? [] : [id],
    );
    if (!rows[0]) throw new NotFoundException('método de pago no encontrado');
    return rows[0] as Metodo;
  }

  private async transaccion<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pg.connect();
    try {
      await c.query('BEGIN');
      const res = await fn(c);
      await c.query('COMMIT');
      return res;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }

  // Completa los ciclos que falten para cubrir `fecha` (por defecto hoy) y los 12 meses siguientes.
  // Los ciclos existentes no se tocan; los nuevos empiezan el día siguiente al cierre del anterior.
  async asegurarCiclos(m: Metodo, fecha?: string): Promise<void> {
    const { rows: hoyRows } = await this.pg.query(`SELECT ${SQL_HOY} AS hoy`);
    const hoy = hoyRows[0].hoy as string;
    const objetivo = fecha ?? hoy;
    const desde = periodoDe(objetivo < hoy ? objetivo : hoy, m.dia_corte);
    const hasta = sumarMeses(periodoDe(objetivo > hoy ? objetivo : hoy, m.dia_corte), 12);
    const { rows } = await this.pg.query(
      `SELECT periodo::text AS periodo, cierre::text AS cierre FROM app.ciclos WHERE metodo_id = $1`,
      [m.id],
    );
    const cierres = new Map<string, string>(rows.map((r) => [r.periodo, r.cierre]));
    for (let p = desde; p <= hasta; p = sumarMeses(p, 1)) {
      if (cierres.has(p)) continue;
      const c = cicloDe(p, m);
      const previo = cierres.get(sumarMeses(p, -1));
      if (previo) c.inicio = sumarDias(previo, 1);
      await this.pg.query(
        `INSERT INTO app.ciclos (metodo_id, periodo, inicio, cierre, pago) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (metodo_id, periodo) DO NOTHING`,
        [m.id, c.periodo, c.inicio, c.cierre, c.pago],
      );
      cierres.set(p, c.cierre);
    }
  }

  // Aplica el día de corte y la regla de pago a los ciclos aún abiertos; los cerrados no cambian.
  async recalcularAbiertos(m: Metodo, anio?: number): Promise<number> {
    return this.transaccion(async (c) => {
      const { rows } = await c.query(
        `SELECT periodo::text AS periodo FROM app.ciclos
          WHERE metodo_id = $1 AND cierre >= ${SQL_HOY}::date
            AND ($2::int IS NULL OR EXTRACT(YEAR FROM periodo) = $2)
          ORDER BY periodo FOR UPDATE`,
        [m.id, anio ?? null],
      );
      for (const { periodo } of rows as { periodo: string }[]) {
        const { cierre } = cicloDe(periodo, m);
        await c.query(
          `UPDATE app.ciclos SET cierre = $3, pago = $4 WHERE metodo_id = $1 AND periodo = $2`,
          [m.id, periodo, cierre, fechaPago(cierre, m)],
        );
      }
      await c.query(
        `UPDATE app.ciclos c SET inicio = p.cierre + 1
           FROM app.ciclos p
          WHERE c.metodo_id = $1 AND p.metodo_id = $1
            AND p.periodo = (c.periodo - interval '1 month')::date
            AND c.cierre >= ${SQL_HOY}::date`,
        [m.id],
      );
      return rows.length;
    });
  }

  private valores(d: MetodoDatos) {
    return CAMPOS.map((k) => (k === 'formato' && d.formato ? JSON.stringify(d.formato) : d[k]));
  }

  private async nombreLibre(nombre: string, exceptoId: number | null) {
    const { rows } = await this.pg.query(
      `SELECT 1 FROM app.metodos_pago WHERE lower(btrim(nombre)) = lower($1) AND ($2::int IS NULL OR id <> $2)`,
      [nombre, exceptoId],
    );
    if (rows.length > 0) throw new BadRequestException('Ya existe un método de pago con ese nombre');
  }

  async crear(d: MetodoDatos): Promise<Metodo> {
    if (!d.formato) throw new BadRequestException('define el formato del correo');
    await this.nombreLibre(d.nombre, null);
    const rows = await this.presupuesto.conBloqueo(async (c) => {
      await this.presupuesto.validarTarjeta(c, null, d.presupuesto, d.activo);
      const res = await c.query(
        `INSERT INTO app.metodos_pago (${CAMPOS.join(', ')}, lectura)
         VALUES (${CAMPOS.map((_, i) => `$${i + 1}`).join(', ')}, 'correo') RETURNING id`,
        this.valores(d),
      );
      return res.rows;
    });
    const m = await this.obtener(rows[0].id);
    await this.asegurarCiclos(m);
    return m;
  }

  async actualizar(id: number, d: MetodoDatos): Promise<Metodo> {
    const antes = await this.obtener(id);
    if (antes.lectura === 'correo' && !d.formato) throw new BadRequestException('define el formato del correo');
    if (antes.es_principal && !d.activo) {
      throw new BadRequestException('la tarjeta principal no se puede desactivar');
    }
    await this.nombreLibre(d.nombre, id);
    await this.presupuesto.conBloqueo(async (c) => {
      await this.presupuesto.validarTarjeta(c, id, d.presupuesto, d.activo);
      await c.query(
        `UPDATE app.metodos_pago SET ${CAMPOS.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
        [id, ...this.valores(d)],
      );
    });
    const m = await this.obtener(id);
    if (antes.dia_corte !== m.dia_corte || antes.pago_modo !== m.pago_modo || antes.pago_valor !== m.pago_valor) {
      await this.recalcularAbiertos(m);
    }
    return m;
  }

  async eliminar(id: number) {
    const m = await this.obtener(id);
    if (m.es_principal) throw new BadRequestException('la tarjeta principal no se puede eliminar');
    const { rows } = await this.pg.query(`SELECT 1 FROM app.consumos_ingesta WHERE metodo_id = $1 LIMIT 1`, [id]);
    if (rows.length > 0) {
      throw new BadRequestException('tiene movimientos registrados: desactívala en lugar de eliminarla');
    }
    await this.pg.query(`DELETE FROM app.metodos_pago WHERE id = $1`, [id]);
    return { ok: true };
  }
}
