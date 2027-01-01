import { CATEGORIA_EFECTIVA, GASTOS } from './categoria.js';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { Redis } from 'ioredis';
import { PresupuestoService } from '../presupuesto/presupuesto.service.js';
import { PG, REDIS } from '../infra.module.js';
import { MetodosService, SQL_HOY, type Metodo } from '../metodos/metodos.service.js';

const PRIMER_PERIODO_COMPLETO = '2025-12-25';
// Lo que se está mirando: una tarjeta, o el efectivo (que va por mes calendario).
export interface Ambito {
  clave: string;
  metodo: Metodo;
  efectivo: boolean;
  todo?: boolean; // solo en movimientos: tarjetas y efectivo juntos
}

// Condición sobre app.v_movimientos (alias m); el id viene de la base, no del cliente.
// "todo" junta las compras con tarjeta del ciclo y el efectivo gastado entre las fechas del ciclo
// de la tarjeta principal ($1 es el periodo).
const filtroMovimientos = (a: Ambito) =>
  a.todo
    ? `((m.fuente = 'tarjeta' AND m.periodo = $1::date) OR (m.fuente = 'efectivo' AND EXISTS (
          SELECT 1 FROM app.ciclos ci
           WHERE ci.metodo_id = ${Number(a.metodo.id)} AND ci.periodo = $1::date
             AND (m.fecha AT TIME ZONE 'America/Lima')::date BETWEEN ci.inicio AND ci.cierre)))`
    : `m.periodo = $1::date AND ${filtroAmbito(a)}`;

const filtroAmbito = (a: Ambito) =>
  a.efectivo ? `m.fuente = 'efectivo'` : `m.fuente = 'tarjeta' AND m.metodo_id = ${Number(a.metodo.id)}`;

// Días enteros entre dos fechas ISO (YYYY-MM-DD), en UTC para no depender de la zona local.
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

function redondear(n: number): number {
  return Math.round(n * 100) / 100;
}

@Injectable()
export class ConsumosService {
  constructor(
    @Inject(PG) private pg: Pool,
    @Inject(REDIS) private redis: Redis,
    private metodos: MetodosService,
    private reglasPresupuesto: PresupuestoService,
  ) {}

  private async cache<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
    const hit = await this.redis.get(key);
    if (hit) return JSON.parse(hit) as T;
    const val = await fn();
    await this.redis.set(key, JSON.stringify(val), 'EX', ttl);
    return val;
  }

  async ambito(metodo?: string): Promise<Ambito> {
    if (metodo === 'efectivo') {
      return { clave: 'efectivo', metodo: await this.metodos.obtener(null), efectivo: true };
    }
    const id = metodo ? Number(metodo) : null;
    if (id != null && !Number.isInteger(id)) throw new BadRequestException('metodo inválido');
    const m = await this.metodos.obtener(id);
    return { clave: String(m.id), metodo: m, efectivo: false };
  }

  // El efectivo se etiqueta AAAA-MM-25 según el mes calendario, como lo hace app.v_movimientos.
  async periodoDe(a: Ambito): Promise<string> {
    if (!a.efectivo) return this.periodoActual(a.metodo);
    const { rows } = await this.pg.query(`SELECT ${SQL_HOY} AS hoy`);
    return `${(rows[0].hoy as string).slice(0, 7)}-25`;
  }

  async periodoActual(m: Metodo): Promise<string> {
    const consulta = () =>
      this.pg.query(
        `SELECT periodo::text AS actual FROM app.ciclos
          WHERE metodo_id = $1 AND ${SQL_HOY}::date BETWEEN inicio AND cierre`,
        [m.id],
      );
    let { rows } = await consulta();
    if (!rows[0]) {
      await this.metodos.asegurarCiclos(m);
      ({ rows } = await consulta());
    }
    if (!rows[0]) throw new NotFoundException('no hay un ciclo para la fecha de hoy');
    return rows[0].actual as string;
  }

  async periodos(a: Ambito) {
    const actual = await this.periodoDe(a);
    return this.cache(`periodos:${a.clave}`, 60, async () => {
      const { rows } = await this.pg.query(
        `SELECT periodo::text AS periodo, COUNT(*)::int AS consumos
         FROM app.v_movimientos m WHERE periodo IS NOT NULL AND ${filtroAmbito(a)}
         GROUP BY periodo ORDER BY periodo DESC`,
      );
      const lista = rows.map((r) => ({
        periodo: r.periodo as string,
        consumos: r.consumos as number,
        actual: r.periodo === actual,
        parcial: !a.efectivo && a.metodo.es_principal && r.periodo < PRIMER_PERIODO_COMPLETO,
      }));
      if (!lista.some((p) => p.actual)) {
        lista.push({ periodo: actual, consumos: 0, actual: true, parcial: false });
        lista.sort((x, y) => y.periodo.localeCompare(x.periodo));
      }
      return lista;
    });
  }

  // Ciclo real de facturación de un periodo, con los días del ciclo y los que faltan.
  private async cicloConDias(a: Ambito, periodo: string, esActual: boolean) {
    const [{ rows }, { rows: hoyRows }] = await Promise.all([
      // El efectivo va del 1 al último día del mes y no tiene fecha de pago.
      a.efectivo
        ? this.pg.query(
            `SELECT to_char(date_trunc('month', $1::date), 'YYYY-MM-DD') AS inicio,
                    to_char(date_trunc('month', $1::date) + interval '1 month - 1 day', 'YYYY-MM-DD') AS cierre,
                    NULL AS pago`,
            [periodo],
          )
        : this.pg.query(
            `SELECT to_char(inicio, 'YYYY-MM-DD') AS inicio,
                    to_char(cierre, 'YYYY-MM-DD') AS cierre,
                    to_char(pago, 'YYYY-MM-DD') AS pago
             FROM app.ciclos WHERE metodo_id = $1 AND periodo = $2::date`,
            [a.metodo.id, periodo],
          ),
      this.pg.query(`SELECT ${SQL_HOY} AS hoy`),
    ]);
    const hoy = hoyRows[0].hoy as string;
    const inicio = (rows[0]?.inicio as string) ?? periodo;
    const cierre = (rows[0]?.cierre as string) ?? periodo;
    const pago = (rows[0]?.pago as string) ?? null;
    const diasCiclo = Math.max(1, diasEntre(inicio, cierre) + 1);
    const transcurridos = Math.min(Math.max(1, diasEntre(inicio, hoy) + 1), diasCiclo);
    return {
      inicio,
      cierre,
      pago,
      dias_ciclo: diasCiclo,
      dias_transcurridos: transcurridos,
      dias_para_pago: pago ? Math.max(0, diasEntre(hoy, pago)) : null,
      cerrado: !esActual || diasEntre(hoy, cierre) < 0,
    };
  }

  // Presupuesto en soles frente a lo gastado y lo proyectado.
  private presupuesto(monto: number | null, gastado: number, proyeccion: number) {
    return {
      moneda: 'S',
      monto,
      gastado: redondear(gastado),
      porcentaje: monto ? redondear((gastado / monto) * 100) : null,
      proyeccion: redondear(proyeccion),
      excedido: monto != null && proyeccion > monto,
    };
  }

  // Presupuesto global: la suma en soles de todas las tarjetas en sus ciclos con esa etiqueta.
  async presupuestoGlobal(periodo: string) {
    const [{ rows: config }, { rows }, { rows: tarjetas }] = await Promise.all([
      this.pg.query(`SELECT valor::float8 AS monto FROM app.config WHERE clave = 'presupuesto_tarjeta_soles'`),
      this.pg.query(
        `SELECT COALESCE(SUM(t.total), 0)::float8 AS gastado,
                COALESCE(SUM(CASE WHEN h.hoy BETWEEN c.inicio AND c.cierre
                  THEN t.total / (h.hoy - c.inicio + 1) * (c.cierre - c.inicio + 1)
                  ELSE t.total END), 0)::float8 AS proyeccion
           FROM (SELECT metodo_id, SUM(monto) AS total FROM app.v_movimientos
                  WHERE periodo = $1::date AND fuente = 'tarjeta' AND moneda = 'S'
                  GROUP BY metodo_id) t
           JOIN app.ciclos c ON c.metodo_id = t.metodo_id AND c.periodo = $1::date
          CROSS JOIN (SELECT (now() AT TIME ZONE 'America/Lima')::date AS hoy) h`,
        [periodo],
      ),
      // Detalle por tarjeta: las activas y las que, aun desactivadas, tengan gasto en el ciclo.
      this.pg.query(
        `SELECT p.id, p.nombre, p.color, p.presupuesto::float8 AS presupuesto,
                COALESCE(SUM(m.monto) FILTER (WHERE m.moneda = 'S'), 0)::float8 AS gastado,
                COALESCE(SUM(m.monto) FILTER (WHERE m.moneda = 'D'), 0)::float8 AS gastado_usd
           FROM app.metodos_pago p
           LEFT JOIN app.v_movimientos m
             ON m.metodo_id = p.id AND m.fuente = 'tarjeta' AND m.periodo = $1::date
          GROUP BY p.id
         HAVING p.activo OR COUNT(m.clave) > 0
          ORDER BY p.es_principal DESC, p.id`,
        [periodo],
      ),
    ]);
    return {
      ...this.presupuesto(config[0]?.monto ?? null, rows[0].gastado, rows[0].proyeccion),
      tarjetas,
    };
  }

  async guardarPresupuestoGlobal(monto: number) {
    await this.reglasPresupuesto.conBloqueo(async (c) => {
      await this.reglasPresupuesto.validarGlobal(c, monto);
      await c.query(
        `INSERT INTO app.config (clave, valor) VALUES ('presupuesto_tarjeta_soles', $1)
         ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`,
        [monto],
      );
    });
    return { ok: true };
  }

  asignacion() {
    return this.reglasPresupuesto.asignacion();
  }

  async resumen(a: Ambito, periodo: string) {
    const actual = await this.periodoDe(a);
    const esActual = periodo === actual;
    return this.cache(`resumen:${a.clave}:${periodo}`, esActual ? 60 : 86400, async () => {
      const { rows } = await this.pg.query(
        `SELECT moneda, COUNT(*)::int AS consumos, ROUND(SUM(monto), 2) AS total
         FROM app.v_movimientos m
         WHERE periodo = $1::date AND ${filtroAmbito(a)}
         GROUP BY moneda ORDER BY moneda DESC`,
        [periodo],
      );

      const ciclo = await this.cicloConDias(a, periodo, esActual);
      const lineas = rows.map((r) => {
        const total = Number(r.total);
        const promedio = total / ciclo.dias_transcurridos;
        return {
          moneda: r.moneda as string,
          consumos: r.consumos as number,
          total,
          promedio_diario: redondear(promedio),
          proyeccion: esActual ? redondear(promedio * ciclo.dias_ciclo) : total,
          dias_periodo: ciclo.dias_ciclo,
          dias_transcurridos: ciclo.dias_transcurridos,
        };
      });
      const soles = lineas.find((l) => l.moneda === 'S');
      const presupuesto = a.efectivo
        ? null
        : this.presupuesto(a.metodo.presupuesto, soles?.total ?? 0, soles?.proyeccion ?? 0);

      const { rows: catRows } = await this.pg.query(
        `SELECT COALESCE(k.nombre, 'Sin categoría') AS categoria,
                COUNT(DISTINCT m.clave)::int AS consumos,
                ROUND(SUM(m.monto), 2) AS total
         FROM ${GASTOS} m
         LEFT JOIN app.categorias k ON k.id = m.categoria_id
         WHERE m.periodo = $1::date AND m.moneda = 'S' AND ${filtroAmbito(a)}
         GROUP BY 1
         ORDER BY total DESC`,
        [periodo],
      );
      const gastos_categoria = catRows.map((r) => ({
        categoria: r.categoria as string,
        consumos: r.consumos as number,
        total: Number(r.total),
      }));

      return { periodo, actual: esActual, ciclo, lineas, presupuesto, gastos_categoria };
    });
  }

  // Estado actual de la línea, cargado a mano (no se cachea para reflejar el guardado al instante).
  // La línea de crédito de su moneda sale de la configuración de la tarjeta.
  async banco(m: Metodo) {
    const { rows } = await this.pg.query(
      `SELECT moneda,
              a_pagar::float8 AS a_pagar,
              linea_total::float8 AS linea_total,
              consumido::float8 AS consumido,
              disponible::float8 AS disponible,
              actualizado_en
       FROM app.banco WHERE metodo_id = $1
       ORDER BY moneda DESC`,
      [m.id],
    );
    if (m.linea_credito != null) {
      const fila = rows.find((r) => r.moneda === m.moneda_linea);
      if (fila) fila.linea_total = m.linea_credito;
      else {
        rows.unshift({
          moneda: m.moneda_linea,
          a_pagar: null,
          linea_total: m.linea_credito,
          consumido: null,
          disponible: null,
          actualizado_en: null,
        });
      }
    }
    return { monedas: rows };
  }

  async guardarBanco(
    m: Metodo,
    datos: { moneda: string; a_pagar: number | null; consumido: number | null; disponible: number | null },
  ) {
    await this.pg.query(
      `INSERT INTO app.banco (metodo_id, moneda, a_pagar, consumido, disponible, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (metodo_id, moneda) DO UPDATE
         SET a_pagar = EXCLUDED.a_pagar,
             consumido = EXCLUDED.consumido,
             disponible = EXCLUDED.disponible,
             actualizado_en = now()`,
      [m.id, datos.moneda, datos.a_pagar, datos.consumido, datos.disponible],
    );
    return this.banco(m);
  }

  async reglas() {
    const { rows } = await this.pg.query(
      `SELECT id, patron, categoria, prioridad, activa FROM app.reglas_categorias ORDER BY prioridad, id`,
    );
    return { reglas: rows };
  }

  async diario(a: Ambito, periodo: string) {
    const actual = await this.periodoDe(a);
    const esActual = periodo === actual;
    return this.cache(`diario:${a.clave}:${periodo}`, esActual ? 60 : 86400, async () => {
      const { rows } = await this.pg.query(
        `WITH c AS (
           SELECT inicio, cierre FROM app.ciclos
            WHERE metodo_id = $2 AND periodo = $1::date AND NOT $3::boolean
           UNION ALL
           SELECT date_trunc('month', $1::date)::date,
                  (date_trunc('month', $1::date) + interval '1 month - 1 day')::date
            WHERE $3::boolean
         ), p AS (
           SELECT COALESCE((SELECT inicio FROM c), $1::date) AS inicio,
                  LEAST(COALESCE((SELECT cierre FROM c),
                                 ($1::date + INTERVAL '1 month')::date),
                        (now() AT TIME ZONE 'America/Lima')::date) AS ultimo
         ), base AS (
           SELECT (fecha AT TIME ZONE 'America/Lima')::date AS dia,
                  CASE WHEN fuente = 'tarjeta' THEN 'tarjeta' ELSE 'efectivo' END AS categoria,
                  moneda, monto
           FROM app.v_movimientos m
           WHERE periodo = $1::date AND ${filtroAmbito(a)}
         ), series AS (
           SELECT DISTINCT categoria, moneda FROM base
         ), dias AS (
           SELECT d::date AS dia FROM p, generate_series(p.inicio, p.ultimo, INTERVAL '1 day') AS d
         ), agrupado AS (
           SELECT dia, categoria, moneda, SUM(monto) AS total, COUNT(*) AS n
           FROM base GROUP BY 1, 2, 3
         )
         SELECT s.categoria, s.moneda, d.dia::text AS dia,
                COALESCE(a.total, 0) AS total,
                COALESCE(a.n, 0)::int AS consumos,
                SUM(COALESCE(a.total, 0)) OVER (PARTITION BY s.categoria, s.moneda ORDER BY d.dia) AS acumulado
         FROM dias d CROSS JOIN series s
         LEFT JOIN agrupado a ON a.dia = d.dia AND a.categoria = s.categoria AND a.moneda = s.moneda
         ORDER BY s.categoria, s.moneda, d.dia`,
        [periodo, a.metodo.id, a.efectivo],
      );

      const mapa = new Map<string, { categoria: string; moneda: string; puntos: any[] }>();
      for (const r of rows) {
        const k = `${r.categoria}|${r.moneda}`;
        if (!mapa.has(k)) mapa.set(k, { categoria: r.categoria, moneda: r.moneda, puntos: [] });
        mapa.get(k)!.puntos.push({
          dia: r.dia,
          total: Number(r.total),
          consumos: r.consumos,
          acumulado: Number(r.acumulado),
        });
      }
      return { periodo, actual: esActual, series: [...mapa.values()] };
    });
  }

  async movimientos(a: Ambito, periodo: string, categoriaId: number | 'sin' | null, limit: number, offset: number) {
    const actual = await this.periodoDe(a);
    const esActual = periodo === actual;
    const key = `mov:${a.clave}:${periodo}:${categoriaId ?? 'todas'}:${limit}:${offset}`;
    return this.cache(key, esActual ? 60 : 86400, async () => {
      const filtro = `${filtroMovimientos(a)}
        AND ($2::text IS NULL OR m.clave IN (
              SELECT g.clave FROM ${GASTOS} g
               WHERE ($2 = 'sin' AND g.categoria_id IS NULL) OR g.categoria_id::text = $2))`;
      const params = [periodo, categoriaId == null ? null : String(categoriaId)];
      const { rows } = await this.pg.query(
        `SELECT m.clave, m.manual,
                to_char(m.fecha AT TIME ZONE 'America/Lima', 'YYYY-MM-DD"T"HH24:MI') AS fecha_local,
                m.establecimiento, m.monto::float8 AS monto, m.moneda,
                m.fuente AS categoria, m.metodo_id,
                cc.categoria_id, k.nombre AS categoria_nombre,
                cc.automatica AS categoria_automatica,
                CASE WHEN cc.categoria_id IS NULL THEN sg.id END AS sugerencia_id,
                CASE WHEN cc.categoria_id IS NULL THEN sg.nombre END AS sugerencia_nombre,
                e.nota,
                (SELECT COALESCE(json_agg(json_build_object(
                          'id', p.id, 'categoria', pk.nombre, 'monto', p.monto, 'nota', p.nota) ORDER BY p.id), '[]')
                   FROM app.consumo_partes p
                   JOIN app.categorias pk ON pk.id = p.categoria_id
                  WHERE p.movimiento_clave = m.clave) AS partes
         FROM app.v_movimientos m
         LEFT JOIN ${CATEGORIA_EFECTIVA} cc ON cc.clave = m.clave
         LEFT JOIN app.categorias k ON k.id = cc.categoria_id
         LEFT JOIN LATERAL (
           SELECT r.categoria AS categoria_auto FROM app.reglas_categorias r
            WHERE r.activa AND upper(m.establecimiento) LIKE r.patron
            ORDER BY r.prioridad, r.id LIMIT 1
         ) v ON NOT m.manual
         LEFT JOIN app.categorias sg
           ON sg.ambito = m.fuente
          AND lower(translate(sg.nombre, 'áéíóúÁÉÍÓÚñÑ', 'aeiouaeiounn')) = v.categoria_auto
         LEFT JOIN app.gastos_efectivo e ON m.clave = 'e:' || e.id
         WHERE ${filtro}
         ORDER BY m.fecha DESC, m.clave DESC
         LIMIT $3 OFFSET $4`,
        [...params, limit, offset],
      );
      const { rows: cuenta } = await this.pg.query(
        `SELECT COUNT(*)::int AS n
         FROM app.v_movimientos m
         WHERE ${filtro}`,
        params,
      );
      // Gasto del filtro completo (no solo de la página). Con una categoría, solo sus partes.
      const { rows: porDia } = await this.pg.query(
        `SELECT to_char(g.fecha AT TIME ZONE 'America/Lima', 'YYYY-MM-DD') AS dia, g.fuente, g.moneda,
                SUM(g.monto)::float8 AS monto
           FROM ${GASTOS} g
          WHERE g.clave IN (SELECT m.clave FROM app.v_movimientos m WHERE ${filtro})
            AND ($2::text IS NULL OR ($2 = 'sin' AND g.categoria_id IS NULL) OR g.categoria_id::text = $2)
          GROUP BY 1, 2, 3 ORDER BY 1`,
        params,
      );
      return { periodo, total: cuenta[0].n as number, limit, offset, items: rows, por_dia: porDia };
    });
  }

  // Los cachés de resumen/diario/movimientos no se invalidan solos: se limpian tras cada escritura.
  async invalidar(): Promise<void> {
    for (const patron of ['periodos:*', 'resumen:*', 'diario:*', 'mov:*']) {
      const claves = await this.redis.keys(patron);
      if (claves.length > 0) await this.redis.del(...claves);
    }
  }
}
