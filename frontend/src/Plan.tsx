import { useEffect, useState } from 'react';
import { api, type CategoriaGastada, type GastoCategorias } from './api';
import { soloMonto } from './entrada';
import NuevaCategoria from './NuevaCategoria';
import { dinero } from './format';

const centimos = (n: number) => Math.round(n * 100) / 100;
const PASOS = [10, 50, 100];

// Reparto del presupuesto de tarjetas: cuánto queda por asignar y el límite de cada categoría.
// Cada cambio se guarda al momento.
export default function Plan({ version, onCambio }: { version: number; onCambio: () => void }) {
  const [datos, setDatos] = useState<GastoCategorias | null>(null);
  const [elegida, setElegida] = useState<number | null>(null);
  const [exacto, setExacto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vigente = true;
    api
      .gastoCategorias('')
      .then((d) => vigente && setDatos(d))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);

  if (!datos) {
    return <div className="pagina">{error ? <p className="error" role="alert">{error}</p> : <p className="suave">Cargando…</p>}</div>;
  }

  const { categorias, presupuesto } = datos;
  const asignado = centimos(categorias.reduce((s, c) => s + (c.limite ?? 0), 0));
  const libre = presupuesto == null ? null : centimos(presupuesto - asignado);
  // Por gasto: el orden no cambia mientras se reparten los límites.
  const ordenadas = [...categorias].sort((a, b) => b.gastado - a.gastado);
  const actual = categorias.find((c) => c.id === elegida) ?? ordenadas[0];
  const base = Math.max(presupuesto ?? 0, asignado) || 1;

  async function fijar(c: CategoriaGastada, limite: number | null) {
    setError(null);
    setGuardando(true);
    try {
      await api.guardarLimite(c.id, limite, c.limite_usd);
      // Se refleja ya, para que el siguiente toque sume sobre el valor nuevo.
      setDatos((d) => d && { ...d, categorias: d.categorias.map((x) => (x.id === c.id ? { ...x, limite } : x)) });
      setExacto('');
      onCambio();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  function fijarExacto() {
    if (!actual) return;
    const n = Number(exacto.replace(',', '.'));
    if (!exacto.trim() || !Number.isFinite(n) || n <= 0) return setError('Escribe un monto mayor a 0');
    // La misma regla del servidor: bajar siempre se puede; subir, solo hasta lo que queda.
    const previo = actual.limite ?? 0;
    if (libre != null && n > previo && centimos(n - previo) > libre) {
      return setError(`Solo puedes poner hasta ${dinero(centimos(previo + Math.max(0, libre)), 'S')}`);
    }
    void fijar(actual, n);
  }

  return (
    <div className="pagina">
      <p className="suave subtitulo">Reparte tu presupuesto de tarjetas</p>

      <section className="principal">
        <p className="suave">
          {libre == null ? 'Asignado a categorías' : libre < 0 ? '⚠ Asignaste de más' : 'Queda por asignar'}
        </p>
        <p className={`cifra ${libre != null && libre < 0 ? 'error' : ''}`}>{dinero(Math.abs(libre ?? asignado), 'S')}</p>
        <p className="suave">
          {presupuesto == null ? 'Define el presupuesto global en Ajustes' : `de ${dinero(presupuesto, 'S')} de presupuesto`}
        </p>
      </section>

      <div className="barra-apilada asignacion" aria-hidden="true">
        {categorias.map((c) => (c.limite ? <div key={c.id} style={{ width: `${(c.limite / base) * 100}%` }} /> : null))}
      </div>

      <NuevaCategoria
        presupuesto={presupuesto}
        asignado={asignado}
        onCreada={(id) => {
          setElegida(id);
          setExacto('');
          setError(null);
          onCambio();
        }}
      />
      {categorias.length === 0 && <p className="vacio suave">Aún no tienes categorías.</p>}
      <ul className="lista-plan">
        {ordenadas.map((c) => {
          const activa = c.id === actual?.id;
          const excedida = c.limite != null && c.gastado > c.limite;
          return (
            <li key={c.id}>
              <button
                type="button"
                className={activa ? 'activa' : ''}
                aria-pressed={activa}
                onClick={() => {
                  setElegida(c.id);
                  setExacto('');
                  setError(null);
                }}
              >
                <span>
                  <strong>
                    {activa && '▸ '}
                    {c.nombre}
                  </strong>
                  {excedida && <span className="pildora rojo">⚠ Excedido</span>}
                </span>
                <span>
                  {dinero(c.gastado, 'S')} de <strong>{c.limite == null ? 'sin límite' : dinero(c.limite, 'S')}</strong>
                </span>
                <span className={`barra-avance ${excedida ? 'excedida' : ''}`} aria-hidden="true">
                  <span className="barra-relleno" style={{ width: `${c.limite ? Math.min(100, (c.gastado / c.limite) * 100) : 0}%` }} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {actual && (
        <section className="tarjeta panel-limite" aria-label={`Límite de ${actual.nombre}`}>
          <p className="fila-cabecera">
            <span>
              Límite de <strong>{actual.nombre}</strong>
            </span>
            <strong>{actual.limite == null ? 'sin límite' : dinero(actual.limite, 'S')}</strong>
          </p>
          <div className="pasos">
            {PASOS.map((n) => (
              <button
                key={n}
                type="button"
                className="secundario"
                disabled={guardando || (libre != null && libre < n)}
                onClick={() => void fijar(actual, centimos((actual.limite ?? 0) + n))}
              >
                +{n}
              </button>
            ))}
          </div>
          <form
            className="exacto"
            onSubmit={(e) => {
              e.preventDefault();
              fijarExacto();
            }}
          >
            <input
              inputMode="decimal"
              aria-label="Monto exacto"
              placeholder="Monto exacto S/"
              value={exacto}
              onChange={(e) => {
                setExacto(soloMonto(e.target.value));
                setError(null);
              }}
            />
            <button type="submit" disabled={guardando}>
              Fijar
            </button>
          </form>
          {actual.limite != null && (
            <button type="button" className="enlace" disabled={guardando} onClick={() => {
                if (window.confirm(`¿Quitar el límite de ${dinero(actual.limite!, 'S')} de "${actual.nombre}"?`))
                  void fijar(actual, null);
              }}
            >
              Quitar límite
            </button>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
