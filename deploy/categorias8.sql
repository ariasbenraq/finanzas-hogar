-- Categorías manuales, gastos en efectivo, cortes editables y vista unificada de movimientos.
-- Se aplica con el usuario dueño de la base (dev o n8n en prod). No toca public.consumos.

CREATE SCHEMA IF NOT EXISTS app;

-- Categorías definidas por el usuario.
CREATE TABLE IF NOT EXISTS app.categorias (
  id     SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 40)
);
CREATE UNIQUE INDEX IF NOT EXISTS categorias_nombre_key ON app.categorias (lower(btrim(nombre)));

INSERT INTO app.categorias (nombre) VALUES
  ('Alimentos'), ('Salud'), ('Muchísimos'), ('Regalos'), ('Libros'),
  ('Librería'), ('Colegio'), ('Educación'), ('Proyectos')
ON CONFLICT DO NOTHING;

-- Categoría asignada a mano a un movimiento. Clave: 'c:<id>' (consumos) o 'e:<id>' (efectivo manual).
-- Sin fila = "Sin categoría". Al borrar una categoría el movimiento vuelve a "Sin categoría".
CREATE TABLE IF NOT EXISTS app.consumo_categoria (
  movimiento_clave TEXT PRIMARY KEY,
  categoria_id     INT NOT NULL REFERENCES app.categorias (id) ON DELETE CASCADE
);

-- Las reglas pasan a ser solo sugerencias: ya no se limitan a la lista fija anterior.
ALTER TABLE app.reglas_categorias DROP CONSTRAINT IF EXISTS reglas_categorias_categoria_check;

-- Gastos en efectivo registrados a mano.
CREATE TABLE IF NOT EXISTS app.gastos_efectivo (
  id              SERIAL PRIMARY KEY,
  fecha           TIMESTAMPTZ NOT NULL,
  establecimiento TEXT NOT NULL CHECK (length(btrim(establecimiento)) > 0),
  monto           NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  moneda          CHAR(1) NOT NULL CHECK (moneda IN ('S', 'D')),
  nota            TEXT,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Corte por defecto (día del mes en que cierra el ciclo).
INSERT INTO app.config (clave, valor) VALUES ('dia_corte_default', 25)
ON CONFLICT (clave) DO NOTHING;

-- Ciclos faltantes desde el último existente hasta fines de 2027 (corte por defecto; pago = cierre + 27 días).
INSERT INTO app.ciclos (periodo, inicio, cierre, pago)
SELECT p::date,
       (date_trunc('month', p) + (d.dia) * interval '1 day')::date,
       (date_trunc('month', p) + interval '1 month' + (d.dia - 1) * interval '1 day')::date,
       (date_trunc('month', p) + interval '1 month' + (d.dia - 1 + 27) * interval '1 day')::date
FROM generate_series('2026-12-25'::date, '2027-12-25'::date, interval '1 month') AS p,
     (SELECT valor::int AS dia FROM app.config WHERE clave = 'dia_corte_default') AS d
ON CONFLICT (periodo) DO NOTHING;

-- El primer ciclo generado empieza el día siguiente al cierre del último ciclo sembrado.
UPDATE app.ciclos c SET inicio = p.cierre + 1
FROM app.ciclos p
WHERE c.periodo = '2026-12-25' AND p.periodo = '2026-11-25';

-- Movimientos unificados: consumos de tarjeta/efectivo (Yape/Plin quedan ocultos) + efectivo manual.
-- El periodo sale de app.ciclos según la fecha local, para respetar los cortes editados.
CREATE OR REPLACE VIEW app.v_movimientos AS
WITH base AS (
  SELECT 'c:' || c.id AS clave, c.id, c.fuente, c.fecha, c.establecimiento, c.monto, c.moneda,
         c.periodo AS periodo_orig, false AS manual
  FROM public.consumos c
  WHERE c.fuente IN ('tarjeta', 'efectivo')
  UNION ALL
  SELECT 'e:' || e.id, e.id, 'efectivo', e.fecha, e.establecimiento, e.monto, e.moneda,
         NULL::date, true
  FROM app.gastos_efectivo e
)
SELECT b.clave, b.id, b.fuente, b.fecha, b.establecimiento, b.monto, b.moneda, b.manual,
       COALESCE(cy.periodo, b.periodo_orig) AS periodo
FROM base b
LEFT JOIN app.ciclos cy
  ON (b.fecha AT TIME ZONE 'America/Lima')::date BETWEEN cy.inicio AND cy.cierre;

GRANT SELECT ON app.categorias, app.consumo_categoria, app.gastos_efectivo, app.v_movimientos TO dashboard_app;
GRANT INSERT, UPDATE, DELETE ON app.categorias, app.consumo_categoria, app.gastos_efectivo TO dashboard_app;
GRANT USAGE ON SEQUENCE app.categorias_id_seq, app.gastos_efectivo_id_seq TO dashboard_app;
GRANT INSERT, UPDATE, DELETE ON app.ciclos, app.config TO dashboard_app;
