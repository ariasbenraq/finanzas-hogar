import { useEffect, useState } from 'react';
import { api, type CategoriaGasto, type EfectivoMes } from './api';
import { soloMonto } from './entrada';
import { dinero, etiquetaMes } from './format';

// Bloque del Resumen: cuánto queda del efectivo del mes y en qué se fue. Al tocarlo abre su detalle.
export function EfectivoResumen({ datos, onAbrir }: { datos: EfectivoMes; onAbrir: () => void }) {
  const { maximo, gastado, gastado_usd } = datos;
  const queda = maximo == null ? null : Math.round((maximo - gastado) * 100) / 100;
  const excedido = queda != null && queda < 0;
  return (
    <section className={`tarjeta bloque-efectivo ${excedido ? 'excedido' : ''}`}>
      <button type="button" className="fila-enlace" onClick={onAbrir}>
        <strong>Efectivo · {etiquetaMes(datos.mes).slice(0, 3)}.</strong>
        <span>
          {queda == null ? 'gastado ' : excedido ? '⚠ excedido por ' : 'quedan '}
          <strong>{dinero(Math.abs(queda ?? gastado), 'S')}</strong>
          {maximo != null && ` de ${dinero(maximo, 'S')}`} <span aria-hidden="true">›</span>
        </span>
      </button>
      {maximo != null && (
        <div className="barra-avance" aria-hidden="true">
          <div className="barra-relleno" style={{ width: `${Math.min(100, maximo > 0 ? (gastado / maximo) * 100 : 100)}%` }} />
        </div>
      )}
      <ul className="lista-cifras">
        {datos.categorias.map((c) => (
          <li key={c.id ?? 'sin'}>
            <span>{c.nombre}</span>
            <strong>
              {dinero(c.gastado, 'S')}
              {c.gastado_usd > 0 && ` · ${dinero(c.gastado_usd, 'D')}`}
            </strong>
          </li>
        ))}
      </ul>
      {gastado_usd > 0 && <p className="suave">Los dólares no descuentan del máximo.</p>}
      {maximo == null && <p className="suave">Define un máximo mensual en Ajustes.</p>}
    </section>
  );
}

// Ajustes del efectivo: máximo mensual y sus categorías.
export function EfectivoAjustes({ categorias, onCambio }: { categorias: CategoriaGasto[]; onCambio: () => void }) {
  const [maximo, setMaximo] = useState<string | null>(null); // null: aún cargando
  const [nueva, setNueva] = useState('');
  const [estado, setEstado] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const propias = categorias.filter((c) => c.ambito === 'efectivo');

  useEffect(() => {
    api
      .efectivoMes()
      .then((d) => setMaximo(d.maximo == null ? '' : String(d.maximo)))
      .catch((e: Error) => setEstado({ tipo: 'error', texto: e.message }));
  }, []);

  async function ejecutar(fn: () => Promise<unknown>, ok: string) {
    setEstado(null);
    try {
      await fn();
      setEstado({ tipo: 'ok', texto: ok });
      onCambio();
      return true;
    } catch (e) {
      setEstado({ tipo: 'error', texto: (e as Error).message });
      return false;
    }
  }

  return (
    <section className="tarjeta verde">
      <h2>Efectivo</h2>
      <p className="suave">Va del 1 al último día del mes y no entra en el presupuesto global.</p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const monto = maximo?.trim() ? Number(maximo) : null;
          void ejecutar(() => api.guardarMaximoEfectivo(monto), monto == null ? 'Máximo quitado' : 'Máximo guardado');
        }}
      >
        <label>
          Máximo mensual (S/)
          <input
            inputMode="decimal"
            placeholder="Sin máximo"
            value={maximo ?? ''}
            disabled={maximo == null}
            onChange={(e) => setMaximo(soloMonto(e.target.value))}
          />
        </label>
        <button type="submit" disabled={maximo == null}>
          Guardar máximo
        </button>
      </form>

      <ul className="lista-categorias">
        {propias.map((c) => (
          <li key={c.id}>
            <div className="categoria-cabecera">
              <span>{c.nombre}</span>
              <span className="acciones-fila">
                <button
                  type="button"
                  className="secundario"
                  onClick={() => {
                    const nombre = window.prompt('Nuevo nombre', c.nombre)?.trim();
                    if (nombre && nombre !== c.nombre) void ejecutar(() => api.renombrarCategoria(c.id, nombre), 'Categoría renombrada');
                  }}
                >
                  Renombrar
                </button>
                <button
                  type="button"
                  className="peligro"
                  onClick={() => {
                    if (window.confirm(`¿Eliminar "${c.nombre}"? Sus gastos quedarán sin categoría.`))
                      void ejecutar(() => api.eliminarCategoria(c.id), 'Categoría eliminada');
                  }}
                >
                  Eliminar
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>
      <form
        className="nueva-categoria"
        onSubmit={(e) => {
          e.preventDefault();
          if (!nueva.trim()) return;
          void ejecutar(() => api.crearCategoria(nueva.trim(), null, 'efectivo'), 'Categoría agregada').then(
            (ok) => ok && setNueva(''),
          );
        }}
      >
        <input
          aria-label="Nueva categoría de efectivo"
          placeholder="Nueva categoría de efectivo"
          maxLength={40}
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
        />
        <button type="submit" disabled={!nueva.trim()}>
          Agregar
        </button>
      </form>
      {estado && (
        <p className={estado.tipo === 'ok' ? 'suave' : 'error'} role="status">
          {estado.texto}
        </p>
      )}
    </section>
  );
}
