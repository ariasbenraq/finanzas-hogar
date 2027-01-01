import { useEffect, useState } from 'react';
import { api, type CategoriaGastada, type GastoCategorias, type Metodo, type Periodo } from './api';
import AvisoPresupuesto from './AvisoPresupuesto';
import { Avance } from './Categorias';
import { dinero } from './format';
import SelectorPeriodo from './SelectorPeriodo';

const CASI_NADA = 10; // porcentaje del límite

// Resumen del presupuesto del ciclo: cuánto queda y en qué se va. Solo lectura.
export default function Plan({ metodos, version }: { metodos: Metodo[]; version: number }) {
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState(''); // vacío = ciclo actual
  const [datos, setDatos] = useState<GastoCategorias | null>(null);
  const [error, setError] = useState<string | null>(null);
  const principal = metodos[0]?.id;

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

  return (
    <div className="pagina">
      {periodos && datos && <SelectorPeriodo periodos={periodos} valor={datos.periodo} onChange={setPeriodo} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!datos && !error && <p className="suave">Cargando…</p>}
      {datos && <Contenido datos={datos} />}
    </div>
  );
}

function Contenido({ datos }: { datos: GastoCategorias }) {
  const { categorias, sin_categoria: sin, presupuesto, ciclo, actual } = datos;
  const gastado = categorias.reduce((s, c) => s + c.gastado, sin.gastado);
  const efectivo = categorias.reduce((s, c) => s + c.efectivo, sin.efectivo);
  const efectivoUsd = categorias.reduce((s, c) => s + c.efectivo_usd, sin.efectivo_usd);
  const queda = presupuesto == null ? null : presupuesto - gastado;
  const porDia = queda != null && ciclo.dias_restantes > 0 ? Math.max(0, queda) / ciclo.dias_restantes : null;

  const conGasto = categorias.filter((c) => c.gastado > 0 || c.gastado_usd > 0).sort((a, b) => b.gastado - a.gastado);
  const sinGasto = categorias.filter((c) => c.gastado <= 0 && c.gastado_usd <= 0);
  const mas = conGasto.filter((c) => c.gastado > 0).slice(0, 3);
  const casiNada = categorias.filter((c) => c.limite != null && c.gastado_usd === 0 && c.gastado < (c.limite * CASI_NADA) / 100);

  return (
    <>
      <AvisoPresupuesto datos={datos} />

      <section className="tarjeta">
        {queda == null ? (
          <p className="suave">Define tu presupuesto mensual en Ajustes para ver cuánto te queda.</p>
        ) : (
          <>
            <h2>{queda >= 0 ? (actual ? 'Te queda' : 'Te sobró') : 'Te pasaste por'}</h2>
            <p className={`presupuesto-cifras ${queda < 0 ? 'error' : ''}`}>
              <strong>{dinero(Math.abs(queda), 'S')}</strong>
              <span className="suave"> en tarjetas</span>
            </p>
            <Avance gastado={gastado} limite={presupuesto} clave="S" />
            {actual && porDia != null && (
              <p className="por-dia">
                Puedes gastar <strong>{dinero(porDia, 'S')}</strong> por día
                <span className="suave">
                  {' '}
                  · {ciclo.dias_restantes} {ciclo.dias_restantes === 1 ? 'día' : 'días'} contando hoy
                </span>
              </p>
            )}
          </>
        )}
      </section>

      <Reparto datos={datos} />

      <div className="destacados">
        <section className="tarjeta">
          <h2>Donde más gastas</h2>
          {mas.length === 0 ? (
            <p className="suave">Aún no hay gastos.</p>
          ) : (
            <ol className="ranking">
              {mas.map((c) => (
                <li key={c.id}>
                  <span>{c.nombre}</span>
                  <strong>{dinero(c.gastado, 'S')}</strong>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="tarjeta">
          <h2>Casi sin gasto</h2>
          {casiNada.length === 0 ? (
            <p className="suave">Ninguna por debajo del {CASI_NADA}% de su límite.</p>
          ) : (
            <p>{casiNada.map((c) => c.nombre).join(', ')}</p>
          )}
        </section>
      </div>

      <section className="tarjeta">
        <h2>Gasto por categoría</h2>
        <ul className="lista-categorias">
          {conGasto.map((c) => (
            <Fila key={c.id} categoria={c} comparar={datos.hay_anterior} />
          ))}
          {(sin.gastado > 0 || sin.gastado_usd > 0) && (
            <li>
              <div className="categoria-cabecera">
                <a href="#/movimientos">Sin categoría: clasificar</a>
                <strong>
                  {dinero(sin.gastado, 'S')}
                  {sin.gastado_usd > 0 && ` · ${dinero(sin.gastado_usd, 'D')}`}
                </strong>
              </div>
            </li>
          )}
        </ul>
        {sinGasto.length > 0 && (
          <details>
            <summary className="suave">Sin gasto en este ciclo ({sinGasto.length})</summary>
            <p className="suave">{sinGasto.map((c) => c.nombre).join(', ')}</p>
          </details>
        )}
      </section>

      {(efectivo > 0 || efectivoUsd > 0) && (
        <section className="tarjeta">
          <h2>Efectivo y Plin</h2>
          <p className="presupuesto-cifras">
            <strong>{dinero(efectivo, 'S')}</strong>
            {efectivoUsd > 0 && <span> · {dinero(efectivoUsd, 'D')}</span>}
          </p>
          <p className="suave">No se descuenta de tu presupuesto de tarjetas.</p>
        </section>
      )}
    </>
  );
}

// Cuánto suman los límites por categoría y cuánto del presupuesto queda sin repartir.
function Reparto({ datos }: { datos: GastoCategorias }) {
  const { categorias, presupuesto } = datos;
  const asignado = categorias.reduce((s, c) => s + Math.round((c.limite ?? 0) * 100), 0) / 100;
  const libre = presupuesto == null ? null : Math.round((presupuesto - asignado) * 100) / 100;
  const sinLimite = categorias.filter((c) => c.limite == null).length;

  return (
    <section className="tarjeta">
      <h2>Límites por categoría</h2>
      <p className="presupuesto-cifras">
        <strong>{dinero(asignado, 'S')}</strong>
        <span className="suave">
          {' '}
          asignado{presupuesto != null && ` de ${dinero(presupuesto, 'S')}`}
        </span>
      </p>
      {libre != null && (
        <p className={libre < 0 ? 'error' : 'suave'}>
          {libre < 0 ? `Los límites superan el presupuesto en ${dinero(-libre, 'S')}` : `Por asignar: ${dinero(libre, 'S')}`}
        </p>
      )}
      {sinLimite > 0 && (
        <p className="suave">
          {sinLimite} {sinLimite === 1 ? 'categoría sin límite' : 'categorías sin límite'}
        </p>
      )}
    </section>
  );
}

function Fila({ categoria: c, comparar }: { categoria: CategoriaGastada; comparar: boolean }) {
  const cambio = c.gastado - c.anterior;
  return (
    <li>
      <div className="categoria-cabecera">
        <span>{c.nombre}</span>
        <strong>{dinero(c.gastado, 'S')}</strong>
      </div>
      {c.limite != null && <Avance gastado={c.gastado} limite={c.limite} clave="S" />}
      {(c.gastado_usd > 0 || c.limite_usd != null) && <Avance gastado={c.gastado_usd} limite={c.limite_usd} clave="D" />}
      {comparar && Math.abs(cambio) >= 1 && (
        <span className="suave cambio">
          {cambio > 0 ? '▲' : '▼'} {dinero(Math.abs(cambio), 'S')} {cambio > 0 ? 'más' : 'menos'} que el ciclo anterior
        </span>
      )}
    </li>
  );
}
