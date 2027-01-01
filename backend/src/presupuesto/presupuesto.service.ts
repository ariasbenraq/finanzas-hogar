import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { PG } from '../infra.module.js';
import { excede } from './reglas.js';

export interface Asignacion {
  presupuesto: number | null; // global, en soles
  tarjetas: number; // suma de los presupuestos de las tarjetas activas
  categorias: number; // suma de los límites por categoría
}

const soles = (n: number) => `S/ ${n.toFixed(2)}`;

const SQL_GLOBAL = `SELECT valor::float8 FROM app.config WHERE clave = 'presupuesto_tarjeta_soles'`;

@Injectable()
export class PresupuestoService {
  constructor(@Inject(PG) private pg: Pool) {}

  async asignacion(c: Pool | PoolClient = this.pg): Promise<Asignacion> {
    const { rows } = await c.query(
      `SELECT (${SQL_GLOBAL}) AS presupuesto,
              COALESCE((SELECT SUM(presupuesto) FROM app.metodos_pago WHERE activo), 0)::float8 AS tarjetas,
              COALESCE((SELECT SUM(limite) FROM app.categorias WHERE ambito = 'tarjeta'), 0)::float8 AS categorias`,
    );
    return rows[0] as Asignacion;
  }

  // Valida y guarda en una sola transacción: con el bloqueo, dos cambios a la vez no pueden
  // pasar ambos la validación y superar juntos el presupuesto.
  async conBloqueo<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const cliente = await this.pg.connect();
    try {
      await cliente.query('BEGIN');
      await cliente.query('SELECT pg_advisory_xact_lock(727002)');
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

  private rechazar(global: number, otros: number, nuevo: number): never {
    throw new BadRequestException(
      `no se puede asignar ${soles(nuevo)}: excede el presupuesto global de ${soles(global)} ` +
        `por ${soles(otros + nuevo - global)} (disponible: ${soles(Math.max(0, global - otros))})`,
    );
  }

  // id null = categoría nueva.
  async validarCategoria(c: PoolClient, id: number | null, limite: number | null) {
    if (limite == null) return;
    const { rows } = await c.query(
      `SELECT (${SQL_GLOBAL}) AS global,
              COALESCE((SELECT SUM(limite) FROM app.categorias WHERE $1::int IS NULL OR id <> $1), 0)::float8 AS otros,
              COALESCE((SELECT limite FROM app.categorias WHERE id = $1), 0)::float8 AS previo`,
      [id],
    );
    const { global, otros, previo } = rows[0];
    if (excede(global, otros, limite, previo)) this.rechazar(global, otros, limite);
  }

  // id null = tarjeta nueva. Una tarjeta desactivada no cuenta; reactivarla vuelve a validar.
  async validarTarjeta(c: PoolClient, id: number | null, presupuesto: number | null, activo: boolean) {
    if (presupuesto == null || !activo) return;
    const { rows } = await c.query(
      `SELECT (${SQL_GLOBAL}) AS global,
              COALESCE((SELECT SUM(presupuesto) FROM app.metodos_pago
                         WHERE activo AND ($1::int IS NULL OR id <> $1)), 0)::float8 AS otros,
              COALESCE((SELECT presupuesto FROM app.metodos_pago WHERE activo AND id = $1), 0)::float8 AS previo`,
      [id],
    );
    const { global, otros, previo } = rows[0];
    if (excede(global, otros, presupuesto, previo)) this.rechazar(global, otros, presupuesto);
  }

  // Subir el global siempre se permite; bajarlo, solo hasta la mayor de las dos sumas.
  async validarGlobal(c: PoolClient, monto: number) {
    const a = await this.asignacion(c);
    if (monto < Math.max(a.tarjetas, a.categorias) && monto < (a.presupuesto ?? Infinity)) {
      throw new BadRequestException(
        `no puedes bajar el presupuesto a ${soles(monto)}: las tarjetas suman ${soles(a.tarjetas)} ` +
          `y las categorías ${soles(a.categorias)}; redúcelos primero`,
      );
    }
  }
}
