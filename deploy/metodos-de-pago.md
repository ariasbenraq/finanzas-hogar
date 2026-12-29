# Métodos de pago: puesta en marcha

Cada tarjeta se configura en **Configuración** (corte, pago, línea, presupuesto y formato del correo).
BCP Visa la sigue cargando n8n en `public.consumos`; las demás entran por `POST /api/ingesta`
y se guardan en `app.consumos_ingesta`.

## Despliegue (una sola vez)

1. Respaldo: `pg_dump` de la base `consumos`.
2. En el `.env` del NAS: `INGESTA_TOKEN=` con el resultado de `openssl rand -hex 32`.
3. Desplegar (push a `main`).
4. Migrar (el workflow no lo hace; hasta entonces el panel falla):

       docker compose -f docker-compose.prod.yml run --rm \
         -e MIGRATION_DATABASE_URL='postgres://DUEÑO:CLAVE@datagastos_db:5432/consumos' \
         finanzas-api node dist/cli/migrate.js

5. En n8n: importar `deploy/n8n-ingesta.json`; crear una credencial *Header Auth*
   (`Authorization` = `Bearer <INGESTA_TOKEN>`) en los dos nodos HTTP, elegir la credencial de Gmail,
   ejecutar una vez a mano y activar. n8n debe compartir la red `n8n_net` con `finanzas-api`.

La primera ejecución trae los consumos de los últimos 7 días. Para algo más antiguo, ampliar
temporalmente `newer_than:7d`. Releer un correo ya registrado no lo duplica.

## Agregar otra tarjeta

Configuración → **Agregar tarjeta** → pegar un correo de ejemplo → revisar las etiquetas y la vista
previa → Guardar. No hay que tocar n8n.
