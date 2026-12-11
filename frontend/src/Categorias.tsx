import { useState } from 'react';
import { api, type CategoriaGasto } from './api';

// Administración de categorías: crear, renombrar y eliminar.
export default function Categorias({
  categorias,
  onCambio,
}: {
  categorias: CategoriaGasto[];
  onCambio: () => void;
}) {
  const [nueva, setNueva] = useState('');
  const [editando, setEditando] = useState<{ id: number; nombre: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function ejecutar(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      onCambio();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  return (
    <section className="tarjeta">
      <div className="fila-cabecera">
        <h2>Categorías</h2>
        <span className="suave nota-seccion">Lo que no tenga categoría aparece como "Sin categoría"</span>
      </div>
      <ul className="lista-categorias">
        {categorias.map((c) => (
          <li key={c.id}>
            {editando?.id === c.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void ejecutar(() => api.renombrarCategoria(c.id, editando.nombre)).then(
                    (ok) => ok && setEditando(null),
                  );
                }}
              >
                <input
                  autoFocus
                  value={editando.nombre}
                  maxLength={40}
                  onChange={(e) => setEditando({ id: c.id, nombre: e.target.value })}
                />
                <button type="submit">Guardar</button>
                <button type="button" className="secundario" onClick={() => setEditando(null)}>
                  Cancelar
                </button>
              </form>
            ) : (
              <>
                <span>{c.nombre}</span>
                <button className="secundario" onClick={() => setEditando({ id: c.id, nombre: c.nombre })}>
                  Renombrar
                </button>
                <button
                  className="peligro"
                  onClick={() => {
                    if (
                      window.confirm(
                        `¿Eliminar "${c.nombre}"? Sus movimientos pasarán a "Sin categoría".`,
                      )
                    )
                      void ejecutar(() => api.eliminarCategoria(c.id));
                  }}
                >
                  Eliminar
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="nueva-categoria"
        onSubmit={(e) => {
          e.preventDefault();
          if (!nueva.trim()) return;
          void ejecutar(() => api.crearCategoria(nueva.trim())).then((ok) => ok && setNueva(''));
        }}
      >
        <input placeholder="Nueva categoría" maxLength={40} value={nueva} onChange={(e) => setNueva(e.target.value)} />
        <button type="submit" disabled={!nueva.trim()}>
          Agregar
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
