-- Métodos de pago configurables: cada tarjeta tiene su ciclo, línea, presupuesto y formato de correo.
-- Se aplica con el usuario dueño de la base. No toca public.consumos.

CREATE TABLE IF NOT EXISTS app.metodos_pago (
  id            SERIAL PRIMARY KEY,
  nombre        TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 40),
  banco         TEXT NOT NULL,
  tipo          TEXT NOT NULL DEFAULT 'credito' CHECK (tipo IN ('credito', 'debito')),
  ultimos4      TEXT CHECK (ultimos4 ~ '^\d{4}$'),
  linea_credito NUMERIC(12,2),
  moneda_linea  CHAR(1) NOT NULL DEFAULT 'S' CHECK (moneda_linea IN ('S', 'D')),
  dia_corte     INT NOT NULL CHECK (dia_corte BETWEEN 1 AND 31),
  pago_modo     TEXT NOT NULL DEFAULT 'dia' CHECK (pago_modo IN ('dia', 'dias')),
  pago_valor    INT NOT NULL CHECK (pago_valor BETWEEN 1 AND 60),
  presupuesto   NUMERIC(12,2),
  lectura       TEXT NOT NULL DEFAULT 'correo' CHECK (lectura IN ('externa', 'correo')),
  formato       JSONB,
  color         TEXT NOT NULL DEFAULT '#2563eb',
  es_principal  BOOLEAN NOT NULL DEFAULT false,
  activo        BOOLEAN NOT NULL DEFAULT true,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS metodos_pago_nombre_key ON app.metodos_pago (lower(btrim(nombre)));
-- Solo puede haber una tarjeta principal: recibe los consumos que ya carga n8n en public.consumos.
CREATE UNIQUE INDEX IF NOT EXISTS metodos_pago_principal_key ON app.metodos_pago ((true)) WHERE es_principal;

INSERT INTO app.metodos_pago
  (nombre, banco, dia_corte, pago_modo, pago_valor, linea_credito, presupuesto, lectura, es_principal)
VALUES (
  'BCP Visa', 'BCP',
  COALESCE((SELECT valor::int FROM app.config WHERE clave = 'dia_corte_default'), 25),
  'dias', 27,
  (SELECT linea_total FROM app.banco WHERE moneda = 'S'),
  (SELECT valor FROM app.config WHERE clave = 'presupuesto_tarjeta_soles'),
  'externa', true
);

INSERT INTO app.metodos_pago
  (nombre, banco, dia_corte, pago_modo, pago_valor, lectura, color, formato)
VALUES (
  'Sip', 'Financiera Oh! (Sip)', 28, 'dia', 25, 'correo', '#e11d74',
  '{
    "remitente": "no-reply@servicioalcliente.sip.pe",
    "asunto": "realizaste un consumo",
    "etiquetas": {
      "establecimiento": "Establecimiento:",
      "monto": "Monto:",
      "fecha": "Fecha de operación:",
      "tarjeta": "Tarjeta Titular:"
    },
    "decimal": ".",
    "monedas": { "S": ["S/.", "S/"], "D": ["US$", "USD", "$"] },
    "moneda_defecto": "S"
  }'::jsonb
);

-- Ciclos y línea pasan a ser por tarjeta. Lo que ya existía es de la principal.
ALTER TABLE app.ciclos ADD COLUMN metodo_id INT REFERENCES app.metodos_pago (id) ON DELETE CASCADE;
UPDATE app.ciclos SET metodo_id = (SELECT id FROM app.metodos_pago WHERE es_principal);
ALTER TABLE app.ciclos ALTER COLUMN metodo_id SET NOT NULL;
ALTER TABLE app.ciclos DROP CONSTRAINT ciclos_pkey;
ALTER TABLE app.ciclos ADD PRIMARY KEY (metodo_id, periodo);

ALTER TABLE app.banco ADD COLUMN metodo_id INT REFERENCES app.metodos_pago (id) ON DELETE CASCADE;
UPDATE app.banco SET metodo_id = (SELECT id FROM app.metodos_pago WHERE es_principal);
ALTER TABLE app.banco ALTER COLUMN metodo_id SET NOT NULL;
ALTER TABLE app.banco DROP CONSTRAINT banco_pkey;
ALTER TABLE app.banco ADD PRIMARY KEY (metodo_id, moneda);

-- Sip: cierra el 28 y se paga el 25 del mes siguiente. Desde el ciclo 29 nov – 28 dic 2026.
INSERT INTO app.ciclos (metodo_id, periodo, inicio, cierre, pago)
SELECT m.id, p::date,
       (date_trunc('month', p) + interval '28 days')::date,
       (date_trunc('month', p) + interval '1 month 27 days')::date,
       (date_trunc('month', p) + interval '2 months 24 days')::date
FROM app.metodos_pago m,
     generate_series('2026-11-25'::date, '2027-12-25'::date, interval '1 month') AS p
WHERE m.nombre = 'Sip';

-- Correos recibidos. mensaje_id evita registrar dos veces el mismo aviso.
CREATE TABLE IF NOT EXISTS app.notificaciones (
  id          SERIAL PRIMARY KEY,
  mensaje_id  TEXT UNIQUE NOT NULL,
  remitente   TEXT NOT NULL,
  asunto      TEXT NOT NULL,
  texto       TEXT,            -- se vacía a los 90 días
  recibido_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  metodo_id   INT REFERENCES app.metodos_pago (id) ON DELETE SET NULL,
  estado      TEXT NOT NULL CHECK (estado IN ('registrado', 'ignorado', 'error')),
  detalle     TEXT
);

CREATE TABLE IF NOT EXISTS app.consumos_ingesta (
  id              SERIAL PRIMARY KEY,
  metodo_id       INT NOT NULL REFERENCES app.metodos_pago (id),
  notificacion_id INT UNIQUE NOT NULL REFERENCES app.notificaciones (id),
  fecha           TIMESTAMPTZ NOT NULL,
  establecimiento TEXT NOT NULL,
  monto           NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  moneda          CHAR(1) NOT NULL CHECK (moneda IN ('S', 'D')),
  nro_operacion   TEXT
);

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
       COALESCE(cy.periodo, b.periodo_orig) AS periodo,
       b.metodo_id
FROM base b
LEFT JOIN app.ciclos cy
  ON cy.metodo_id = COALESCE(b.metodo_id, (SELECT id FROM principal))
 AND (b.fecha AT TIME ZONE 'America/Lima')::date BETWEEN cy.inicio AND cy.cierre;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON app.metodos_pago, app.notificaciones, app.consumos_ingesta TO dashboard_app;
GRANT SELECT ON app.v_movimientos TO dashboard_app;
GRANT USAGE ON SEQUENCE app.metodos_pago_id_seq, app.notificaciones_id_seq, app.consumos_ingesta_id_seq
  TO dashboard_app;
