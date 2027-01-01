import { useEffect, useState } from 'react';
import { api, type CategoriaGasto, type Movimiento, type MovimientosPagina, type Periodo } from './api';
import { dinero, etiquetaFechaHora } from './format';
import SelectorPeriodo from './SelectorPeriodo';
import DividirCompra, { restoDe } from './DividirCompra';
import type { ReactNode } from 'react';

const PAGINA = 25;

interface Props {
  metodo: string; // id de tarjeta o 'efectivo'
  selector: ReactNode;
  periodos: Periodo[] | null;
  periodo: string;
  onPeriodo: (p: string) => void;
  version: number;
  categorias: CategoriaGasto[];
  onCambio: () => void;
  onEditar: (m: Movimiento) => void;
}

// Registro de movimientos del periodo de una tarjeta o del efectivo.
export default function Movimientos({ metodo, selector, periodos, periodo, onPeriodo, version, categorias, onCambio, onEditar }: Props) {
  const [categoriaId, setCategoriaId] = useState('');
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [pagina, setPagina] = useState(0);
  const [dividiendo, setDividiendo] = useState<string | null>(null); // clave con el panel abierto
  const [datos, setDatos] = useState<MovimientosPagina | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Al cambiar de periodo volvemos a la primera página.
  useEffect(() => {
    setPagina(0);
  }, [periodo]);

  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    setError(null);
    api
      .movimientos({
        metodo,
        periodo,
        categoriaId: categoriaId || null,
        limit: PAGINA,
        offset: pagina * PAGINA,
      })
      .then((d) => vigente && setDatos(d))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [metodo, periodo, categoriaId, pagina, version]);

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
  const cambiarFiltro = (fn: () => void) => {
    fn();
    setPagina(0);
  };

  return (
    <div className="pagina">
      {selector}
      <section className="filtros" aria-label="Filtros">
        {periodos && periodos.length > 0 && <SelectorPeriodo periodos={periodos} valor={periodo} onChange={onPeriodo} mensual={metodo === 'efectivo'} />}
        <select
          aria-label="Clasificación"
          value={categoriaId}
          onChange={(e) => cambiarFiltro(() => setCategoriaId(e.target.value))}
        >
          <option value="">Todas las categorías</option>
          <option value="sin">Sin categoría</option>
          {categorias
            .filter((c) => c.ambito === (metodo === 'efectivo' ? 'efectivo' : 'tarjeta'))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
        </select>
      </section>

      {datos && (
        <p className="suave conteo" aria-live="polite">
          {datos.total} {datos.total === 1 ? 'movimiento' : 'movimientos'}
        </p>
      )}
      {(error || errorAccion) && (
        <p className="error" role="alert">
          {error ?? errorAccion}
        </p>
      )}
      {!error && !datos && <p className="suave">Cargando…</p>}
      {datos && datos.items.length === 0 && (
        <p className="vacio suave">Sin movimientos con estos filtros.</p>
      )}

      {datos && datos.items.length > 0 && (
        <>
          <ul className="movs">
            {datos.items.map((m) => (
              <li key={m.clave} className="mov tarjeta">
                <div className="mov-fila">
                  <div className="mov-info">
                    <strong className="mov-nombre">{m.establecimiento ?? '—'}</strong>
                    <span className="suave mov-fecha">
                      {etiquetaFechaHora(m.fecha_local)} ·{' '}
                      <span className={m.categoria === 'efectivo' ? 'pildora verde' : 'pildora'}>
                        {m.categoria === 'efectivo' ? 'Efectivo' : 'Tarjeta'}
                      </span>
                    </span>
                  </div>
                  <span className="mov-monto">{dinero(m.monto, m.moneda)}</span>
                </div>
                <div className="mov-fila mov-pie">
                  {(m.partes.length === 0 || restoDe(m) > 0) && (
                    <select
                      className="select-categoria"
                      aria-label={`Categoría de ${m.establecimiento ?? 'movimiento'}`}
                      value={m.categoria_id ?? ''}
                      onChange={(e) => void asignar(m, e.target.value)}
                    >
                      <option value="">
                        Sin categoría{m.sugerencia_nombre ? ` (sugerida: ${m.sugerencia_nombre})` : ''}
                      </option>
                      {categorias.filter((c) => c.ambito === m.categoria).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  )}
                  {m.categoria_automatica && restoDe(m) > 0 && <span className="pildora gris">automática</span>}
                  <button
                    type="button"
                    className="secundario"
                    aria-expanded={dividiendo === m.clave}
                    onClick={() => setDividiendo(dividiendo === m.clave ? null : m.clave)}
                  >
                    {dividiendo === m.clave
                      ? 'Cerrar'
                      : m.partes.length > 0
                        ? `Dividida en ${m.partes.length + (restoDe(m) > 0 ? 1 : 0)}`
                        : 'Dividir'}
                  </button>
                  {m.manual && (
                    <div className="acciones-fila">
                      <button className="secundario" onClick={() => onEditar(m)}>
                        Editar
                      </button>
                      <button className="peligro" onClick={() => void eliminar(m)}>
                        Eliminar
                      </button>
                    </div>
                  )}
                </div>
                {dividiendo === m.clave && <DividirCompra movimiento={m} categorias={categorias.filter((c) => c.ambito === m.categoria)} onCambio={onCambio} />}
              </li>
            ))}
          </ul>

          <footer className="paginacion">
            <button className="secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
              Anterior
            </button>
            <span className="suave">
              {pagina + 1} / {totalPaginas}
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
    </div>
  );
}
