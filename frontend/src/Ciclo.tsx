import { useState } from 'react';
import { api, type Resumen } from './api';
import { etiquetaPeriodo } from './format';

// Cabecera del ciclo real de facturación: días del ciclo y cuántos faltan para pagar.
// Permite mover el corte de este mes o aplicar un día de corte a todo el año.
export default function Ciclo({
  resumen,
  metodoId,
  onCambio,
}: {
  resumen: Resumen;
  metodoId: number | null; // null: solo lectura (vista de efectivo)
  onCambio: () => void;
}) {
  const c = resumen.ciclo;
  const [abierto, setAbierto] = useState(false);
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
    <section className="tarjeta ciclo">
      <div className="fila-cabecera">
        <div>
          <h2>Ciclo {etiquetaPeriodo(resumen.periodo)}</h2>
          <p className="suave">
            Consumos del {etiquetaPeriodo(c.inicio)} al {etiquetaPeriodo(c.cierre)} · {c.dias_ciclo} días
          </p>
        </div>
        <span className={c.cerrado ? 'pildora' : 'pildora verde'}>
          {c.cerrado ? 'Cerrado' : 'En curso'}
        </span>
      </div>
      <dl className="detalle ciclo-datos">
        <div>
          <dt>Días transcurridos</dt>
          <dd>
            {c.dias_transcurridos}/{c.dias_ciclo}
          </dd>
        </div>
        <div>
          <dt>Cierre</dt>
          <dd>{etiquetaPeriodo(c.cierre)}</dd>
        </div>
        {c.pago && (
          <div>
            <dt>Pago</dt>
            <dd>
              {etiquetaPeriodo(c.pago)}
              {!c.cerrado && c.dias_para_pago != null && ` · faltan ${c.dias_para_pago} días`}
            </dd>
          </div>
        )}
      </dl>

      {metodoId != null && <button
        className="secundario"
        onClick={() => {
          setCierre(c.cierre);
          setPago(c.pago ?? '');
          setEstado(null);
          setAbierto((a) => !a);
        }}
      >
        {abierto ? 'Ocultar corte' : 'Editar corte'}
      </button>}

      {abierto && metodoId != null && (
        <>
          <form
            className="edicion-corte"
            onSubmit={(e) => {
              e.preventDefault();
              void ejecutar(() => api.cambiarCorte(metodoId, resumen.periodo, cierre, pago || null), 'Corte de este mes actualizado');
            }}
          >
            <label>
              Cierre de este ciclo
              <input type="date" value={cierre} onChange={(e) => setCierre(e.target.value)} required />
            </label>
            <label>
              Pago
              <input type="date" value={pago} onChange={(e) => setPago(e.target.value)} />
            </label>
            <button type="submit" disabled={ocupado || !cierre}>
              Cambiar solo este mes
            </button>
          </form>
          <form
            className="edicion-corte"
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
              <input type="number" min={1} max={31} value={dia} onChange={(e) => setDia(e.target.value)} />
            </label>
            <button type="submit" className="secundario" disabled={ocupado}>
              Aplicar a todo el año
            </button>
          </form>
          {estado && (
            <p className={estado.tipo === 'ok' ? 'suave' : 'error'} role={estado.tipo === 'error' ? 'alert' : undefined}>
              {estado.texto}
            </p>
          )}
        </>
      )}
    </section>
  );
}
