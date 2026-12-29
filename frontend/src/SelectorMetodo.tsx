import type { Metodo } from './api';

// Elige qué se está viendo: una tarjeta o el efectivo.
export default function SelectorMetodo({
  metodos,
  valor,
  onChange,
}: {
  metodos: Metodo[];
  valor: string;
  onChange: (vista: string) => void;
}) {
  const opciones = [
    ...metodos.map((m) => ({ valor: String(m.id), texto: m.nombre, color: m.color })),
    { valor: 'efectivo', texto: 'Efectivo', color: 'var(--exito)' },
  ];
  return (
    <div className="chips" role="radiogroup" aria-label="Método de pago">
      {opciones.map((o) => (
        <label key={o.valor} className={valor === o.valor ? 'chip activo' : 'chip'}>
          <input type="radio" name="metodo" checked={valor === o.valor} onChange={() => onChange(o.valor)} />
          <span>
            <span className="punto" style={{ background: o.color }} />
            {o.texto}
          </span>
        </label>
      ))}
    </div>
  );
}
