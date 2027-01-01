import { useState } from 'react';
import { api, type Resumen } from './api';
import { soloEntero } from './entrada';
import { etiquetaMes, etiquetaPeriodo } from './format';

// Resumen del ciclo de facturación: avance de días y cuánto falta para pagar.
export default function Ciclo({ resumen, mensual = false }: { resumen: Resumen; mensual?: boolean }) {
  const c = resumen.ciclo;
  const pct = c.dias_ciclo > 0 ? Math.min(100, (c.dias_transcurridos / c.dias_ciclo) * 100) : 0;
  return (
    <section className="tarjeta ciclo">
      <div className="fila-cabecera">
        <div>
          <h2>{mensual ? `Mes de ${etiquetaMes(resumen.periodo)}` : `Ciclo ${etiquetaPeriodo(resumen.periodo)}`}</h2>
          <p className="suave">
            {etiquetaPeriodo(c.inicio)} → {etiquetaPeriodo(c.cierre)}
          </p>
        </div>
        <span className={c.cerrado ? 'pildora' : 'pildora verde'}>{c.cerrado ? 'Cerrado' : 'En curso'}</span>
      </div>
      <div
        className="barra-avance ciclo-barra"
        role="progressbar"
        aria-label={mensual ? 'Días del mes' : 'Días del ciclo'}
        aria-valuemin={0}
        aria-valuemax={c.dias_ciclo}
        aria-valuenow={c.dias_transcurridos}
      >
        <div className="barra-relleno" style={{ width: `${pct}%` }} />
      </div>
      <div className="presupuesto-pie">
        <span className="suave">
          Día {c.dias_transcurridos} de {c.dias_ciclo}
        </span>
        {c.pago && (
          <span className="suave">
            Pago {etiquetaPeriodo(c.pago)}
            {!c.cerrado && c.dias_para_pago != null && ` · en ${c.dias_para_pago} días`}
          </span>
        )}
      </div>
    </section>
  );
}

// Edición del corte del ciclo: solo este mes o un día fijo para todo el año.
export function CicloEditor({
  resumen,
  metodoId,
  onCambio,
}: {
  resumen: Resumen;
  metodoId: number;
  onCambio: () => void;
}) {
  const c = resumen.ciclo;
  const [cierre, setCierre] = useState(c.cierre);
  const [pago, setPago] = useState(c.pago ?? '');
  const [dia, setDia] = useState(String(Number(c.cierre.slice(8, 10))));
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function ejecutar(fn: () => Promise<unknown>, ok: string) {
    setOcupado(true);
    setEstado(null);
    try {
      await fn();
      setEstado({ tipo: 'ok', texto: ok });
      onCambio();
    } catch (e) {
      setEstado({ tipo: 'error', texto: (e as Error).message });
    } finally {
      setOcupado(false);
    }
  }

  const anio = Number(resumen.periodo.slice(0, 4));

  return (
    <section className="tarjeta">
      <h2>Corte del ciclo {etiquetaPeriodo(resumen.periodo)}</h2>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void ejecutar(() => api.cambiarCorte(metodoId, resumen.periodo, cierre, pago || null), 'Corte de este mes actualizado');
        }}
      >
        <div className="fila-form">
          <label>
            Cierre
            <input type="date" value={cierre} onChange={(e) => setCierre(e.target.value)} required />
          </label>
          <label>
            Pago
            <input type="date" value={pago} onChange={(e) => setPago(e.target.value)} />
          </label>
        </div>
        <button type="submit" disabled={ocupado || !cierre}>
          Cambiar solo este mes
        </button>
      </form>
      <form
        className="form separado"
        onSubmit={(e) => {
          e.preventDefault();
          const d = Number(dia);
          if (!Number.isInteger(d) || d < 1 || d > 31) {
            setEstado({ tipo: 'error', texto: 'El día de corte debe estar entre 1 y 31' });
            return;
          }
          if (!window.confirm(`¿Cambiar el corte al día ${d} en los ciclos aún abiertos de ${anio}?`)) return;
          void ejecutar(() => api.cambiarCorteAnio(metodoId, anio, d), `Corte del año ${anio} actualizado`);
        }}
      >
        <label>
          Día de corte para todo {anio}
          <input inputMode="numeric" value={dia} onChange={(e) => setDia(soloEntero(e.target.value, 31))} />
        </label>
        <button type="submit" className="secundario" disabled={ocupado}>
          Aplicar a todo el año
        </button>
      </form>
      {estado && (
        <p className={estado.tipo === 'ok' ? 'suave' : 'error'} role={estado.tipo === 'error' ? 'alert' : 'status'}>
          {estado.texto}
        </p>
      )}
    </section>
  );
}
