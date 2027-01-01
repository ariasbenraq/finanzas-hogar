import { Fragment, useState } from 'react';
import { api, type Asignacion, type GastoTarjeta, type Metodo, type Presupuesto as PresupuestoDatos } from './api';
import { soloMonto } from './entrada';
import { dinero } from './format';

// Barra de presupuesto (soles). Marca el avance real y la proyección del ciclo.
export default function Presupuesto({ titulo, datos }: { titulo: string; datos: PresupuestoDatos }) {
  if (datos.monto == null || datos.monto <= 0) return null;
  const pct = Math.min(100, datos.porcentaje ?? 0);
  const pctProy = Math.min(100, (datos.proyeccion / datos.monto) * 100);
  return (
    <section className={`tarjeta presupuesto ${datos.excedido ? 'excedido' : ''}`}>
      <div className="fila-cabecera">
        <h2>{titulo}</h2>
        <span className={datos.excedido ? 'pildora rojo' : 'pildora verde'}>
          {datos.excedido ? 'Proyección excedida' : 'Dentro del presupuesto'}
        </span>
      </div>
      <p className="presupuesto-cifras">
        <strong>{dinero(datos.gastado, datos.moneda)}</strong>
        <span className="suave"> de {dinero(datos.monto, datos.moneda)}</span>
      </p>
      <div className="barra-avance">
        <div className="barra-relleno" style={{ width: `${pct}%` }} />
        <div className="barra-marca" style={{ left: `${pctProy}%` }} title="Proyección del ciclo" />
      </div>
      <div className="presupuesto-pie">
        <span className="suave">{Math.round(datos.porcentaje ?? 0)}% consumido</span>
        <span className={datos.excedido ? 'error' : 'suave'}>
          Proyección {dinero(datos.proyeccion, datos.moneda)} ({Math.round((datos.proyeccion / datos.monto) * 100)}%)
        </span>
      </div>
      {datos.tarjetas && <Detalle tarjetas={datos.tarjetas} efectivo={datos.efectivo} />}
    </section>
  );
}

// Cuánto lleva cada tarjeta frente a su presupuesto y, aparte, el efectivo del ciclo.
function Detalle({ tarjetas, efectivo }: { tarjetas: GastoTarjeta[]; efectivo: PresupuestoDatos['efectivo'] }) {
  const usd = (n: number) => (n > 0 ? ` · ${dinero(n, 'D')}` : '');
  return (
    <>
      <ul className="detalle-tarjetas">
        {tarjetas.map((t) => (
          <li key={t.id}>
            <span>
              <span className="punto" style={{ background: t.color }} />
              {t.nombre}
            </span>
            <span className={t.presupuesto != null && t.gastado > t.presupuesto ? 'error' : undefined}>
              <strong>{dinero(t.gastado, 'S')}</strong>
              <span className="suave">
                {t.presupuesto != null ? ` de ${dinero(t.presupuesto, 'S')}` : ' · sin presupuesto'}
                {usd(t.gastado_usd)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {efectivo && (
        <div className="detalle-efectivo">
          <span>
            Efectivo del ciclo <span className="suave">(aparte del presupuesto)</span>
          </span>
          <span>
            <strong>{dinero(efectivo.gastado, 'S')}</strong>
            <span className="suave">{usd(efectivo.gastado_usd)}</span>
          </span>
        </div>
      )}
    </>
  );
}

export function PresupuestoGlobalForm({
  actual,
  asignacion,
  metodos,
  onCambio,
}: {
  metodos: Metodo[];
  actual: number | null;
  asignacion: Asignacion | null;
  onCambio: () => void;
}) {
  const [valor, setValor] = useState(actual == null ? '' : String(actual));
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  async function guardar() {
    const n = Number(valor.replace(',', '.'));
    if (!valor.trim() || !Number.isFinite(n) || n < 0) return setEstado({ tipo: 'error', texto: 'Ingresa un monto válido' });
    try {
      await api.guardarPresupuestoGlobal(n);
      setEstado({ tipo: 'ok', texto: 'Presupuesto guardado' });
      onCambio();
    } catch (e) {
      setEstado({ tipo: 'error', texto: (e as Error).message });
    }
  }

  return (
    <section className="tarjeta">
      <h2>Presupuesto global de tarjetas</h2>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        <label>
          Monto mensual (S/)
          <input inputMode="decimal" value={valor} onChange={(e) => setValor(soloMonto(e.target.value))} />
        </label>
        {estado && (
          <p className={estado.tipo === 'ok' ? 'suave' : 'error'} role="status">
            {estado.texto}
          </p>
        )}
        <button type="submit">Guardar presupuesto</button>
      </form>
      {asignacion && actual != null && (
        <dl className="detalle impacto">
          {(
            [
              ['Asignado a tarjetas', asignacion.tarjetas],
              ['Asignado a categorías', asignacion.categorias],
            ] as const
          ).map(([nombre, monto]) => (
            <Fragment key={nombre}>
              <div>
                <dt>{nombre}</dt>
                <dd className={monto > actual ? 'error' : undefined}>
                  {dinero(monto, 'S')}
                  {monto > actual ? ' · excede el global' : ` · libre ${dinero(actual - monto, 'S')}`}
                </dd>
              </div>
              {nombre === 'Asignado a tarjetas' &&
                metodos
                  .filter((m) => m.activo)
                  .map((m) => (
                    <div key={m.id} className="subfila">
                      <dt>{m.nombre}</dt>
                      <dd>{m.presupuesto == null ? 'sin presupuesto' : dinero(m.presupuesto, 'S')}</dd>
                    </div>
                  ))}
            </Fragment>
          ))}
        </dl>
      )}
    </section>
  );
}
