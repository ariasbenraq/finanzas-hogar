// El presupuesto global es el techo de dos repartos independientes: la suma de los presupuestos de
// las tarjetas activas y la suma de los límites por categoría. Todo se compara en céntimos.
const centimos = (n: number) => Math.round(n * 100);

// Indica si asignar `nuevo` rompe el techo. Mantener o reducir lo que ya había siempre se permite,
// para poder corregir datos que ya estén excedidos. Sin presupuesto global no hay techo.
export function excede(global: number | null, otros: number, nuevo: number, previo: number): boolean {
  if (global == null) return false;
  return centimos(nuevo) > centimos(previo) && centimos(otros) + centimos(nuevo) > centimos(global);
}
