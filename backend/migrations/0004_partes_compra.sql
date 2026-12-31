-- Partes de una compra separadas hacia otras categorías. Lo que no se separa queda en la categoría
-- del movimiento. El movimiento no cambia: los totales por tarjeta y periodo son los mismos.
-- movimiento_clave es la de app.v_movimientos: 'c:<id>', 'n:<id>' o 'e:<id>'.
CREATE TABLE IF NOT EXISTS app.consumo_partes (
  id               SERIAL PRIMARY KEY,
  movimiento_clave TEXT NOT NULL,
  categoria_id     INT NOT NULL REFERENCES app.categorias (id) ON DELETE CASCADE,
  monto            NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  nota             TEXT CHECK (length(nota) <= 120),
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consumo_partes_clave_idx ON app.consumo_partes (movimiento_clave);

GRANT SELECT, INSERT, UPDATE, DELETE ON app.consumo_partes TO dashboard_app;
GRANT USAGE ON SEQUENCE app.consumo_partes_id_seq TO dashboard_app;
