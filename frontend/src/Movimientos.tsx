import { useEffect, useState } from 'react';
import { api, type CategoriaGasto, type Metodo, type Movimiento, type MovimientosPagina, type Periodo, type Resumen } from './api';
import { dinero, etiquetaDia, hoyLima } from './format';
import { PeriodoPlegable } from './SelectorPeriodo';
import SelectorMetodo from './SelectorMetodo';
import DividirCompra, { restoDe } from './DividirCompra';

const PAGINA = 25;

interface Props {
  metodos: Metodo[];
  version: number;
  categorias: CategoriaGasto[];
  onCambio: () => void;
  onEditar: (m: Movimiento) => void;
}

function etiquetaGrupo(dia: string): string {
  const hoy = hoyLima();
  if (dia === hoy) return 'Hoy';
  if (dia === new Date(Date.parse(hoy) - 86_400_000).toISOString().slice(0, 10)) return 'Ayer';
  return etiquetaDia(dia).replace('-', ' ');
}

// Gasto de cada día en los últimos 7 que tienen sentido: hasta hoy, o hasta el último gasto del periodo.
// Al tocar una barra (o pasar el mouse) se ve el monto de ese día.
function PorDia({ porDia, actual }: { porDia: { dia: string; monto: number }[]; actual: boolean }) {
  const [tocado, setTocado] = useState<string | null>(null);
  const [encima, setEncima] = useState<string | null>(null);
  const fin = actual ? hoyLima() : porDia.at(-1)?.dia;
  if (!fin) return null;
  const semana = Array.from({ length: 7 }, (_, i) => {
    const dia = new Date(Date.parse(fin) - (6 - i) * 86_400_000).toISOString().slice(0, 10);
    return { dia, monto: porDia.filter((g) => g.dia === dia).reduce((s, g) => s + g.monto, 0) };
  });
  const max = Math.max(...semana.map((d) => d.monto));
  if (max <= 0) return null;
  const visto = semana.find((d) => d.dia === (encima ?? tocado)) ?? semana.find((d) => d.monto === max)!;
  const esElMayor = visto.monto === max;
  return (
    <section className="por-dias" aria-label="Gasto por día">
      <div className="fila-cabecera">
        <h2>Gasto por día · 7 días</h2>
        <p aria-live="polite">
          {etiquetaGrupo(visto.dia)}
          {!encima && !tocado && esElMayor ? ' (el mayor)' : ''}: <strong>{dinero(visto.monto, 'S')}</strong>
        </p>
      </div>
      <div className="barras-dia">
        {semana.map((d) => (
          <button
            key={d.dia}
            type="button"
            className={d.dia === visto.dia ? 'vista' : ''}
            aria-label={`${etiquetaGrupo(d.dia)}: ${dinero(d.monto, 'S')}`}
            aria-pressed={d.dia === visto.dia}
            title={`${etiquetaGrupo(d.dia)}: ${dinero(d.monto, 'S')}`}
            onClick={() => setTocado(d.dia)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setEncima(d.dia)}
            onPointerLeave={() => setEncima(null)}
          >
            <span className="columna" style={{ height: `${Math.max(3, (d.monto / max) * 56)}px` }} />
            <span>{Number(d.dia.slice(8))}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// Movimientos del periodo: juntos o por método. Al tocar uno se abre lo que se puede hacer con él.
export default function Movimientos({ metodos, version, categorias, onCambio, onEditar }: Props) {
  const [filtro, setFiltro] = useState('todo');
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [pagina, setPagina] = useState(0);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [dividiendo, setDividiendo] = useState(false);
  const [datos, setDatos] = useState<MovimientosPagina | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null); // solo para las fechas del ciclo

  // "Todo" usa los ciclos de la tarjeta principal; el efectivo, sus meses.
  const fuentePeriodos = filtro === 'todo' ? String(metodos[0]?.id ?? '') : filtro;
  const efectivo = filtro === 'efectivo';

  useEffect(() => {
    if (!fuentePeriodos) return;
    let vigente = true;
    api
      .periodos(fuentePeriodos)
      .then((ps) => {
        if (!vigente) return;
        setPeriodos(ps);
        // Se conserva el periodo si también existe en la nueva lista.
        setPeriodo((p) => (ps.some((x) => x.periodo === p) ? p : ((ps.find((x) => x.actual) ?? ps[0])?.periodo ?? '')));
      })
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [fuentePeriodos, version]);

  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    setError(null);
    api
      .movimientos({ metodo: filtro, periodo, categoriaId: categoriaId || null, limit: PAGINA, offset: pagina * PAGINA })
      .then((d) => vigente && setDatos(d))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [filtro, periodo, categoriaId, pagina, version]);

  useEffect(() => {
    if (!periodo || efectivo || !fuentePeriodos) return;
    let vigente = true;
    api
      .resumen(fuentePeriodos, periodo)
      .then((r) => vigente && setResumen(r))
      .catch(() => vigente && setResumen(null));
    return () => {
      vigente = false;
    };
  }, [fuentePeriodos, periodo, efectivo, version]);
  const ciclo = resumen?.periodo === periodo ? resumen.ciclo : null;

  const reiniciar = () => {
    setPagina(0);
    setAbierto(null);
    setDatos(null);
  };

  async function ejecutar(fn: () => Promise<unknown>) {
    setErrorAccion(null);
    try {
      await fn();
      onCambio();
    } catch (e) {
      setErrorAccion((e as Error).message);
    }
  }

  const nombreMetodo = (m: Movimiento) =>
    m.categoria === 'efectivo' ? 'Efectivo' : (metodos.find((x) => x.id === m.metodo_id)?.nombre ?? 'Tarjeta');

  const detalle = (m: Movimiento) => {
    if (m.partes.length > 0) return `Dividida en ${m.partes.length + (restoDe(m) > 0 ? 1 : 0)}`;
    return m.categoria_nombre ?? 'Sin categoría';
  };

  // El total de "Todo" es solo de tarjetas, como el presupuesto; el efectivo se mira aparte.
  const fuente = efectivo ? 'efectivo' : 'tarjeta';
  const propios = datos?.por_dia.filter((g) => g.fuente === fuente) ?? [];
  const suma = (moneda: string) => propios.filter((g) => g.moneda === moneda).reduce((s, g) => s + g.monto, 0);
  const titulo = efectivo
    ? 'Gastado en efectivo'
    : filtro === 'todo'
      ? 'Gastado con tarjetas'
      : `Gastado con ${metodos.find((m) => String(m.id) === filtro)?.nombre ?? 'la tarjeta'}`;

  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / PAGINA)) : 1;
  const mayor = Math.max(1, ...(datos?.items.map((m) => m.monto) ?? []));
  const opciones = categorias.filter((c) => filtro === 'todo' || c.ambito === fuente);

  return (
    <div className="pagina movimientos">
      {periodos && periodo && (
        <PeriodoPlegable
          periodos={periodos}
          valor={periodo}
          mensual={efectivo}
          inicio={ciclo?.inicio}
          cierre={ciclo?.cierre}
          onChange={(p) => {
            setPeriodo(p);
            reiniciar();
          }}
        />
      )}

      {datos && (
        <section className="principal">
          <p className="suave">{titulo}</p>
          <p className="cifra">{dinero(suma('S'), 'S')}</p>
          {suma('D') > 0 && <p className="suave">además {dinero(suma('D'), 'D')}</p>}
        </section>
      )}

      <SelectorMetodo
        conTodo
        metodos={metodos}
        valor={filtro}
        onChange={(v) => {
          setFiltro(v);
          setCategoriaId('');
          reiniciar();
        }}
      />

      {datos && (
        <PorDia
          key={`${filtro}${periodo}${categoriaId}`}
          porDia={propios.filter((g) => g.moneda === 'S')}
          actual={!!periodos?.find((p) => p.periodo === periodo)?.actual}
        />
      )}

      <select
        aria-label="Categoría"
        value={categoriaId}
        onChange={(e) => {
          setCategoriaId(e.target.value);
          reiniciar();
        }}
      >
        <option value="">Todas las categorías</option>
        <option value="sin">Sin categoría</option>
        {opciones.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
            {filtro === 'todo' && c.ambito === 'efectivo' ? ' (efectivo)' : ''}
          </option>
        ))}
      </select>

      {(error || errorAccion) && (
        <p className="error" role="alert">
          {error ?? errorAccion}
        </p>
      )}
      {!error && !datos && <p className="suave">Cargando…</p>}
      {datos && datos.items.length === 0 && <p className="vacio suave">Sin movimientos con estos filtros.</p>}

      {datos && datos.items.length > 0 && (
        <>
          <ul className="movs">
            {datos.items.map((m, i) => {
              const dia = m.fecha_local.slice(0, 10);
              const esAbierto = abierto === m.clave;
              return (
                <li key={m.clave}>
                  {dia !== datos.items[i - 1]?.fecha_local.slice(0, 10) && <h2 className="grupo-dia">{etiquetaGrupo(dia)}</h2>}
                  <div className={`mov ${esAbierto ? 'abierto' : ''}`}>
                    <button
                      type="button"
                      className="mov-fila"
                      aria-expanded={esAbierto}
                      onClick={() => {
                        setAbierto(esAbierto ? null : m.clave);
                        setDividiendo(false);
                      }}
                    >
                      <span className="mov-info">
                        <strong className="mov-nombre">{m.establecimiento ?? '—'}</strong>
                        <span className="suave mov-detalle">
                          {m.categoria_nombre == null && m.partes.length === 0 && <span aria-hidden="true">⚠ </span>}
                          {detalle(m)} · {nombreMetodo(m)}
                        </span>
                      </span>
                      <span className="mov-cifra">
                        <span className="mov-monto">{dinero(m.monto, m.moneda)}</span>
                        <span className="mov-peso" aria-hidden="true" style={{ width: `${Math.max(6, (m.monto / mayor) * 64)}px` }} />
                      </span>
                    </button>

                    {esAbierto && (
                      <div className="mov-acciones">
                        <p className="suave mov-detalle">
                          {m.fecha_local.slice(11)}
                          {m.categoria_automatica ? ' · categoría automática' : ''}
                          {m.nota ? ` · ${m.nota}` : ''}
                        </p>
                        {(m.partes.length === 0 || restoDe(m) > 0) && (
                          <select
                            aria-label={`Categoría de ${m.establecimiento ?? 'movimiento'}`}
                            value={m.categoria_id ?? ''}
                            onChange={(e) =>
                              void ejecutar(() => api.asignarCategoria(m.clave, e.target.value ? Number(e.target.value) : null))
                            }
                          >
                            <option value="">
                              Sin categoría{m.sugerencia_nombre ? ` (sugerida: ${m.sugerencia_nombre})` : ''}
                            </option>
                            {categorias
                              .filter((c) => c.ambito === m.categoria)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.nombre}
                                </option>
                              ))}
                          </select>
                        )}
                        <div className="acciones-fila">
                          <button type="button" className="secundario" aria-expanded={dividiendo} onClick={() => setDividiendo(!dividiendo)}>
                            {dividiendo ? 'Cerrar división' : 'Dividir'}
                          </button>
                          {m.manual && (
                            <>
                              <button type="button" className="secundario" onClick={() => onEditar(m)}>
                                Editar
                              </button>
                              <button
                                type="button"
                                className="peligro"
                                onClick={() => {
                                  if (window.confirm(`¿Eliminar el gasto en efectivo "${m.establecimiento}"?`))
                                    void ejecutar(() => api.eliminarEfectivo(Number(m.clave.slice(2))));
                                }}
                              >
                                Eliminar
                              </button>
                            </>
                          )}
                        </div>
                        {dividiendo && (
                          <DividirCompra movimiento={m} categorias={categorias.filter((c) => c.ambito === m.categoria)} onCambio={onCambio} />
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {totalPaginas > 1 && (
            <footer className="paginacion">
              <button className="secundario" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>
                Anterior
              </button>
              <span className="suave">
                {pagina + 1} / {totalPaginas}
              </span>
              <button className="secundario" disabled={pagina + 1 >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>
                Siguiente
              </button>
            </footer>
          )}
        </>
      )}
    </div>
  );
}
