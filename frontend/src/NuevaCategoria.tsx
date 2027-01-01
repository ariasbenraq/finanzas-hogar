import { useState } from 'react';
import { api } from './api';
import { soloMonto } from './entrada';
import Impacto, { excedente } from './Impacto';

// Botón que abre el alta de una categoría de tarjeta. Se usa en Plan y en Categorías.
export default function NuevaCategoria({
  presupuesto,
  asignado,
  onCreada,
}: {
  presupuesto: number | null;
  asignado: number; // suma de los límites actuales
  onCreada: (id: number) => void;
}) {
  const [creando, setCreando] = useState(false);
  const [nombre, setNombre] = useState('');
  const [limite, setLimite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Vacío = sin límite.
  const monto = limite.trim() ? Number(limite.replace(',', '.')) : null;
  const invalido = monto != null && !(Number.isFinite(monto) && monto > 0);
  const bloqueada = invalido || excedente(presupuesto, asignado, monto ?? 0, 0) > 0;

  function cerrar() {
    setCreando(false);
    setNombre('');
    setLimite('');
    setError(null);
  }

  async function agregar() {
    if (!nombre.trim() || bloqueada) return;
    setGuardando(true);
    setError(null);
    try {
      const creada = await api.crearCategoria(nombre.trim(), monto);
      cerrar();
      onCreada(creada.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!creando) {
    return (
      <button type="button" className="secundario" onClick={() => setCreando(true)}>
        + Nueva categoría
      </button>
    );
  }
  return (
    <section className="tarjeta">
      <h2>Nueva categoría</h2>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void agregar();
        }}
      >
        <label>
          Nombre
          <input maxLength={40} autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label>
          Límite en soles (opcional)
          <input inputMode="decimal" value={limite} onChange={(e) => setLimite(soloMonto(e.target.value))} />
        </label>
        <Impacto global={presupuesto} otros={asignado} nuevo={invalido ? 0 : (monto ?? 0)} previo={0} />
        {invalido && <p className="error">El límite debe ser mayor a 0, o vacío.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="acciones-form">
          <button type="button" className="secundario" onClick={cerrar}>
            Cancelar
          </button>
          <button type="submit" disabled={guardando || !nombre.trim() || bloqueada}>
            Agregar
          </button>
        </div>
      </form>
    </section>
  );
}
