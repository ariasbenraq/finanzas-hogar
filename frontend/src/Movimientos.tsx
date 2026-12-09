import { useEffect, useState } from 'react';
import { api, type CategoriaGasto, type Movimiento, type MovimientosPagina } from './api';
import { dinero, etiquetaFechaHora } from './format';
import EfectivoForm from './EfectivoForm';

const PAGINA = 25;

const OPCIONES = [
  { valor: '', texto: 'Todas' },
  { valor: 'tarjeta', texto: 'Tarjeta' },
  { valor: 'efectivo', texto: 'Efectivo' },
];

export default function Movimientos({
  periodo,
  version,
  categorias,
  onCambio,
}: {
  periodo: string;
  version: number;
  categorias: CategoriaGasto[];
  onCambio: () => void;
}) {
  const [categoria, setCategoria] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [formAbierto, setFormAbierto] = useState(false);
  const [editando, setEditando] = useState<Movimiento | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [pagina, setPagina] = useState(0);
  const [datos, setDatos] = useState<MovimientosPagina | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Al cambiar de periodo volvemos a la primera página.
  useEffect(() => {
    setPagina(0);
  }, [periodo]);

  useEffect(() => {
    let vigente = true;
    setDatos(null);
    setError(null);
    api
      .movimientos({
        periodo,
        categoria: categoria || null,
        categoriaId: categoriaId || null,
        limit: PAGINA,
        offset: pagina * PAGINA,
      })
      .then((d) => vigente && setDatos(d))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [periodo, categoria, categoriaId, pagina, version]);

  async function asignar(m: Movimiento, valor: string) {
    setErrorAccion(null);
    try {
      await api.asignarCategoria(m.clave, valor ? Number(valor) : null);
      onCambio();
    } catch (e) {
      setErrorAccion((e as Error).message);
    }
  }

  async function eliminar(m: Movimiento) {
    if (!window.confirm(`¿Eliminar el gasto en efectivo "${m.establecimiento}"?`)) return;
    setErrorAccion(null);
    try {
      await api.eliminarEfectivo(Number(m.clave.slice(2)));
      onCambio();
    } catch (e) {
      setErrorAccion((e as Error).message);
    }
  }

  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / PAGINA)) : 1;

  return (
    <section className="tarjeta movimientos">
      <div className="cabecera-movimientos">
        <h2>Movimientos</h2>
        <div className="filtro">
          <label>
            <span className="suave">Categoría</span>
            <select
              value={categoria}
              onChange={(e) => {
                setCategoria(e.target.value);
                setPagina(0);
              }}
            >
              {OPCIONES.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.texto}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="suave">Clasificación</span>
            <select
              value={categoriaId}
              onChange={(e) => {
                setCategoriaId(e.target.value);
                setPagina(0);
              }}
            >
              <option value="">Todas</option>
              <option value="sin">Sin categoría</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          {datos && <span className="suave">{datos.total} movimientos</span>}
          <button
            onClick={() => {
              setEditando(null);
              setFormAbierto(true);
            }}
          >
            + Gasto en efectivo
          </button>
        </div>
      </div>

      {(error || errorAccion) && (
        <p className="error" role="alert">
          {error ?? errorAccion}
        </p>
      )}
      {!error && !datos && <p className="suave">Cargando…</p>}
      {datos && datos.items.length === 0 && <p className="suave">Sin movimientos en este periodo.</p>}

      {datos && datos.items.length > 0 && (
        <>
          <div className="tabla-scroll">
            <table className="tabla">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Establecimiento</th>
                  <th>Categoría</th>
                  <th className="num">Monto</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {datos.items.map((m) => (
                  <tr key={m.clave}>
                    <td className="fecha">{etiquetaFechaHora(m.fecha_local)}</td>
                    <td className="estab" title={m.establecimiento ?? ''}>
                      {m.establecimiento ?? '—'}{' '}
                      <span className={m.categoria === 'efectivo' ? 'pildora verde' : 'pildora'}>
                        {m.categoria === 'efectivo' ? 'Efectivo' : 'Tarjeta'}
                      </span>
                    </td>
                    <td>
                      <select
                        className="select-categoria"
                        aria-label={`Categoría de ${m.establecimiento ?? 'movimiento'}`}
                        value={m.categoria_id ?? ''}
                        onChange={(e) => void asignar(m, e.target.value)}
                      >
                        <option value="">
                          Sin categoría
                          {m.sugerencia_nombre ? ` (sugerida: ${m.sugerencia_nombre})` : ''}
                        </option>
                        {categorias.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nombre}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">{dinero(m.monto, m.moneda)}</td>
                    <td className="acciones-fila">
                      {m.manual && (
                        <>
                          <button
                            className="secundario"
                            onClick={() => {
                              setEditando(m);
                              setFormAbierto(true);
                            }}
                          >
                            Editar
                          </button>
                          <button className="peligro" onClick={() => void eliminar(m)}>
                            Eliminar
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="paginacion">
            <button className="secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
              Anterior
            </button>
            <span className="suave">
              Página {pagina + 1} de {totalPaginas}
            </span>
            <button
              className="secundario"
              disabled={pagina + 1 >= totalPaginas}
              onClick={() => setPagina((p) => p + 1)}
            >
              Siguiente
            </button>
          </footer>
        </>
      )}

      <EfectivoForm
        abierto={formAbierto}
        editando={editando}
        categorias={categorias}
        onCerrar={() => {
          setFormAbierto(false);
          setEditando(null);
        }}
        onGuardado={() => {
          setFormAbierto(false);
          setEditando(null);
          onCambio();
        }}
      />
    </section>
  );
}
