import { useEffect, useState } from 'react';
import { api, type Metodo, type Notificacion } from './api';
import { dinero, etiquetaFechaHora } from './format';
import MetodoForm from './MetodoForm';

export default function MetodosPago({
  metodos,
  global,
  onCambio,
}: {
  metodos: Metodo[];
  global: number | null;
  onCambio: () => void;
}) {
  // 'nuevo', la tarjeta en edición, o null con el formulario cerrado.
  const [editando, setEditando] = useState<Metodo | 'nuevo' | null>(null);
  const [correos, setCorreos] = useState<Notificacion[]>([]);
  const [recarga, setRecarga] = useState(0);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  useEffect(() => {
    api
      .notificaciones()
      .then(setCorreos)
      .catch((e: Error) => setAviso({ tipo: 'error', texto: e.message }));
  }, [recarga, metodos]);

  // Suma de los presupuestos de las tarjetas activas, sin la que se indique.
  const sumaTarjetas = (excepto?: number) =>
    metodos
      .filter((m) => m.activo && m.id !== excepto)
      .reduce((s, m) => s + Math.round((m.presupuesto ?? 0) * 100), 0) / 100;

  async function eliminar(m: Metodo) {
    if (!window.confirm(`¿Eliminar "${m.nombre}"?`)) return;
    setAviso(null);
    try {
      await api.eliminarMetodo(m.id);
      onCambio();
    } catch (e) {
      setAviso({ tipo: 'error', texto: (e as Error).message });
    }
  }

  async function reprocesar(n: Notificacion) {
    setAviso(null);
    try {
      const r = await api.reprocesar(n.id);
      setAviso({ tipo: r.estado === 'registrado' ? 'ok' : 'error', texto: r.detalle ?? `Correo ${r.estado}` });
      setRecarga((x) => x + 1);
      onCambio();
    } catch (e) {
      setAviso({ tipo: 'error', texto: (e as Error).message });
    }
  }

  return (
    <>
      <section className="tarjeta">
        <div className="fila-cabecera">
          <h2>Métodos de pago</h2>
          <button onClick={() => setEditando('nuevo')}>+ Agregar tarjeta</button>
        </div>
        <ul className="lista-metodos">
          {metodos.map((m) => (
            <li key={m.id}>
              <span>
                <span className="punto" style={{ background: m.color }} />
                <strong>{m.nombre}</strong>
              </span>
              <span className="suave">
                {m.banco}
                {m.ultimos4 && ` · •••• ${m.ultimos4}`} · corte {m.dia_corte}
                {m.pago_modo === 'dia' ? ` · pago ${m.pago_valor}` : ` · pago a ${m.pago_valor} días`}
                {m.presupuesto != null && ` · presupuesto ${dinero(m.presupuesto, 'S')}`}
                {m.linea_credito != null && ` · línea ${dinero(m.linea_credito, m.moneda_linea)}`}
              </span>
              {m.es_principal && <span className="pildora">Principal</span>}
              {!m.activo && <span className="pildora gris">Desactivada</span>}
              <span className="acciones-fila">
                <button className="secundario" onClick={() => setEditando(m)}>
                  Editar
                </button>
                {!m.es_principal && (
                  <button className="peligro" onClick={() => void eliminar(m)}>
                    Eliminar
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {global != null && sumaTarjetas() > global && (
          <p className="error" role="alert">
            Los presupuestos de tus tarjetas suman {dinero(sumaTarjetas(), 'S')} y superan el global de{' '}
            {dinero(global, 'S')}. Reduce alguno.
          </p>
        )}
        {aviso && (
          <p className={aviso.tipo === 'ok' ? 'suave' : 'error'} role="status">
            {aviso.texto}
          </p>
        )}
      </section>

      {editando && (
        <MetodoForm
          key={editando === 'nuevo' ? 'nuevo' : editando.id}
          metodo={editando === 'nuevo' ? null : editando}
          correos={correos}
          global={global}
          otros={sumaTarjetas(editando === 'nuevo' ? undefined : editando.id)}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            onCambio();
          }}
        />
      )}

      {correos.length > 0 && (
        <section className="tarjeta">
          <div className="fila-cabecera">
            <h2>Correos sin registrar</h2>
            <span className="suave">Corrige el formato y vuelve a procesar</span>
          </div>
          <ul className="lista-metodos">
            {correos.map((n) => (
              <li key={n.id}>
                <span className={n.estado === 'error' ? 'pildora rojo' : 'pildora gris'}>{n.estado}</span>
                <span>{n.asunto}</span>
                <span className="suave">
                  {etiquetaFechaHora(n.recibido)} · {n.detalle}
                </span>
                {n.texto && (
                  <span className="acciones-fila">
                    <button className="secundario" onClick={() => void reprocesar(n)}>
                      Reprocesar
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
