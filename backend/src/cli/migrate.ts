import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

// Aplica en orden los .sql de backend/migrations que aún no se hayan ejecutado.
// Requiere una conexión con el usuario DUEÑO de la base (dashboard_app no puede crear tablas):
//   MIGRATION_DATABASE_URL=postgres://dueño:clave@host:5432/consumos
async function main() {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) {
    console.error('Define MIGRATION_DATABASE_URL con el usuario dueño de la base');
    process.exit(1);
  }
  const dir = fileURLToPath(new URL('../../migrations', import.meta.url));
  const archivos = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

  const pool = new Pool({ connectionString: url });
  const cliente = await pool.connect();
  try {
    await cliente.query('CREATE SCHEMA IF NOT EXISTS app');
    await cliente.query(
      `CREATE TABLE IF NOT EXISTS app.migraciones (
         nombre TEXT PRIMARY KEY,
         aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );
    // Evita que dos ejecuciones simultáneas apliquen lo mismo.
    await cliente.query('SELECT pg_advisory_lock(727001)');
    const { rows } = await cliente.query('SELECT nombre FROM app.migraciones');
    const hechas = new Set(rows.map((r: { nombre: string }) => r.nombre));

    let aplicadas = 0;
    for (const archivo of archivos) {
      if (hechas.has(archivo)) continue;
      const sql = await readFile(join(dir, archivo), 'utf8');
      console.log(`Aplicando ${archivo}…`);
      try {
        await cliente.query('BEGIN');
        await cliente.query(sql);
        await cliente.query('INSERT INTO app.migraciones (nombre) VALUES ($1)', [archivo]);
        await cliente.query('COMMIT');
        aplicadas++;
      } catch (e) {
        await cliente.query('ROLLBACK');
        throw new Error(`Falló ${archivo}: ${(e as Error).message}`);
      }
    }
    console.log(aplicadas === 0 ? 'Base al día, nada que aplicar.' : `Listo: ${aplicadas} migración(es) aplicada(s).`);
  } finally {
    cliente.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
