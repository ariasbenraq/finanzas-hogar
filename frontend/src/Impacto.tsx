import { dinero } from './format';

// Por cuánto se pasa del global al asignar `nuevo`; 0 si se puede. Mantener o reducir lo que ya
// había siempre se permite. Es la misma regla que valida el servidor.
export function excedente(global: number | null, otros: number, nuevo: number, previo: number): number {
  if (global == null || Math.round(nuevo * 100) <= Math.round(previo * 100)) return 0;
  return Math.max(0, Math.round((otros + nuevo - global) * 100)) / 100;
}

// Muestra, antes de guardar, cómo queda el presupuesto global con el monto que se está escribiendo.
export default function Impacto({
  global,
  otros,
  nuevo,
  previo,
}: {
  global: number | null;
  otros: number;
  nuevo: number;
  previo: number;
}) {
  if (global == null) return null;
  const disponible = Math.max(0, Math.round((global - otros) * 100) / 100);
  const sobra = excedente(global, otros, nuevo, previo);
  return (
    <div className="impacto" aria-live="polite">
      <dl className="detalle">
        <div>
          <dt>Presupuesto global</dt>
          <dd>{dinero(global, 'S')}</dd>
        </div>
        <div>
          <dt>Ya asignado</dt>
          <dd>{dinero(otros, 'S')}</dd>
        </div>
        <div>
          <dt>Disponible</dt>
          <dd>{dinero(disponible, 'S')}</dd>
        </div>
      </dl>
      {sobra > 0 && (
        <p className="error" role="alert">
          No se puede asignar {dinero(nuevo, 'S')}: excede por {dinero(sobra, 'S')}.
        </p>
      )}
    </div>
  );
}
