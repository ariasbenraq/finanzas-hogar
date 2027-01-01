-- El efectivo se lleva por mes calendario (del 1 al último día), con su propio máximo y sus propias
-- categorías. Las categorías de tarjeta y sus límites siguen por ciclo de facturación.

-- ambito coincide con v_movimientos.fuente: un movimiento solo puede usar categorías de su ámbito.
ALTER TABLE app.categorias
  ADD COLUMN IF NOT EXISTS ambito TEXT NOT NULL DEFAULT 'tarjeta' CHECK (ambito IN ('tarjeta', 'efectivo'));

-- El nombre se repite sin problema entre ámbitos.
DROP INDEX IF EXISTS app.categorias_nombre_key;
CREATE UNIQUE INDEX IF NOT EXISTS categorias_ambito_nombre_key ON app.categorias (ambito, lower(btrim(nombre)));

INSERT INTO app.categorias (nombre, ambito) VALUES
  ('Movilidad personal', 'efectivo'), ('Movilidad trabajo', 'efectivo'), ('Otros', 'efectivo')
ON CONFLICT DO NOTHING;

-- En efectivo, "periodo" pasa a ser el mes calendario: se etiqueta AAAA-MM-25, como los ciclos.
CREATE OR REPLACE VIEW app.v_movimientos AS
WITH principal AS (
  SELECT id FROM app.metodos_pago WHERE es_principal
), base AS (
  SELECT 'c:' || c.id AS clave, c.id, c.fuente, c.fecha, c.establecimiento, c.monto, c.moneda,
         c.periodo AS periodo_orig, false AS manual,
         CASE WHEN c.fuente = 'tarjeta' THEN (SELECT id FROM principal) END AS metodo_id
  FROM public.consumos c
  WHERE c.fuente IN ('tarjeta', 'efectivo')
  UNION ALL
  SELECT 'e:' || e.id, e.id, 'efectivo', e.fecha, e.establecimiento, e.monto, e.moneda,
         NULL::date, true, NULL::int
  FROM app.gastos_efectivo e
  UNION ALL
  SELECT 'n:' || n.id, n.id, 'tarjeta', n.fecha, n.establecimiento, n.monto, n.moneda,
         NULL::date, false, n.metodo_id
  FROM app.consumos_ingesta n
)
SELECT b.clave, b.id, b.fuente, b.fecha, b.establecimiento, b.monto, b.moneda, b.manual,
       CASE WHEN b.fuente = 'efectivo'
            THEN date_trunc('month', b.fecha AT TIME ZONE 'America/Lima')::date + 24
            ELSE COALESCE(cy.periodo, b.periodo_orig) END AS periodo,
       b.metodo_id
FROM base b
LEFT JOIN app.ciclos cy
  ON cy.metodo_id = COALESCE(b.metodo_id, (SELECT id FROM principal))
 AND (b.fecha AT TIME ZONE 'America/Lima')::date BETWEEN cy.inicio AND cy.cierre;

