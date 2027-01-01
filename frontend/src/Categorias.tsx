import { useEffect, useState } from 'react';
import { api, type CategoriaGastada, type GastoCategorias, type Metodo, type Periodo } from './api';
import { soloMonto } from './entrada';
import { dinero, moneda } from './format';
import { AVISO } from './AvisoPresupuesto';
import SelectorPeriodo from './SelectorPeriodo';
import Impacto, { excedente } from './Impacto';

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
  const gastado = (datos?.categorias.reduce((s, c) => s + c.gastado, 0) ?? 0) + (datos?.sin_categoria.gastado ?? 0);
  const efectivo = (datos?.categorias.reduce((s, c) => s + c.efectivo, 0) ?? 0) + (datos?.sin_categoria.efectivo ?? 0);
  const presupuesto = datos?.presupuesto ?? null;
  const libre = presupuesto == null ? null : Math.round((presupuesto - asignado) * 100) / 100;
  const limiteNueva = leerLimite(nuevoLimite);
  const bloqueada = limiteNueva === undefined || excedente(presupuesto, asignado, limiteNueva ?? 0, 0) > 0;

  return (
    <div className="pagina">
      {periodos && datos && <SelectorPeriodo periodos={periodos} valor={datos.periodo} onChange={setPeriodo} />}
      {error && (
        <p className="error error-fijo" role="alert">
          {error}
        </p>
      )}
      {!datos && !error && <p className="suave">Cargando…</p>}

      {datos && (
        <>
          <section className="tarjeta">
            <h2>Resumen del ciclo</h2>
            <p className="presupuesto-cifras">
              <strong>{dinero(gastado, 'S')}</strong>
              <span className="suave"> gastado con tarjeta{presupuesto != null && ` de ${dinero(presupuesto, 'S')}`}</span>
            </p>
            {efectivo > 0 && <p className="suave">Aparte, en efectivo y Plin: {dinero(efectivo, 'S')}</p>}
            <p className="suave">Límites asignados: {dinero(asignado, 'S')}</p>
            {libre != null && (
              <p className={libre < 0 ? 'error' : 'suave'}>
                {libre < 0
                  ? `Los límites superan tu presupuesto en ${dinero(-libre, 'S')}`
                  : `Por asignar: ${dinero(libre, 'S')}`}
              </p>
            )}
          </section>

          <section className="tarjeta">
            <h2>Límites por categoría</h2>
            <ul className="lista-categorias">
              {datos.categorias.map((c) => (
                <Fila
                  key={`${c.id}:${c.limite}:${c.limite_usd}`}
                  categoria={c}
                  presupuesto={presupuesto}
                  asignado={asignado}
                  ejecutar={ejecutar}
                />
              ))}
              <li>
                <div className="categoria-cabecera">
                  <span className="suave">Sin categoría</span>
                  <span className="suave">
                    {dinero(datos.sin_categoria.gastado, 'S')}
                    {datos.sin_categoria.gastado_usd > 0 && ` · ${dinero(datos.sin_categoria.gastado_usd, 'D')}`}
                  </span>
                </div>
              </li>
            </ul>
            <form
              className="nueva-categoria"
              onSubmit={(e) => {
                e.preventDefault();
                if (!nueva.trim() || bloqueada) return;
                void ejecutar(() => api.crearCategoria(nueva.trim(), limiteNueva ?? null)).then((ok) => {
                  if (!ok) return;
                  setNueva('');
                  setNuevoLimite('');
                });
              }}
            >
              <input
                aria-label="Nombre de la nueva categoría"
                placeholder="Nueva categoría"
                maxLength={40}
                value={nueva}
                onChange={(e) => setNueva(e.target.value)}
              />
              <input
                aria-label="Límite de la nueva categoría en soles"
                className="limite"
                inputMode="decimal"
                placeholder="Límite S/"
                value={nuevoLimite}
                onChange={(e) => setNuevoLimite(soloMonto(e.target.value))}
              />
              <button type="submit" disabled={!nueva.trim() || bloqueada}>
                Agregar
              </button>
            </form>
            {(nueva.trim() || nuevoLimite) && (
              <Impacto global={presupuesto} otros={asignado} nuevo={limiteNueva ?? 0} previo={0} />
            )}
            {limiteNueva === undefined && <p className="error">El límite debe ser mayor a 0, o vacío.</p>}
          </section>
        </>
      )}
    </div>
  );
}

export function Avance({ gastado, limite, clave }: { gastado: number; limite: number | null; clave: 'S' | 'D' }) {
  if (limite == null) {
    return gastado > 0 ? <span className="suave">{dinero(gastado, clave)} · sin límite</span> : null;
  }
  const pct = (gastado / limite) * 100;
  const nivel = pct > 100 ? 'excedido' : pct >= AVISO ? 'aviso' : '';
  return (
    <div className={`avance ${nivel}`}>
      <div className="barra-avance">
        <div className="barra-relleno" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <div className="presupuesto-pie">
        <span className="suave">
          {dinero(gastado, clave)} de {dinero(limite, clave)}
        </span>
        <span className={nivel === 'excedido' ? 'error' : 'suave'}>
          {nivel === 'excedido' ? `Excedido por ${dinero(gastado - limite, clave)}` : `${Math.round(pct)}%`}
        </span>
      </div>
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
  ejecutar,
}: {
  categoria: CategoriaGastada;
  presupuesto: number | null;
  asignado: number;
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

  return (
    <li>
      <div className="categoria-cabecera">
        <span>{c.nombre}</span>
        <button className="secundario" aria-expanded={editando} onClick={() => setEditando(!editando)}>
          {editando ? 'Cerrar' : 'Editar'}
        </button>
      </div>
      <Avance gastado={c.gastado} limite={c.limite} clave="S" />
      <Avance gastado={c.gastado_usd} limite={c.limite_usd} clave="D" />
      {editando && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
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
