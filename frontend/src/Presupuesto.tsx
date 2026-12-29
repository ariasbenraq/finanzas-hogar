import { useState } from 'react';
import type { Presupuesto as PresupuestoDatos } from './api';
import { dinero } from './format';

// Barra de presupuesto (soles). Marca el avance real y la proyección del ciclo.
// Con `onGuardar` el monto se puede editar aquí mismo (presupuesto global).
export default function Presupuesto({
  titulo,
  datos,
  onGuardar,
}: {
  titulo: string;
  datos: PresupuestoDatos;
  onGuardar?: (monto: number) => Promise<void>;
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const monto = datos.monto ?? 0;
  if (monto <= 0 && !onGuardar) return null;
  const pct = Math.min(100, datos.porcentaje ?? 0);
  const pctProy = monto > 0 ? Math.min(100, (datos.proyeccion / monto) * 100) : 0;

  async function guardar() {
    const n = Number((editando ?? '').replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) return setError('Ingresa un monto válido');
    try {
      await onGuardar!(n);
      setEditando(null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className={`tarjeta presupuesto ${datos.excedido ? 'excedido' : ''}`}>
      <div className="fila-cabecera">
        <h2>{titulo}</h2>
        {monto > 0 && (
          <span className={datos.excedido ? 'pildora rojo' : 'pildora verde'}>
            {datos.excedido ? 'Proyección excedida' : 'Dentro del presupuesto'}
          </span>
        )}
      </div>
      <p className="presupuesto-cifras">
        <strong>{dinero(datos.gastado, datos.moneda)}</strong>
        <span className="suave"> de {dinero(monto, datos.moneda)}</span>
      </p>
      <div className="barra-avance">
        <div className="barra-relleno" style={{ width: `${pct}%` }} />
        <div className="barra-marca" style={{ left: `${pctProy}%` }} title="Proyección del ciclo" />
      </div>
      <div className="presupuesto-pie">
        <span className="suave">{Math.round(datos.porcentaje ?? 0)}% consumido</span>
        <span className={datos.excedido ? 'error' : 'suave'}>
          Proyección {dinero(datos.proyeccion, datos.moneda)}
          {monto > 0 && ` (${Math.round((datos.proyeccion / monto) * 100)}%)`}
        </span>
      </div>
      {onGuardar &&
        (editando == null ? (
          <button className="secundario" onClick={() => setEditando(String(monto))}>
            Editar presupuesto
          </button>
        ) : (
          <form
            className="edicion-corte"
            onSubmit={(e) => {
              e.preventDefault();
              void guardar();
            }}
          >
            <label>
              Presupuesto global (S/)
              <input inputMode="decimal" value={editando} onChange={(e) => setEditando(e.target.value)} />
            </label>
            <button type="submit">Guardar</button>
            <button type="button" className="secundario" onClick={() => setEditando(null)}>
              Cancelar
            </button>
          </form>
        ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
