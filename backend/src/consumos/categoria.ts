// Categoría efectiva de cada movimiento: la asignada a mano y, si no hay, la última que se asignó
// a mano a un movimiento del mismo comercio. Se calcula al leer; no escribe nada.
const comercio = (col: string) => `upper(btrim(regexp_replace(${col}, '\\s+', ' ', 'g')))`;

// Subconsulta (clave, categoria_id, automatica) para usar en un JOIN. Solo valen categorías del
// mismo ámbito que el movimiento: un gasto en efectivo nunca cuenta en una categoría de tarjeta.
export const CATEGORIA_EFECTIVA = `(
  WITH asignada AS (
    SELECT c.movimiento_clave, c.categoria_id, k.ambito
      FROM app.consumo_categoria c
      JOIN app.categorias k ON k.id = c.categoria_id
  ), aprendida AS (
    SELECT DISTINCT ON (1, 2) ${comercio('v.establecimiento')} AS comercio, a.ambito, a.categoria_id
      FROM asignada a
      JOIN app.v_movimientos v ON v.clave = a.movimiento_clave AND v.fuente = a.ambito
     ORDER BY 1, 2, v.fecha DESC, v.clave DESC
  )
  SELECT v.clave, COALESCE(c.categoria_id, a.categoria_id) AS categoria_id,
         (c.categoria_id IS NULL AND a.categoria_id IS NOT NULL) AS automatica
    FROM app.v_movimientos v
    LEFT JOIN asignada c ON c.movimiento_clave = v.clave AND c.ambito = v.fuente
    LEFT JOIN aprendida a ON a.comercio = ${comercio('v.establecimiento')} AND a.ambito = v.fuente
)`;

// Gasto repartido por categoría: una fila por cada parte separada y otra con el resto del
// movimiento. Para sumar o filtrar por categoría; los totales generales usan app.v_movimientos.
export const GASTOS = `(
  SELECT m.clave, m.fecha, m.periodo, m.fuente, m.metodo_id, m.moneda,
         CASE WHEN k.ambito = m.fuente THEN k.id END AS categoria_id, p.monto
    FROM app.consumo_partes p
    JOIN app.v_movimientos m ON m.clave = p.movimiento_clave
    JOIN app.categorias k ON k.id = p.categoria_id
  UNION ALL
  SELECT m.clave, m.fecha, m.periodo, m.fuente, m.metodo_id, m.moneda, cc.categoria_id,
         m.monto - COALESCE(s.total, 0)
    FROM app.v_movimientos m
    LEFT JOIN ${CATEGORIA_EFECTIVA} cc ON cc.clave = m.clave
    LEFT JOIN (SELECT movimiento_clave, SUM(monto) AS total
                 FROM app.consumo_partes GROUP BY 1) s ON s.movimiento_clave = m.clave
   WHERE s.total IS NULL OR m.monto > s.total
)`;
