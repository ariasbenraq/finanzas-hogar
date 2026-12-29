import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG } from '../infra.module.js';
import { MetodosService } from '../metodos/metodos.service.js';
import { ConsumosService } from './consumos.service.js';

export interface EfectivoDatos {
  fecha: string; // YYYY-MM-DDTHH:mm, hora de Lima
  establecimiento: string;
  monto: number;
  moneda: 'S' | 'D';
  nota: string | null;
  categoria_id: number | null;
}

@Injectable()
export class GestionService {
  constructor(
    @Inject(PG) private pg: Pool,
    private consumos: ConsumosService,
    private metodos: MetodosService,
  ) {}

  // ---------- Categorías ----------
  async categorias() {
    const { rows } = await this.pg.query(`SELECT id, nombre FROM app.categorias ORDER BY lower(nombre)`);
    return rows as { id: number; nombre: string }[];
  }

  // Gasto del ciclo por categoría (todas las tarjetas y el efectivo) junto a sus límites.
  async gastoCategorias(pedido?: string) {
    const periodo = pedido ?? (await this.consumos.periodoActual((await this.consumos.ambito()).metodo));
    const [{ rows: categorias }, { rows: sin }, { rows: config }] = await Promise.all([
      this.pg.query(
        `SELECT k.id, k.nombre, k.limite::float8 AS limite, k.limite_usd::float8 AS limite_usd,
                COALESCE(SUM(m.monto) FILTER (WHERE m.moneda = 'S'), 0)::float8 AS gastado,
                COALESCE(SUM(m.monto) FILTER (WHERE m.moneda = 'D'), 0)::float8 AS gastado_usd
           FROM app.categorias k
           LEFT JOIN (app.consumo_categoria cc
                      JOIN app.v_movimientos m ON m.clave = cc.movimiento_clave AND m.periodo = $1::date)
             ON cc.categoria_id = k.id
          GROUP BY k.id ORDER BY lower(k.nombre)`,
        [periodo],
      ),
      this.pg.query(
        `SELECT COALESCE(SUM(m.monto) FILTER (WHERE m.moneda = 'S'), 0)::float8 AS gastado,
                COALESCE(SUM(m.monto) FILTER (WHERE m.moneda = 'D'), 0)::float8 AS gastado_usd
           FROM app.v_movimientos m
           LEFT JOIN app.consumo_categoria cc ON cc.movimiento_clave = m.clave
          WHERE m.periodo = $1::date AND cc.categoria_id IS NULL`,
        [periodo],
      ),
      this.pg.query(`SELECT valor::float8 AS monto FROM app.config WHERE clave = 'presupuesto_tarjeta_soles'`),
    ]);
    return { periodo, presupuesto: config[0]?.monto ?? null, categorias, sin_categoria: sin[0] };
  }

  async guardarLimite(id: number, limite: number | null, limiteUsd: number | null) {
    const { rowCount } = await this.pg.query(
      `UPDATE app.categorias SET limite = $2, limite_usd = $3 WHERE id = $1`,
      [id, limite, limiteUsd],
    );
    if (!rowCount) throw new NotFoundException('categoría no encontrada');
    return { ok: true };
  }

  private async existeNombre(nombre: string, exceptoId: number | null) {
    const { rows } = await this.pg.query(
      `SELECT 1 FROM app.categorias WHERE lower(btrim(nombre)) = lower($1) AND ($2::int IS NULL OR id <> $2)`,
      [nombre, exceptoId],
    );
    if (rows.length > 0) throw new BadRequestException('Ya existe una categoría con ese nombre');
  }

  async crearCategoria(nombre: string) {
    await this.existeNombre(nombre, null);
    const { rows } = await this.pg.query(
      `INSERT INTO app.categorias (nombre) VALUES ($1) RETURNING id, nombre`,
      [nombre],
    );
    return rows[0];
  }

  async renombrarCategoria(id: number, nombre: string) {
    await this.existeNombre(nombre, id);
    const { rows } = await this.pg.query(
      `UPDATE app.categorias SET nombre = $2 WHERE id = $1 RETURNING id, nombre`,
      [id, nombre],
    );
    if (rows.length === 0) throw new NotFoundException('categoría no encontrada');
    await this.consumos.invalidar();
    return rows[0];
  }

  async eliminarCategoria(id: number) {
    const { rowCount } = await this.pg.query(`DELETE FROM app.categorias WHERE id = $1`, [id]);
    if (!rowCount) throw new NotFoundException('categoría no encontrada');
    await this.consumos.invalidar();
    return { ok: true };
  }

  async asignarCategoria(clave: string, categoriaId: number | null) {
    const esMov = /^(c|e|n):\d+$/.test(clave);
    if (!esMov) throw new BadRequestException('clave de movimiento inválida');
    if (categoriaId == null) {
      await this.pg.query(`DELETE FROM app.consumo_categoria WHERE movimiento_clave = $1`, [clave]);
    } else {
      const { rows } = await this.pg.query(`SELECT 1 FROM app.categorias WHERE id = $1`, [categoriaId]);
      if (rows.length === 0) throw new NotFoundException('categoría no encontrada');
      await this.pg.query(
        `INSERT INTO app.consumo_categoria (movimiento_clave, categoria_id) VALUES ($1, $2)
         ON CONFLICT (movimiento_clave) DO UPDATE SET categoria_id = EXCLUDED.categoria_id`,
        [clave, categoriaId],
      );
    }
    await this.consumos.invalidar();
    return { ok: true };
  }

  // ---------- Efectivo ----------
  private async validarCategoria(id: number | null) {
    if (id == null) return;
    const { rows } = await this.pg.query(`SELECT 1 FROM app.categorias WHERE id = $1`, [id]);
    if (rows.length === 0) throw new BadRequestException('categoría inexistente');
  }

  private async guardarCategoriaEfectivo(id: number, categoriaId: number | null) {
    await this.asignarCategoria(`e:${id}`, categoriaId);
  }

  async crearEfectivo(d: EfectivoDatos) {
    await this.validarCategoria(d.categoria_id);
    const { rows } = await this.pg.query(
      `INSERT INTO app.gastos_efectivo (fecha, establecimiento, monto, moneda, nota)
       VALUES (($1::timestamp AT TIME ZONE 'America/Lima'), $2, $3, $4, $5) RETURNING id`,
      [d.fecha, d.establecimiento, d.monto, d.moneda, d.nota],
    );
    const id = rows[0].id as number;
    await this.guardarCategoriaEfectivo(id, d.categoria_id);
    await this.consumos.invalidar();
    return { id, clave: `e:${id}` };
  }

  async actualizarEfectivo(id: number, d: EfectivoDatos) {
    await this.validarCategoria(d.categoria_id);
    const { rowCount } = await this.pg.query(
      `UPDATE app.gastos_efectivo
         SET fecha = ($2::timestamp AT TIME ZONE 'America/Lima'),
             establecimiento = $3, monto = $4, moneda = $5, nota = $6
       WHERE id = $1`,
      [id, d.fecha, d.establecimiento, d.monto, d.moneda, d.nota],
    );
    if (!rowCount) throw new NotFoundException('gasto no encontrado');
    await this.guardarCategoriaEfectivo(id, d.categoria_id);
    await this.consumos.invalidar();
    return { id, clave: `e:${id}` };
  }

  async eliminarEfectivo(id: number) {
    const { rowCount } = await this.pg.query(`DELETE FROM app.gastos_efectivo WHERE id = $1`, [id]);
    if (!rowCount) throw new NotFoundException('gasto no encontrado');
    await this.pg.query(`DELETE FROM app.consumo_categoria WHERE movimiento_clave = $1`, [`e:${id}`]);
    await this.consumos.invalidar();
    return { ok: true };
  }

  // ---------- Cortes de ciclo ----------
  // Cambia el cierre (y opcionalmente el pago) de un solo ciclo; el siguiente empieza el día después.
  async cambiarCorte(metodoId: number, periodo: string, cierre: string, pago: string | null) {
    const cliente = await this.pg.connect();
    try {
      await cliente.query('BEGIN');
      const { rows } = await cliente.query(
        `SELECT inicio::text AS inicio FROM app.ciclos WHERE periodo = $1::date AND metodo_id = $2 FOR UPDATE`,
        [periodo, metodoId],
      );
      if (rows.length === 0) throw new NotFoundException('ciclo no encontrado');
      if (cierre < rows[0].inicio) throw new BadRequestException('el cierre no puede ser anterior al inicio del ciclo');
      const { rows: sig } = await cliente.query(
        `SELECT periodo::text AS periodo, cierre::text AS cierre FROM app.ciclos
         WHERE periodo = ($1::date + interval '1 month')::date AND metodo_id = $2 FOR UPDATE`,
        [periodo, metodoId],
      );
      if (sig[0] && cierre >= sig[0].cierre) {
        throw new BadRequestException('el cierre debe ser anterior al cierre del ciclo siguiente');
      }
      await cliente.query(
        `UPDATE app.ciclos SET cierre = $2::date, pago = COALESCE($3::date, pago) WHERE periodo = $1::date AND metodo_id = $4`,
        [periodo, cierre, pago, metodoId],
      );
      if (sig[0]) {
        await cliente.query(
          `UPDATE app.ciclos SET inicio = ($2::date + 1) WHERE periodo = $1::date AND metodo_id = $3`,
          [sig[0].periodo, cierre, metodoId],
        );
      }
      await cliente.query('COMMIT');
    } catch (e) {
      await cliente.query('ROLLBACK');
      throw e;
    } finally {
      cliente.release();
    }
    await this.consumos.invalidar();
    return { ok: true };
  }

  // Aplica un día de corte a todos los ciclos aún abiertos del año; los ciclos cerrados no cambian.
  async cambiarCorteAnio(metodoId: number, anio: number, dia: number) {
    const metodo = await this.metodos.obtener(metodoId);
    await this.pg.query(`UPDATE app.metodos_pago SET dia_corte = $2 WHERE id = $1`, [metodoId, dia]);
    const n = await this.metodos.recalcularAbiertos({ ...metodo, dia_corte: dia }, anio);
    await this.consumos.invalidar();
    return { ok: true, ciclos_actualizados: n };
  }
}
