import type { ReactNode } from 'react';
import type { EfectivoMes, GastoCategorias, Periodo, Presupuesto, Resumen } from './api';
import { PeriodoPlegable } from './SelectorPeriodo';
import { EfectivoResumen } from './Efectivo';
import Ritmo from './Ritmo';
import { dinero } from './format';

interface Props {
  periodos: Periodo[] | null;
  periodo: string;
  onPeriodo: (p: string) => void;
  resumen: Resumen | null; // de la tarjeta principal: marca las fechas del ciclo
  global: Presupuesto | null;
  efectivoMes: EfectivoMes | null;
  gasto: GastoCategorias | null;
  aviso: ReactNode;
  version: number;
  error: string | null;
  onAbrir: (vista: string) => void;
}

const centimos = (n: number) => Math.round(n * 100) / 100;

// Pantalla de inicio: una sola cifra principal (cuánto queda en tarjetas) y debajo de dónde sale.
export default function Dashboard(props: Props) {
  const { periodos, periodo, onPeriodo, resumen, global, efectivoMes, gasto, aviso, version, error, onAbrir } = props;
  const tarjetas = global?.tarjetas ?? [];
  const usd = tarjetas.reduce((s, t) => s + t.gastado_usd, 0);
  const ciclo = resumen?.periodo === periodo ? resumen.ciclo : null;
  const monto = global?.monto || null;
  const queda = global && monto ? centimos(monto - global.gastado) : null;
  const restantes = ciclo && !ciclo.cerrado ? ciclo.dias_ciclo - ciclo.dias_transcurridos + 1 : null;
  const porDia = queda != null && restantes ? Math.max(0, queda) / restantes : null;
  const base = Math.max(monto ?? 0, global?.gastado ?? 0) || 1;
  const top =
    gasto && gasto.periodo === periodo
      ? gasto.categorias.filter((c) => c.gastado > 0).sort((a, b) => b.gastado - a.gastado).slice(0, 3)
      : [];

  return (
    <div className="pagina">
      {periodos && periodos.length > 0 && periodo && (
        <PeriodoPlegable periodos={periodos} valor={periodo} onChange={onPeriodo} inicio={ciclo?.inicio} cierre={ciclo?.cierre} />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!error && !global && <p className="suave">Cargando…</p>}

      {global && (
        <>
          <section className="principal">
            <p className="suave">
              {queda == null ? 'Gastado con tarjetas' : queda < 0 ? '⚠ Te pasaste en tarjetas' : ciclo?.cerrado ? 'Quedó sin gastar' : 'Te queda en tarjetas'}
            </p>
            <p className={`cifra ${queda != null && queda < 0 ? 'error' : ''}`}>{dinero(Math.abs(queda ?? global.gastado), 'S')}</p>
            <p className="suave">
              {monto ? `de ${dinero(monto, 'S')}` : 'Define el presupuesto global en Ajustes'}
              {restantes != null && ` · ${restantes} ${restantes === 1 ? 'día' : 'días'}`}
              {porDia != null && porDia > 0 && ` · ${dinero(porDia, 'S')} por día`}
              {usd > 0 && ` · además ${dinero(usd, 'D')}`}
            </p>
          </section>

          {tarjetas.length > 0 && (
            <div className="reparto">
              <div className="barra-apilada" aria-hidden="true">
                {tarjetas.map((t) => (
                  <div key={t.id} style={{ width: `${(t.gastado / base) * 100}%`, background: t.color }} />
                ))}
              </div>
              <ul>
                {tarjetas.map((t) => (
                  <li key={t.id}>
                    <button type="button" className="fila-enlace" onClick={() => onAbrir(String(t.id))}>
                      <span>
                        <span className="punto" style={{ background: t.color }} />
                        {t.nombre}
                        {t.presupuesto != null && t.gastado > t.presupuesto && <span className="pildora rojo">⚠ Excedido</span>}
                      </span>
                      <span>
                        <strong>{dinero(t.gastado, 'S')}</strong>
                        {t.presupuesto != null && <span className="suave"> de {dinero(t.presupuesto, 'S')}</span>}
                        <span aria-hidden="true"> ›</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {aviso}
      {efectivoMes && <EfectivoResumen datos={efectivoMes} onAbrir={() => onAbrir('efectivo')} />}
      {ciclo && monto && (
        <Ritmo periodo={periodo} inicio={ciclo.inicio} cierre={ciclo.cierre} monto={monto} version={version} />
      )}

      {top.length > 0 && (
        <section className="tarjeta">
          <h2>Donde más se va</h2>
          <ul className="lista-cifras con-barra">
            {top.map((c) => {
              const excedido = !!c.limite && c.gastado > c.limite;
              return (
                <li key={c.id} className={excedido ? 'excedido' : ''}>
                  <span>
                    {c.nombre}
                    {excedido && <span className="pildora rojo">⚠ Excedido</span>}
                  </span>
                  <strong>{dinero(c.gastado, 'S')}</strong>
                  <div className="barra-avance" aria-hidden="true">
                    <div className="barra-relleno" style={{ width: `${Math.min(100, (c.gastado / (c.limite || top[0].gastado)) * 100)}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
