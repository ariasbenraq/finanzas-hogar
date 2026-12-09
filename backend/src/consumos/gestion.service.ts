import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG } from '../infra.module.js';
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
  ) {}

  // ---------- Categorías ----------
  async categorias() {
    const { rows } = await this.pg.query(`SELECT id, nombre FROM app.categorias ORDER BY lower(nombre)`);
    return rows as { id: number; nombre: string }[];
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
    const esMov = /^(c|e):\d+$/.test(clave);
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
  async cambiarCorte(periodo: string, cierre: string, pago: string | null) {
    const cliente = await this.pg.connect();
    try {
      await cliente.query('BEGIN');
      const { rows } = await cliente.query(
        `SELECT inicio::text AS inicio FROM app.ciclos WHERE periodo = $1::date FOR UPDATE`,
        [periodo],
      );
      if (rows.length === 0) throw new NotFoundException('ciclo no encontrado');
      if (cierre < rows[0].inicio) throw new BadRequestException('el cierre no puede ser anterior al inicio del ciclo');
      const { rows: sig } = await cliente.query(
        `SELECT periodo::text AS periodo, cierre::text AS cierre FROM app.ciclos
         WHERE periodo = ($1::date + interval '1 month')::date FOR UPDATE`,
        [periodo],
      );
      if (sig[0] && cierre >= sig[0].cierre) {
        throw new BadRequestException('el cierre debe ser anterior al cierre del ciclo siguiente');
      }
      await cliente.query(
        `UPDATE app.ciclos SET cierre = $2::date, pago = COALESCE($3::date, pago) WHERE periodo = $1::date`,
        [periodo, cierre, pago],
      );
      if (sig[0]) {
        await cliente.query(
          `UPDATE app.ciclos SET inicio = ($2::date + 1) WHERE periodo = $1::date`,
          [sig[0].periodo, cierre],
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
  async cambiarCorteAnio(anio: number, dia: number) {
    const cliente = await this.pg.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query(
        `INSERT INTO app.config (clave, valor) VALUES ('dia_corte_default', $1::numeric)
         ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor`,
        [dia],
      );
      const { rows } = await cliente.query(
        `UPDATE app.ciclos
            SET cierre = (date_trunc('month', periodo) + interval '1 month' + ($2::int - 1) * interval '1 day')::date
          WHERE EXTRACT(YEAR FROM periodo) = $1::int
            AND cierre >= (now() AT TIME ZONE 'America/Lima')::date
          RETURNING periodo::text AS periodo`,
        [anio, dia],
      );
      // El inicio de cada ciclo es el día siguiente al cierre del anterior (también el ciclo que sigue al último).
      if (rows.length > 0) {
        const periodos = rows.map((r: { periodo: string }) => r.periodo).sort();
        await cliente.query(
          `UPDATE app.ciclos c SET inicio = p.cierre + 1
             FROM app.ciclos p
            WHERE p.periodo = (c.periodo - interval '1 month')::date
              AND c.periodo BETWEEN $1::date AND ($2::date + interval '1 month')::date`,
          [periodos[0], periodos[periodos.length - 1]],
        );
      }
      await cliente.query('COMMIT');
      return { ok: true, ciclos_actualizados: rows.length };
    } catch (e) {
      await cliente.query('ROLLBACK');
      throw e;
    } finally {
      cliente.release();
      await this.consumos.invalidar();
    }
  }
}
