import { useEffect, useState } from 'react';
import { api, type CategoriaGastada, type GastoCategorias, type Metodo, type Periodo } from './api';
import { soloMonto } from './entrada';
import { dinero, moneda } from './format';
import { AVISO } from './AvisoPresupuesto';
import { PeriodoPlegable } from './SelectorPeriodo';
import Impacto, { excedente } from './Impacto';

// Porcentaje del límite que lleva gastado; las que no tienen límite van al final.
const uso = (c: CategoriaGastada) => (c.limite ? c.gastado / c.limite : -1);

// Página de categorías: gasto con tarjeta del ciclo frente al límite de cada una.
export default function Categorias({
  metodos,
  version,
  onCambio,
}: {
  metodos: Metodo[];
  version: number;
  onCambio: () => void;
}) {
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState(''); // vacío = ciclo actual
  const [datos, setDatos] = useState<GastoCategorias | null>(null);
  const [nueva, setNueva] = useState('');
  const [nuevoLimite, setNuevoLimite] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const principal = metodos[0]?.id; // la lista llega con la principal primero

  useEffect(() => {
    if (principal == null) return;
    api.periodos(String(principal)).then(setPeriodos).catch((e: Error) => setError(e.message));
  }, [principal, version]);

  useEffect(() => {
    let vigente = true;
    api
      .gastoCategorias(periodo)
      .then((d) => {
        if (!vigente) return;
        setDatos(d);
        setError(null);
      })
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [periodo, version]);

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

  const asignado = datos?.categorias.reduce((s, c) => s + (c.limite ?? 0), 0) ?? 0;
  const gastado = datos?.categorias.reduce((s, c) => s + c.gastado, 0) ?? 0;
  const ordenadas = [...(datos?.categorias ?? [])].sort((a, b) => uso(b) - uso(a) || b.gastado - a.gastado);
  const presupuesto = datos?.presupuesto ?? null;
  const libre = presupuesto == null ? null : Math.round((presupuesto - asignado) * 100) / 100;
  const limiteNueva = leerLimite(nuevoLimite);
  const bloqueada = limiteNueva === undefined || excedente(presupuesto, asignado, limiteNueva ?? 0, 0) > 0;

  const sin = datos?.sin_categoria;

  return (
    <div className="pagina">
      {periodos && datos && (
        <PeriodoPlegable
          periodos={periodos}
          valor={datos.periodo}
          onChange={setPeriodo}
          inicio={datos.ciclo.inicio}
          cierre={datos.ciclo.cierre}
        />
      )}
      {error && (
        <p className="error error-fijo" role="alert">
          {error}
        </p>
      )}
      {!datos && !error && <p className="suave">Cargando…</p>}

      {datos && (
        <>
          <section className="principal">
            <p className="suave">Gastado en categorías</p>
            <p className="cifra">{dinero(gastado, 'S')}</p>
            <p className={libre != null && libre < 0 ? 'error' : 'suave'}>
              de {dinero(asignado, 'S')} en límites
              {libre != null && libre < 0 && ` · ⚠ superan tu presupuesto en ${dinero(-libre, 'S')}`}
            </p>
          </section>

          <ul className="lista-limites">
            {ordenadas.map((c) => (
              <Fila
                key={`${c.id}:${c.limite}:${c.limite_usd}`}
                categoria={c}
                presupuesto={presupuesto}
                asignado={asignado}
                comparar={datos.hay_anterior}
                ejecutar={ejecutar}
              />
            ))}
            {sin && (sin.gastado > 0 || sin.gastado_usd > 0) && (
              <li>
                <a className="limite-fila" href="#/movimientos">
                  <span>
                    <strong>Sin categoría</strong> <span className="suave">clasificar ›</span>
                  </span>
                  <strong>
                    {dinero(sin.gastado, 'S')}
                    {sin.gastado_usd > 0 && ` · ${dinero(sin.gastado_usd, 'D')}`}
                  </strong>
                </a>
              </li>
            )}
          </ul>

          {libre != null && libre >= 0 && <p className="suave por-asignar">Puedes darle hasta {dinero(libre, 'S')}</p>}
          {!creando ? (
            <button type="button" className="secundario" onClick={() => setCreando(true)}>
              + Nueva categoría
            </button>
          ) : (
            <section className="tarjeta">
              <h2>Nueva categoría</h2>
              <form
                className="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!nueva.trim() || bloqueada) return;
                  void ejecutar(() => api.crearCategoria(nueva.trim(), limiteNueva ?? null)).then((ok) => {
                    if (!ok) return;
                    setNueva('');
                    setNuevoLimite('');
                    setCreando(false);
                  });
                }}
              >
                <label>
                  Nombre
                  <input maxLength={40} autoFocus value={nueva} onChange={(e) => setNueva(e.target.value)} />
                </label>
                <label>
                  Límite en soles (opcional)
                  <input inputMode="decimal" value={nuevoLimite} onChange={(e) => setNuevoLimite(soloMonto(e.target.value))} />
                </label>
                <Impacto global={presupuesto} otros={asignado} nuevo={limiteNueva ?? 0} previo={0} />
                {limiteNueva === undefined && <p className="error">El límite debe ser mayor a 0, o vacío.</p>}
                <div className="acciones-form">
                  <button type="button" className="secundario" onClick={() => setCreando(false)}>
                    Cancelar
                  </button>
                  <button type="submit" disabled={!nueva.trim() || bloqueada}>
                    Agregar
                  </button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  );
}

// Lee un límite escrito a mano: vacío = sin límite; undefined = no es un monto válido.
function leerLimite(texto: string): number | null | undefined {
  if (!texto.trim()) return null;
  const n = Number(texto.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function Fila({
  categoria: c,
  presupuesto,
  asignado,
  comparar,
  ejecutar,
}: {
  categoria: CategoriaGastada;
  presupuesto: number | null;
  asignado: number;
  comparar: boolean;
  ejecutar: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState(c.nombre);
  const [soles, setSoles] = useState(c.limite == null ? '' : String(c.limite));
  const [dolares, setDolares] = useState(c.limite_usd == null ? '' : String(c.limite_usd));
  const [invalido, setInvalido] = useState(false);
  const previo = c.limite ?? 0;
  const otros = Math.round((asignado - previo) * 100) / 100;
  const escrito = leerLimite(soles) ?? 0;

  async function guardar() {
    const limite = leerLimite(soles);
    const limiteUsd = leerLimite(dolares);
    if (limite === undefined || limiteUsd === undefined || !nombre.trim()) return setInvalido(true);
    setInvalido(false);
    const ok = await ejecutar(async () => {
      await api.guardarLimite(c.id, limite, limiteUsd);
      if (nombre.trim() !== c.nombre) await api.renombrarCategoria(c.id, nombre.trim());
    });
    if (ok) setEditando(false);
  }

  const pct = c.limite ? (c.gastado / c.limite) * 100 : null;
  const excedida = pct != null && pct > 100;
  const cambio = c.gastado - c.anterior;

  return (
    <li className={excedida ? 'excedida' : ''}>
      <button type="button" className="limite-fila" aria-expanded={editando} onClick={() => setEditando(!editando)}>
        <span>
          <strong>{c.nombre}</strong>
          {pct != null && (
            <span className={excedida ? 'pildora rojo' : 'pildora gris'}>
              {excedida ? '⚠ Excedido' : `${pct >= AVISO ? '⚠ ' : ''}${Math.round(pct)}%`}
            </span>
          )}
        </span>
        <span>
          <strong>{dinero(c.gastado, 'S')}</strong>
          <span className="suave"> / {c.limite == null ? 'sin límite' : dinero(c.limite, 'S')}</span>
        </span>
        {c.limite != null && (
          <span className="barra-avance" aria-hidden="true">
            <span className="barra-relleno" style={{ width: `${Math.min(100, pct!)}%` }} />
          </span>
        )}
        {(c.gastado_usd > 0 || c.limite_usd != null) && (
          <span className="suave">
            {dinero(c.gastado_usd, 'D')}
            {c.limite_usd != null && ` de ${dinero(c.limite_usd, 'D')}`}
          </span>
        )}
      </button>
      {editando && (
        <form
          className="form editar-limite"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          {comparar && Math.abs(cambio) >= 1 && (
            <p className="suave">
              {cambio > 0 ? '▲' : '▼'} {dinero(Math.abs(cambio), 'S')} {cambio > 0 ? 'más' : 'menos'} que el ciclo anterior
            </p>
          )}
          <label>
            Nombre
            <input maxLength={40} value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </label>
          <div className="fila-form">
            <label>
              Límite ({moneda('S').simbolo})
              <input inputMode="decimal" placeholder="Sin límite" value={soles} onChange={(e) => setSoles(soloMonto(e.target.value))} />
            </label>
            <label>
              Límite ({moneda('D').simbolo})
              <input inputMode="decimal" placeholder="Sin límite" value={dolares} onChange={(e) => setDolares(soloMonto(e.target.value))} />
            </label>
          </div>
          <Impacto global={presupuesto} otros={otros} nuevo={escrito} previo={previo} />
          {invalido && <p className="error">Revisa el nombre y los montos (mayores a 0, o vacío).</p>}
          <button type="submit" disabled={excedente(presupuesto, otros, escrito, previo) > 0}>
            Guardar
          </button>
          <button
            type="button"
            className="peligro"
            onClick={() => {
              if (window.confirm(`¿Eliminar "${c.nombre}"? Sus movimientos pasarán a "Sin categoría".`))
                void ejecutar(() => api.eliminarCategoria(c.id));
            }}
          >
            Eliminar categoría
          </button>
        </form>
      )}
    </li>
  );
}
