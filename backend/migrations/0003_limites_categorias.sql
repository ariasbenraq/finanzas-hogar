-- Límite por ciclo para cada categoría, en soles y en dólares. NULL = sin límite.
-- Los permisos de app.categorias ya cubren las columnas nuevas.
ALTER TABLE app.categorias
  ADD COLUMN IF NOT EXISTS limite     NUMERIC(12,2) CHECK (limite > 0),
  ADD COLUMN IF NOT EXISTS limite_usd NUMERIC(12,2) CHECK (limite_usd > 0);
