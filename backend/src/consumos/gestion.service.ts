import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { PG } from '../infra.module.js';
import { MetodosService } from '../metodos/metodos.service.js';
import { GASTOS } from './categoria.js';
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

  // Gasto del ciclo por categoría junto a sus límites. Solo las tarjetas cuentan contra el
  // presupuesto; el efectivo va aparte. "anterior" es el ciclo previo hasta el mismo día.
  async gastoCategorias(pedido?: string) {
    const { metodo } = await this.consumos.ambito();
    const vigente = await this.consumos.periodoActual(metodo);
    const periodo = pedido ?? vigente;
    const actual = periodo === vigente;
    const { rows: ciclos } = await this.pg.query(
      `WITH h AS (SELECT (now() AT TIME ZONE 'America/Lima')::date AS hoy)
       SELECT c.periodo::text AS periodo, c.inicio::text AS inicio, c.cierre::text AS cierre,
              (c.cierre - c.inicio + 1) AS dias,
              LEAST(GREATEST(h.hoy - c.inicio + 1, 1), c.cierre - c.inicio + 1) AS dia
         FROM app.ciclos c, h
        WHERE c.metodo_id = $1 AND c.periodo IN ($2::date, ($2::date - interval '1 month')::date)`,
      [metodo.id, periodo],
    );
    const este = ciclos.find((c) => c.periodo === periodo);
    const previo = ciclos.find((c) => c.periodo !== periodo);
    const dia: number = !este ? 31 : actual ? este.dia : este.dias;

    const [{ rows: categorias }, { rows: gastos }, { rows: config }] = await Promise.all([
      this.pg.query(
        `SELECT id, nombre, limite::float8 AS limite, limite_usd::float8 AS limite_usd
           FROM app.categorias ORDER BY lower(nombre)`,
      ),
      this.pg.query(
        `SELECT m.categoria_id,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo = $1::date AND m.fuente = 'tarjeta' AND m.moneda = 'S'), 0)::float8 AS gastado,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo = $1::date AND m.fuente = 'tarjeta' AND m.moneda = 'D'), 0)::float8 AS gastado_usd,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo = $1::date AND m.fuente = 'efectivo' AND m.moneda = 'S'), 0)::float8 AS efectivo,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo = $1::date AND m.fuente = 'efectivo' AND m.moneda = 'D'), 0)::float8 AS efectivo_usd,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo <> $1::date AND m.fuente = 'tarjeta' AND m.moneda = 'S'
             AND (m.fecha AT TIME ZONE 'America/Lima')::date < $2::date + $3::int), 0)::float8 AS anterior
           FROM ${GASTOS} m
          WHERE m.periodo IN ($1::date, ($1::date - interval '1 month')::date)
          GROUP BY m.categoria_id`,
        [periodo, previo?.inicio ?? null, dia],
      ),
      this.pg.query(`SELECT valor::float8 AS monto FROM app.config WHERE clave = 'presupuesto_tarjeta_soles'`),
    ]);

    const vacio = { gastado: 0, gastado_usd: 0, efectivo: 0, efectivo_usd: 0, anterior: 0 };
    const gastoDe = (id: number | null) => {
      const fila = gastos.find((g) => g.categoria_id === id);
      if (!fila) return vacio;
      const { categoria_id: _, ...montos } = fila;
      return montos as typeof vacio;
    };
    return {
      periodo,
      actual,
      presupuesto: (config[0]?.monto ?? null) as number | null,
      ciclo: {
        inicio: (este?.inicio ?? periodo) as string,
        cierre: (este?.cierre ?? periodo) as string,
        dias_restantes: actual && este ? Math.max(0, este.dias - este.dia + 1) : 0,
      },
      hay_anterior: !!previo && gastos.some((g) => g.anterior > 0),
      categorias: categorias.map((c) => ({ ...c, ...gastoDe(c.id) })),
      sin_categoria: gastoDe(null),
    };
  }

  // La suma de los límites en soles no puede superar el presupuesto mensual.
  async guardarLimite(id: number, limite: number | null, limiteUsd: number | null) {
    if (limite != null) {
      const { rows } = await this.pg.query(
        `SELECT (SELECT valor::float8 FROM app.config WHERE clave = 'presupuesto_tarjeta_soles') AS presupuesto,
                COALESCE((SELECT SUM(limite) FROM app.categorias WHERE id <> $1), 0)::float8 AS otros,
                COALESCE((SELECT limite FROM app.categorias WHERE id = $1), 0)::float8 AS previo`,
        [id],
      );
      const { presupuesto, otros, previo } = rows[0];
      // Reducir un límite siempre se permite, aunque la suma ya esté excedida.
      if (presupuesto != null && limite > previo && Math.round((otros + limite - presupuesto) * 100) > 0) {
        const libre = Math.max(0, presupuesto - otros);
        throw new BadRequestException(
          `los límites superarían tu presupuesto de S/ ${presupuesto.toFixed(2)}: para esta categoría quedan S/ ${libre.toFixed(2)}`,
        );
      }
    }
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

  // ---------- Partes de una compra ----------
  // Serializa los cambios sobre un movimiento, para que dos envíos a la vez no superen su total.
  private async conBloqueo<T>(clave: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const cliente = await this.pg.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query('SELECT pg_advisory_xact_lock(hashtext($1))', [clave]);
      const resultado = await fn(cliente);
      await cliente.query('COMMIT');
      return resultado;
    } catch (e) {
      await cliente.query('ROLLBACK');
      throw e;
    } finally {
      cliente.release();
    }
  }

  async separarParte(clave: string, categoriaId: number, monto: number, nota: string | null) {
    if (!/^(c|e|n):\d+$/.test(clave)) throw new BadRequestException('clave de movimiento inválida');
    await this.validarCategoria(categoriaId);
    const id = await this.conBloqueo(clave, async (c) => {
      // La comparación se hace en NUMERIC para no arrastrar errores de decimales.
      const { rows } = await c.query(
        `SELECT (m.monto - s.total)::float8 AS libre, $2::numeric <= m.monto - s.total AS cabe
           FROM app.v_movimientos m
          CROSS JOIN (SELECT COALESCE(SUM(monto), 0) AS total
                        FROM app.consumo_partes WHERE movimiento_clave = $1) s
          WHERE m.clave = $1`,
        [clave, monto],
      );
      if (!rows[0]) throw new NotFoundException('movimiento no encontrado');
      if (!rows[0].cabe) {
        throw new BadRequestException(`solo quedan ${Math.max(0, rows[0].libre).toFixed(2)} por separar`);
      }
      const { rows: nueva } = await c.query(
        `INSERT INTO app.consumo_partes (movimiento_clave, categoria_id, monto, nota)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [clave, categoriaId, monto, nota],
      );
      return nueva[0].id as number;
    });
    await this.consumos.invalidar();
    return { id };
  }

  async quitarParte(clave: string, id: number) {
    const { rowCount } = await this.pg.query(
      `DELETE FROM app.consumo_partes WHERE id = $1 AND movimiento_clave = $2`,
      [id, clave],
    );
    if (!rowCount) throw new NotFoundException('parte no encontrada');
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
    await this.conBloqueo(`e:${id}`, async (c) => {
      // Las partes ya separadas tienen que seguir cabiendo en el gasto, y en su misma moneda.
      const { rows } = await c.query(
        `SELECT SUM(p.monto)::float8 AS separado,
                SUM(p.monto) > $2::numeric AS excede,
                bool_or(e.moneda <> $3) AS cambia_moneda
           FROM app.consumo_partes p
           JOIN app.gastos_efectivo e ON e.id = $1
          WHERE p.movimiento_clave = 'e:' || e.id`,
        [id, d.monto, d.moneda],
      );
      if (rows[0].excede) {
        throw new BadRequestException(`ya separaste ${rows[0].separado.toFixed(2)} de este gasto; quita partes antes de bajar el monto`);
      }
      if (rows[0].cambia_moneda) {
        throw new BadRequestException('quita las partes separadas antes de cambiar la moneda');
      }
      const { rowCount } = await c.query(
        `UPDATE app.gastos_efectivo
           SET fecha = ($2::timestamp AT TIME ZONE 'America/Lima'),
               establecimiento = $3, monto = $4, moneda = $5, nota = $6
         WHERE id = $1`,
        [id, d.fecha, d.establecimiento, d.monto, d.moneda, d.nota],
      );
      if (!rowCount) throw new NotFoundException('gasto no encontrado');
    });
    await this.guardarCategoriaEfectivo(id, d.categoria_id);
    await this.consumos.invalidar();
    return { id, clave: `e:${id}` };
  }

  async eliminarEfectivo(id: number) {
    const { rowCount } = await this.pg.query(`DELETE FROM app.gastos_efectivo WHERE id = $1`, [id]);
    if (!rowCount) throw new NotFoundException('gasto no encontrado');
    await this.pg.query(`DELETE FROM app.consumo_categoria WHERE movimiento_clave = $1`, [`e:${id}`]);
    await this.pg.query(`DELETE FROM app.consumo_partes WHERE movimiento_clave = $1`, [`e:${id}`]);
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
