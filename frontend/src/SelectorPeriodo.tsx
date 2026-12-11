import type { Periodo } from './api';
import { etiquetaPeriodo } from './format';

interface Props {
  periodos: Periodo[];
  valor: string;
  onChange: (periodo: string) => void;
}

// Selector del periodo activo: flechas para ir al ciclo anterior/siguiente y lista completa.
// La lista llega ordenada del más reciente al más antiguo.
export default function SelectorPeriodo({ periodos, valor, onChange }: Props) {
  const i = periodos.findIndex((p) => p.periodo === valor);
  const anterior = i >= 0 && i + 1 < periodos.length ? periodos[i + 1] : null;
  const siguiente = i > 0 ? periodos[i - 1] : null;
  return (
    <div className="selector" role="group" aria-label="Periodo">
      <button
        type="button"
        className="secundario icono"
        aria-label="Periodo anterior"
        disabled={!anterior}
        onClick={() => anterior && onChange(anterior.periodo)}
      >
        ‹
      </button>
      <select aria-label="Periodo" value={valor} onChange={(e) => onChange(e.target.value)}>
        {periodos.map((p) => (
          <option key={p.periodo} value={p.periodo}>
            {etiquetaPeriodo(p.periodo)}
            {p.actual ? ' · actual' : ''}
            {p.parcial ? ' · parcial' : ''}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="secundario icono"
        aria-label="Periodo siguiente"
        disabled={!siguiente}
        onClick={() => siguiente && onChange(siguiente.periodo)}
      >
        ›
      </button>
    </div>
  );
}
