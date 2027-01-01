import { useState } from 'react';
import { api, type CategoriaGasto, type Movimiento } from './api';
import { soloMonto } from './entrada';
import { dinero } from './format';

// Lo que aún no se ha separado, calculado en céntimos.
export function restoDe(m: Movimiento): number {
  const separado = m.partes.reduce((s, p) => s + Math.round(p.monto * 100), 0);
  return (Math.round(m.monto * 100) - separado) / 100;
}

interface Props {
  movimiento: Movimiento;
  categorias: CategoriaGasto[];
  onCambio: () => void;
}

// Panel para separar una compra por categorías, parte por parte. Cada parte se guarda al momento.
export default function DividirCompra({ movimiento: m, categorias, onCambio }: Props) {
  const [categoriaId, setCategoriaId] = useState('');
  const [monto, setMonto] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const resto = restoDe(m);

  async function ejecutar(accion: () => Promise<unknown>) {
    setGuardando(true);
    setError(null);
    try {
      await accion();
      onCambio();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setGuardando(false);
    }
  }

  async function separar() {
    const valor = Math.round(Number(monto.replace(',', '.')) * 100) / 100;
    if (!categoriaId) return setError('Elige una categoría');
    if (!Number.isFinite(valor) || valor <= 0) return setError('El monto debe ser un número mayor a 0');
    if (valor > resto) return setError(`Solo quedan ${dinero(resto, m.moneda)} por separar`);
    if (await ejecutar(() => api.separarParte(m.clave, Number(categoriaId), valor, nota.trim() || null))) {
      setCategoriaId('');
      setMonto('');
      setNota('');
    }
  }

  return (
    <div className="dividir">
      {m.partes.length > 0 && (
        <ul className="partes">
          {m.partes.map((p) => (
            <li key={p.id}>
              <span>
                {p.categoria}
                {p.nota && <span className="suave"> · {p.nota}</span>}
              </span>
              <span className="mov-monto">{dinero(p.monto, m.moneda)}</span>
              <button
                type="button"
                className="secundario"
                disabled={guardando}
                aria-label={`Quitar ${p.categoria} ${dinero(p.monto, m.moneda)}`}
                onClick={() => void ejecutar(() => api.quitarParte(m.clave, p.id))}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="suave resto" aria-live="polite">
        {resto > 0
          ? `Resto en ${m.categoria_nombre ?? 'Sin categoría'}: ${dinero(resto, m.moneda)}`
          : 'Toda la compra está separada.'}
      </p>

      {resto > 0 && (
        <form
          className="dividir-form"
          onSubmit={(e) => {
            e.preventDefault();
            void separar();
          }}
          noValidate
        >
          <select aria-label="Categoría de la parte" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
            <option value="">Categoría…</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Monto"
            aria-label="Monto de la parte"
            value={monto}
            onChange={(e) => setMonto(soloMonto(e.target.value))}
          />
          <input
            type="text"
            maxLength={120}
            autoComplete="off"
            placeholder="Nota: pilas, ropa…"
            aria-label="Nota de la parte"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
          <button type="submit" disabled={guardando}>
            Separar
          </button>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
