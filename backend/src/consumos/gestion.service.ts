import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { PG } from '../infra.module.js';
import { PresupuestoService } from '../presupuesto/presupuesto.service.js';
import { MetodosService, SQL_HOY } from '../metodos/metodos.service.js';
import { GASTOS } from './categoria.js';

export type AmbitoCategoria = 'tarjeta' | 'efectivo';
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
    private presupuesto: PresupuestoService,
  ) {}

  // ---------- Categorías ----------
  async categorias() {
    const { rows } = await this.pg.query(`SELECT id, nombre, ambito FROM app.categorias ORDER BY lower(nombre)`);
    return rows as { id: number; nombre: string; ambito: AmbitoCategoria }[];
  }

  // Gasto con tarjeta del ciclo por categoría junto a sus límites; el efectivo tiene su propia
  // vista por mes. "anterior" es el ciclo previo hasta el mismo día.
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
           FROM app.categorias WHERE ambito = 'tarjeta' ORDER BY lower(nombre)`,
      ),
      this.pg.query(
        `SELECT m.categoria_id,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo = $1::date AND m.moneda = 'S'), 0)::float8 AS gastado,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo = $1::date AND m.moneda = 'D'), 0)::float8 AS gastado_usd,
           COALESCE(SUM(m.monto) FILTER (WHERE m.periodo <> $1::date AND m.moneda = 'S'
             AND (m.fecha AT TIME ZONE 'America/Lima')::date < $2::date + $3::int), 0)::float8 AS anterior
           FROM ${GASTOS} m
          WHERE m.fuente = 'tarjeta' AND m.periodo IN ($1::date, ($1::date - interval '1 month')::date)
          GROUP BY m.categoria_id`,
        [periodo, previo?.inicio ?? null, dia],
      ),
      this.pg.query(`SELECT valor::float8 AS monto FROM app.config WHERE clave = 'presupuesto_tarjeta_soles'`),
    ]);

    const vacio = { gastado: 0, gastado_usd: 0, anterior: 0 };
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
    await this.presupuesto.conBloqueo(async (c) => {
      await this.presupuesto.validarCategoria(c, id, limite);
      const { rows } = await c.query(`SELECT ambito FROM app.categorias WHERE id = $1`, [id]);
      if (rows[0]?.ambito === 'efectivo' && (limite != null || limiteUsd != null)) {
        throw new BadRequestException('el efectivo tiene un máximo mensual, no límites por categoría');
      }
      const { rowCount } = await c.query(
        `UPDATE app.categorias SET limite = $2, limite_usd = $3 WHERE id = $1`,
        [id, limite, limiteUsd],
      );
      if (!rowCount) throw new NotFoundException('categoría no encontrada');
    });
    return { ok: true };
  }

  private async existeNombre(nombre: string, ambito: AmbitoCategoria, exceptoId: number | null) {
    const { rows } = await this.pg.query(
      `SELECT 1 FROM app.categorias
        WHERE lower(btrim(nombre)) = lower($1) AND ambito = $2 AND ($3::int IS NULL OR id <> $3)`,
      [nombre, ambito, exceptoId],
    );
    if (rows.length > 0) throw new BadRequestException('Ya existe una categoría con ese nombre');
  }

  async crearCategoria(nombre: string, limite: number | null, ambito: AmbitoCategoria) {
    if (ambito === 'efectivo' && limite != null) {
      throw new BadRequestException('el efectivo tiene un máximo mensual, no límites por categoría');
    }
    await this.existeNombre(nombre, ambito, null);
    return this.presupuesto.conBloqueo(async (c) => {
      await this.presupuesto.validarCategoria(c, null, limite);
      const { rows } = await c.query(
        `INSERT INTO app.categorias (nombre, limite, ambito) VALUES ($1, $2, $3) RETURNING id, nombre, ambito`,
        [nombre, limite, ambito],
      );
      return rows[0] as { id: number; nombre: string; ambito: AmbitoCategoria };
    });
  }

  async renombrarCategoria(id: number, nombre: string) {
    const { rows: previa } = await this.pg.query(`SELECT ambito FROM app.categorias WHERE id = $1`, [id]);
    if (previa.length === 0) throw new NotFoundException('categoría no encontrada');
    await this.existeNombre(nombre, previa[0].ambito, id);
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
      await this.validarAmbito(clave, categoriaId);
      await this.pg.query(
        `INSERT INTO app.consumo_categoria (movimiento_clave, categoria_id) VALUES ($1, $2)
         ON CONFLICT (movimiento_clave) DO UPDATE SET categoria_id = EXCLUDED.categoria_id`,
        [clave, categoriaId],
      );
    }
    await this.consumos.invalidar();
    return { ok: true };
  }

  // La categoría tiene que ser del ámbito del movimiento (tarjeta o efectivo).
  private async validarAmbito(clave: string, categoriaId: number) {
    const { rows } = await this.pg.query(
      `SELECT k.ambito, m.fuente
         FROM app.categorias k LEFT JOIN app.v_movimientos m ON m.clave = $1
        WHERE k.id = $2`,
      [clave, categoriaId],
    );
    if (!rows[0]) throw new NotFoundException('categoría no encontrada');
    if (rows[0].fuente == null) throw new NotFoundException('movimiento no encontrado');
    if (rows[0].ambito !== rows[0].fuente) {
      throw new BadRequestException(`esa categoría no es de ${rows[0].fuente}`);
    }
  }

  // ---------- Efectivo del mes ----------
  // Gasto en efectivo del mes calendario en curso frente a su máximo, por categoría. Lo que no
  // tiene categoría de efectivo se suma en "Otros".
  async efectivoMes() {
    const { rows: hoy } = await this.pg.query(`SELECT ${SQL_HOY} AS hoy`);
    const mes = (hoy[0].hoy as string).slice(0, 7);
    const [{ rows: config }, { rows: categorias }, { rows: gastos }] = await Promise.all([
      this.pg.query(`SELECT valor::float8 AS maximo FROM app.config WHERE clave = 'maximo_efectivo'`),
      this.pg.query(`SELECT id, nombre FROM app.categorias WHERE ambito = 'efectivo' ORDER BY lower(nombre)`),
      this.pg.query(
        `SELECT g.categoria_id,
                COALESCE(SUM(g.monto) FILTER (WHERE g.moneda = 'S'), 0)::float8 AS gastado,
                COALESCE(SUM(g.monto) FILTER (WHERE g.moneda = 'D'), 0)::float8 AS gastado_usd
           FROM ${GASTOS} g
          WHERE g.fuente = 'efectivo' AND g.periodo = $1::date
          GROUP BY g.categoria_id`,
        [`${mes}-25`],
      ),
    ]);

    const lista = categorias.map((c) => ({ id: c.id as number | null, nombre: c.nombre as string, gastado: 0, gastado_usd: 0 }));
    const otros = lista.find((c) => c.nombre.toLowerCase() === 'otros');
    for (const g of gastos) {
      let destino = lista.find((c) => c.id === g.categoria_id) ?? otros;
      if (!destino) lista.push((destino = { id: null, nombre: 'Sin categoría', gastado: 0, gastado_usd: 0 }));
      destino.gastado = Math.round((destino.gastado + g.gastado) * 100) / 100;
      destino.gastado_usd = Math.round((destino.gastado_usd + g.gastado_usd) * 100) / 100;
    }
    const suma = (campo: 'gastado' | 'gastado_usd') => lista.reduce((s, c) => s + Math.round(c[campo] * 100), 0) / 100;
    return {
      mes,
      maximo: (config[0]?.maximo ?? null) as number | null,
      gastado: suma('gastado'),
      gastado_usd: suma('gastado_usd'),
      categorias: lista,
    };
  }

  // null quita el máximo.
  async guardarMaximoEfectivo(monto: number | null) {
    if (monto == null) await this.pg.query(`DELETE FROM app.config WHERE clave = 'maximo_efectivo'`);
    else {
      await this.pg.query(
        `INSERT INTO app.config (clave, valor) VALUES ('maximo_efectivo', $1)
         ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`,
        [monto],
      );
    }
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
    await this.validarAmbito(clave, categoriaId);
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
  // Categoría de un gasto en efectivo. Devuelve su nombre, que sirve de concepto si no se escribe uno.
  private async categoriaEfectivo(id: number | null): Promise<string | null> {
    if (id == null) return null;
    const { rows } = await this.pg.query(
      `SELECT nombre FROM app.categorias WHERE id = $1 AND ambito = 'efectivo'`,
      [id],
    );
    if (rows.length === 0) throw new BadRequestException('elige una categoría de efectivo');
    return rows[0].nombre as string;
  }

  private async guardarCategoriaEfectivo(id: number, categoriaId: number | null) {
    await this.asignarCategoria(`e:${id}`, categoriaId);
  }

  async crearEfectivo(d: EfectivoDatos) {
    const categoria = await this.categoriaEfectivo(d.categoria_id);
    const concepto = d.establecimiento || categoria || 'Efectivo';
    const { rows } = await this.pg.query(
      `INSERT INTO app.gastos_efectivo (fecha, establecimiento, monto, moneda, nota)
       VALUES (($1::timestamp AT TIME ZONE 'America/Lima'), $2, $3, $4, $5) RETURNING id`,
      [d.fecha, concepto, d.monto, d.moneda, d.nota],
    );
    const id = rows[0].id as number;
    await this.guardarCategoriaEfectivo(id, d.categoria_id);
    await this.consumos.invalidar();
    return { id, clave: `e:${id}` };
  }

  async actualizarEfectivo(id: number, d: EfectivoDatos) {
    const categoria = await this.categoriaEfectivo(d.categoria_id);
    const concepto = d.establecimiento || categoria || 'Efectivo';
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
        [id, d.fecha, concepto, d.monto, d.moneda, d.nota],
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
