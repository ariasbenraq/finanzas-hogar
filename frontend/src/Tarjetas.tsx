import type { Resumen, ResumenLinea } from './api';
import { dinero, moneda } from './format';

function TarjetaMoneda({ linea, actual }: { linea: ResumenLinea; actual: boolean }) {
  const m = moneda(linea.moneda);
  return (
    <article className="moneda">
      <header>
        <span className="codigo">{m.simbolo}</span>
        <span className="suave">{m.nombre}</span>
      </header>
      <p className="total">{dinero(linea.total, linea.moneda)}</p>
      <dl className="detalle">
        <div>
          <dt>Consumos</dt>
          <dd>{linea.consumos}</dd>
        </div>
        <div>
          <dt>Promedio diario</dt>
          <dd>{dinero(linea.promedio_diario, linea.moneda)}</dd>
        </div>
        {actual && (
          <div>
            <dt>Proyección</dt>
            <dd>{dinero(linea.proyeccion, linea.moneda)}</dd>
          </div>
        )}
        <div>
          <dt>Días</dt>
          <dd>
            {linea.dias_transcurridos}/{linea.dias_periodo}
          </dd>
        </div>
      </dl>
    </article>
  );
}

// Totales del periodo, una ficha por moneda.
// La proyección solo se muestra en el periodo actual (en los cerrados coincide con el total).
export default function Tarjetas({ resumen, titulo, verde = false }: { resumen: Resumen; titulo: string; verde?: boolean }) {
  return (
    <div className="bloques">
      <section className={verde ? 'tarjeta verde' : 'tarjeta'}>
        <h2>{titulo}</h2>
        {resumen.lineas.length === 0 ? (
          <p className="suave">Sin consumos en este periodo.</p>
        ) : (
          <div className="monedas">
            {resumen.lineas.map((l) => (
              <TarjetaMoneda key={l.moneda} linea={l} actual={resumen.actual} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
