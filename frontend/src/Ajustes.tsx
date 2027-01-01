import { useEffect, useState, type ReactNode } from 'react';
import { api, type Asignacion, type Banco, type CategoriaGasto, type Metodo, type Notificacion, type Periodo, type Presupuesto, type Resumen } from './api';
import { useAuth } from './auth';
import { guardarTema, leerTema, type Tema } from './tema';
import { CicloEditor } from './Ciclo';
import { BancoForm } from './Banco';
import { PresupuestoGlobalForm } from './Presupuesto';
import { EfectivoAjustes } from './Efectivo';
import MetodoForm from './MetodoForm';
import SelectorPeriodo from './SelectorPeriodo';
import { dinero, etiquetaFechaHora } from './format';

interface Props {
  metodos: Metodo[];
  global: Presupuesto | null;
  categorias: CategoriaGasto[];
  version: number;
  onCambio: () => void;
}

// Una opción de ajustes: qué es, cómo está ahora y, al tocarla, el formulario.
function Fila({ titulo, ayuda, valor, children }: { titulo: ReactNode; ayuda?: ReactNode; valor?: ReactNode; children: (cerrar: () => void) => ReactNode }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div className="ajuste">
      <button type="button" className="ajuste-fila" aria-expanded={abierta} onClick={() => setAbierta(!abierta)}>
        <span>
          <strong>{titulo}</strong>
          {ayuda && <span className="suave">{ayuda}</span>}
        </span>
        <span>
          {valor} <span aria-hidden="true">{abierta ? '▴' : '›'}</span>
        </span>
      </button>
      {abierta && <div className="ajuste-cuerpo">{children(() => setAbierta(false))}</div>}
    </div>
  );
}

function Grupo({ titulo, ayuda, children }: { titulo: string; ayuda: string; children: ReactNode }) {
  return (
    <section className="tarjeta grupo-ajustes">
      <h2>{titulo}</h2>
      <p className="suave">{ayuda}</p>
      {children}
    </section>
  );
}

const Punto = ({ m }: { m: Metodo }) => <span className="punto" style={{ background: m.color }} />;

export default function Ajustes({ metodos, global, categorias, version, onCambio }: Props) {
  const { email, logout } = useAuth();
  const [asignacion, setAsignacion] = useState<Asignacion | null>(null);
  const [maximo, setMaximo] = useState<number | null>(null);
  const [correos, setCorreos] = useState<Notificacion[]>([]);
  const [recarga, setRecarga] = useState(0);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  // Se vuelve a pedir cuando cambian las tarjetas, el presupuesto o el efectivo.
  useEffect(() => {
    api.asignacion().then(setAsignacion).catch(() => setAsignacion(null));
    api.efectivoMes().then((d) => setMaximo(d.maximo)).catch(() => setMaximo(null));
  }, [metodos, global, version]);

  useEffect(() => {
    api
      .notificaciones()
      .then(setCorreos)
      .catch((e: Error) => setAviso({ tipo: 'error', texto: e.message }));
  }, [recarga, metodos]);

  const activos = metodos.filter((m) => m.activo);
  const tope = asignacion?.presupuesto ?? null;
  // Suma de los presupuestos de las tarjetas activas, sin la que se indique.
  const sumaTarjetas = (excepto?: number) =>
    activos.filter((m) => m.id !== excepto).reduce((s, m) => s + Math.round((m.presupuesto ?? 0) * 100), 0) / 100;
  const base = Math.max(tope ?? 0, sumaTarjetas()) || 1;

  const formularioTarjeta = (m: Metodo | null, cerrar: () => void) => (
    <MetodoForm
      metodo={m}
      correos={correos}
      global={tope}
      otros={sumaTarjetas(m?.id)}
      onCerrar={cerrar}
      onGuardado={() => {
        cerrar();
        onCambio();
      }}
    />
  );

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
    <div className="pagina">
      <p className="suave subtitulo">Lo que cambias pocas veces</p>
      {aviso && (
        <p className={aviso.tipo === 'ok' ? 'suave' : 'error'} role="status">
          {aviso.texto}
        </p>
      )}

      <section className="principal">
        <p className="suave">Presupuesto mensual</p>
        <p className="cifra">{global?.monto == null ? 'Sin definir' : dinero(global.monto, 'S')}</p>
      </section>

      <Grupo titulo="Cuánto puedo gastar" ayuda="El tope de todas tus tarjetas juntas y la parte de cada una.">
        <div className="barra-apilada" aria-hidden="true">
          {activos.map((m) => (
            <div key={m.id} style={{ width: `${((m.presupuesto ?? 0) / base) * 100}%`, background: m.color }} />
          ))}
        </div>
        {tope != null && sumaTarjetas() > tope && (
          <p className="error" role="alert">
            Tus tarjetas suman {dinero(sumaTarjetas(), 'S')} y superan el global de {dinero(tope, 'S')}. Reduce alguna.
          </p>
        )}
        <Fila titulo="Presupuesto global" valor={global?.monto == null ? 'Definir' : dinero(global.monto, 'S')}>
          {() =>
            global ? (
              <PresupuestoGlobalForm key={global.monto ?? 'sin'} actual={global.monto} asignacion={asignacion} metodos={metodos} onCambio={onCambio} />
            ) : (
              <p className="suave">Cargando…</p>
            )
          }
        </Fila>
        {metodos.map((m) => (
          <Fila
            key={m.id}
            titulo={
              <>
                <Punto m={m} />
                {m.nombre}
              </>
            }
            ayuda={`${m.banco}${m.ultimos4 ? ` · •••• ${m.ultimos4}` : ''}${m.es_principal ? ' · principal' : ''}${m.activo ? '' : ' · desactivada'}`}
            valor={m.presupuesto == null ? 'Sin presupuesto' : dinero(m.presupuesto, 'S')}
          >
            {(cerrar) => (
              <>
                {formularioTarjeta(m, cerrar)}
                {!m.es_principal && (
                  <button type="button" className="peligro" onClick={() => void eliminar(m)}>
                    Eliminar tarjeta
                  </button>
                )}
              </>
            )}
          </Fila>
        ))}
        <Fila titulo="+ Agregar tarjeta">{(cerrar) => formularioTarjeta(null, cerrar)}</Fila>
      </Grupo>

      <Grupo titulo="Efectivo" ayuda="No entra en el presupuesto global.">
        <Fila titulo="Máximo y categorías" ayuda="Del 1 al último día del mes" valor={maximo == null ? 'Sin máximo' : dinero(maximo, 'S')}>
          {() => <EfectivoAjustes categorias={categorias} onCambio={onCambio} />}
        </Fila>
      </Grupo>

      <Grupo titulo="Fechas de mis tarjetas" ayuda="El corte decide en qué ciclo cae cada compra.">
        {activos.map((m) => (
          <Fila
            key={m.id}
            titulo={m.nombre}
            ayuda={m.pago_modo === 'dia' ? `Pago el día ${m.pago_valor}` : `Pago ${m.pago_valor} días después`}
            valor={`Corte ${m.dia_corte}`}
          >
            {() => <CorteTarjeta metodo={m} version={version} onCambio={onCambio} />}
          </Fila>
        ))}
        <p className="suave">Para cambiar el día de siempre, edita la tarjeta arriba.</p>
      </Grupo>

      <Grupo titulo="Datos del banco y correos" ayuda="Para comprobar que no falte ningún consumo.">
        {activos.map((m) => (
          <Fila key={m.id} titulo={`Saldos de ${m.nombre}`} ayuda="Cópialos de la app del banco">
            {() => <BancoTarjeta metodo={m} onCambio={onCambio} />}
          </Fila>
        ))}
        <Fila titulo="Correos sin registrar" ayuda="Avisos que no se pudieron leer" valor={correos.length}>
          {() =>
            correos.length === 0 ? (
              <p className="suave">No hay ninguno.</p>
            ) : (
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
                        <button type="button" className="secundario" onClick={() => void reprocesar(n)}>
                          Reprocesar
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Fila>
      </Grupo>

      <Apariencia />

      <section className="tarjeta">
        <h2>Cuenta</h2>
        <p className="suave correo">{email}</p>
        <button className="secundario" onClick={() => void logout()}>
          Cerrar sesión
        </button>
      </section>
    </div>
  );
}

const TEMAS: [Tema, string][] = [
  ['auto', 'Automático'],
  ['claro', 'Claro'],
  ['oscuro', 'Oscuro'],
];

function Apariencia() {
  const [tema, setTema] = useState(leerTema);
  return (
    <section className="tarjeta grupo-ajustes">
      <h2>Apariencia</h2>
      <p className="suave">Solo cambia en este dispositivo. Automático sigue al sistema.</p>
      <div className="segmentos tres" role="radiogroup" aria-label="Apariencia">
        {TEMAS.map(([valor, texto]) => (
          <label key={valor} className={tema === valor ? 'activo' : ''}>
            <input
              type="radio"
              name="tema"
              checked={tema === valor}
              onChange={() => {
                guardarTema(valor);
                setTema(valor);
              }}
            />
            {texto}
          </label>
        ))}
      </div>
    </section>
  );
}

// Corte de un ciclo concreto de una tarjeta.
function CorteTarjeta({ metodo, version, onCambio }: { metodo: Metodo; version: number; onCambio: () => void }) {
  const vista = String(metodo.id);
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState('');
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .periodos(vista)
      .then((ps) => {
        setPeriodos(ps);
        setPeriodo((p) => p || ((ps.find((x) => x.actual) ?? ps[0])?.periodo ?? ''));
      })
      .catch((e: Error) => setError(e.message));
  }, [vista, version]);

  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    api
      .resumen(vista, periodo)
      .then((r) => vigente && setResumen(r))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [vista, periodo, version]);

  return (
    <>
      {error && <p className="error">{error}</p>}
      {periodos && periodo && <SelectorPeriodo periodos={periodos} valor={periodo} onChange={setPeriodo} />}
      {resumen?.periodo === periodo && (
        <CicloEditor key={`${periodo}${resumen.ciclo.cierre}`} resumen={resumen} metodoId={metodo.id} onCambio={onCambio} />
      )}
    </>
  );
}

function BancoTarjeta({ metodo, onCambio }: { metodo: Metodo; onCambio: () => void }) {
  const [banco, setBanco] = useState<Banco | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.banco(String(metodo.id)).then(setBanco).catch((e: Error) => setError(e.message));
  }, [metodo.id]);
  if (error) return <p className="error">{error}</p>;
  if (!banco) return <p className="suave">Cargando…</p>;
  return (
    <BancoForm
      metodo={metodo}
      banco={banco}
      onGuardado={(b) => {
        setBanco(b);
        onCambio();
      }}
    />
  );
}
