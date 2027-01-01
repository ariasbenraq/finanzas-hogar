import { useEffect, useState } from 'react';
import {
  api,
  type CampoEtiqueta,
  type CicloPrevisto,
  type Formato,
  type Metodo,
  type MetodoDatos,
  type Notificacion,
  type PruebaFormato,
} from './api';
import Impacto, { excedente } from './Impacto';
import { soloDigitos, soloEntero, soloMonto } from './entrada';
import { dinero, etiquetaFechaHora, etiquetaPeriodo } from './format';

const ETIQUETAS: { campo: CampoEtiqueta; texto: string; ejemplo: string }[] = [
  { campo: 'establecimiento', texto: 'Comercio *', ejemplo: 'Establecimiento:' },
  { campo: 'monto', texto: 'Monto *', ejemplo: 'Monto:' },
  { campo: 'fecha', texto: 'Fecha *', ejemplo: 'Fecha de operación:' },
  { campo: 'hora', texto: 'Hora (si va aparte)', ejemplo: 'Hora:' },
  { campo: 'tarjeta', texto: 'Número de tarjeta', ejemplo: 'Tarjeta:' },
  { campo: 'operacion', texto: 'N.º de operación', ejemplo: 'Operación:' },
  { campo: 'moneda', texto: 'Moneda (si va aparte)', ejemplo: 'Moneda:' },
];

const FORMATO_NUEVO: Formato = {
  remitente: '',
  asunto: '',
  etiquetas: {},
  decimal: '.',
  monedas: { S: ['S/.', 'S/', 'PEN'], D: ['US$', 'USD', '$'] },
  moneda_defecto: 'S',
};

const lista = (s: string) => s.split(/\s+/).filter(Boolean);
const numero = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));
const texto = (n: number | null | undefined) => (n == null ? '' : String(n));
// Compara sin depender del orden de las claves: la base de datos las devuelve reordenadas.
const firmaDe = (formato: Formato) =>
  JSON.stringify(formato, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v,
  );

export default function MetodoForm({
  metodo,
  correos,
  global,
  otros,
  onCerrar,
  onGuardado,
}: {
  metodo: Metodo | null;
  correos: Notificacion[];
  global: number | null; // presupuesto global
  otros: number; // presupuestos de las demás tarjetas activas
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  // La tarjeta que carga n8n no tiene formato propio.
  const conFormato = metodo?.lectura !== 'externa';
  const [f, setF] = useState({
    nombre: metodo?.nombre ?? '',
    banco: metodo?.banco ?? '',
    tipo: metodo?.tipo ?? ('credito' as const),
    ultimos4: metodo?.ultimos4 ?? '',
    linea_credito: texto(metodo?.linea_credito),
    moneda_linea: metodo?.moneda_linea ?? ('S' as const),
    dia_corte: texto(metodo?.dia_corte),
    pago_modo: metodo?.pago_modo ?? ('dia' as const),
    pago_valor: texto(metodo?.pago_valor),
    presupuesto: texto(metodo?.presupuesto),
    color: metodo?.color ?? '#16a34a',
    activo: metodo?.activo ?? true,
  });
  const [formato, setFormato] = useState<Formato>(metodo?.formato ?? FORMATO_NUEVO);
  const [simbolos, setSimbolos] = useState({ S: formato.monedas.S.join(' '), D: formato.monedas.D.join(' ') });
  const [muestra, setMuestra] = useState('');
  const [prueba, setPrueba] = useState<PruebaFormato | null>(null);
  const [ciclos, setCiclos] = useState<CicloPrevisto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const formatoFinal: Formato = { ...formato, monedas: { S: lista(simbolos.S), D: lista(simbolos.D) } };
  const firma = firmaDe(formatoFinal);
  const formatoCambiado = !metodo?.formato || firma !== firmaDe(metodo.formato);

  useEffect(() => {
    const corte = Number(f.dia_corte);
    const pago = Number(f.pago_valor);
    if (!corte || !pago) return setCiclos([]);
    let vigente = true;
    api
      .vistaCiclos(corte, f.pago_modo, pago)
      .then((c) => vigente && setCiclos(c))
      .catch(() => vigente && setCiclos([]));
    return () => {
      vigente = false;
    };
  }, [f.dia_corte, f.pago_modo, f.pago_valor]);

  // Vista previa de la lectura, con las etiquetas propuestas para los campos aún vacíos.
  useEffect(() => {
    setPrueba(null);
    if (!muestra.trim()) return;
    let vigente = true;
    const espera = setTimeout(() => {
      api
        .probarFormato(muestra, formatoFinal)
        .then((p) => {
          if (!vigente) return;
          const nuevas = Object.entries(p.sugerencias).filter(([c]) => !(c in formato.etiquetas));
          if (nuevas.length > 0) {
            setFormato((x) => ({ ...x, etiquetas: { ...Object.fromEntries(nuevas), ...x.etiquetas } }));
          }
          setPrueba(p);
        })
        .catch((e: Error) => vigente && setError(e.message));
    }, 400);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [muestra, firma]);

  const lectura = prueba?.lectura;
  const lecturaValida = !!lectura && lectura.errores.length === 0;
  const faltaProbar = conFormato && formatoCambiado && !lecturaValida;
  // Una tarjeta desactivada no cuenta contra el global.
  const presupuestoNuevo = f.activo ? (numero(f.presupuesto) ?? 0) : 0;
  const presupuestoPrevio = metodo?.activo ? (metodo.presupuesto ?? 0) : 0;
  const excedido = excedente(global, otros, presupuestoNuevo, presupuestoPrevio) > 0;

  async function guardar() {
    setGuardando(true);
    setError(null);
    const datos: MetodoDatos = {
      ...f,
      ultimos4: f.ultimos4.trim() || null,
      linea_credito: numero(f.linea_credito),
      presupuesto: numero(f.presupuesto),
      dia_corte: Number(f.dia_corte),
      pago_valor: Number(f.pago_valor),
      formato: conFormato ? formatoFinal : null,
    };
    try {
      if (metodo) await api.actualizarMetodo(metodo.id, datos);
      else await api.crearMetodo(datos);
      onGuardado();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form
      className="tarjeta metodo-form"
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
    >
      <h2>{metodo ? `Editar ${metodo.nombre}` : 'Nueva tarjeta'}</h2>

      <fieldset>
        <legend>Datos</legend>
        <div className="rejilla">
          <label>
            Nombre *
            <input value={f.nombre} maxLength={40} required onChange={(e) => set('nombre', e.target.value)} />
          </label>
          <label>
            Banco *
            <input value={f.banco} maxLength={60} required onChange={(e) => set('banco', e.target.value)} />
          </label>
          <label>
            Tipo
            <select value={f.tipo} onChange={(e) => set('tipo', e.target.value as 'credito' | 'debito')}>
              <option value="credito">Crédito</option>
              <option value="debito">Débito</option>
            </select>
          </label>
          <label>
            Últimos 4 dígitos
            <input
              value={f.ultimos4}
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              onChange={(e) => set('ultimos4', soloDigitos(e.target.value, 4))}
            />
          </label>
          <label>
            Línea de crédito
            <input inputMode="decimal" value={f.linea_credito} onChange={(e) => set('linea_credito', soloMonto(e.target.value))} />
          </label>
          <label>
            Moneda de la línea
            <select value={f.moneda_linea} onChange={(e) => set('moneda_linea', e.target.value as 'S' | 'D')}>
              <option value="S">Soles</option>
              <option value="D">Dólares</option>
            </select>
          </label>
          <label>
            Presupuesto mensual (S/)
            <input inputMode="decimal" value={f.presupuesto} onChange={(e) => set('presupuesto', soloMonto(e.target.value))} />
          </label>
          <label>
            Color
            <input type="color" value={f.color} onChange={(e) => set('color', e.target.value)} />
          </label>
          {metodo && !metodo.es_principal && (
            <label>
              Estado
              <select value={f.activo ? '1' : '0'} onChange={(e) => set('activo', e.target.value === '1')}>
                <option value="1">Activa</option>
                <option value="0">Desactivada</option>
              </select>
            </label>
          )}
        </div>
        <Impacto global={global} otros={otros} nuevo={presupuestoNuevo} previo={presupuestoPrevio} />
      </fieldset>

      <fieldset>
        <legend>Corte y pago</legend>
        <div className="rejilla">
          <label>
            Día de corte *
            <input
              inputMode="numeric"
              required
              value={f.dia_corte}
              onChange={(e) => set('dia_corte', soloEntero(e.target.value, 31))}
            />
          </label>
          <label>
            El pago vence
            <select value={f.pago_modo} onChange={(e) => {
                const modo = e.target.value as 'dia' | 'dias';
                setF((x) => ({ ...x, pago_modo: modo, pago_valor: modo === 'dia' && Number(x.pago_valor) > 31 ? '' : x.pago_valor }));
              }}>
              <option value="dia">Un día fijo del mes</option>
              <option value="dias">Unos días después del corte</option>
            </select>
          </label>
          <label>
            {f.pago_modo === 'dia' ? 'Día de pago *' : 'Días después del corte *'}
            <input
              inputMode="numeric"
              required
              value={f.pago_valor}
              onChange={(e) => set('pago_valor', soloEntero(e.target.value, f.pago_modo === 'dia' ? 31 : 60))}
            />
          </label>
        </div>
        {ciclos.map((c) => (
          <span key={c.periodo} className="suave">
            Consumos del {etiquetaPeriodo(c.inicio)} al {etiquetaPeriodo(c.cierre)} → se pagan el{' '}
            {etiquetaPeriodo(c.pago)}
          </span>
        ))}
      </fieldset>

      {conFormato && (
        <fieldset>
          <legend>Lectura del correo de consumo</legend>
          <span className="suave">
            Pega un correo de ejemplo y revisa la etiqueta que precede a cada dato. No se guarda el ejemplo.
          </span>
          {correos.some((c) => c.texto) && (
            <label>
              Usar un correo ya recibido
              <select
                value=""
                onChange={(e) => {
                  const n = correos.find((c) => String(c.id) === e.target.value);
                  if (!n?.texto) return;
                  setMuestra(n.texto);
                  setFormato((x) => ({
                    ...x,
                    remitente: x.remitente || (n.remitente.match(/<([^>]+)>/)?.[1] ?? n.remitente),
                    asunto: x.asunto || n.asunto,
                  }));
                }}
              >
                <option value="">Elegir…</option>
                {correos.filter((n) => n.texto).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.asunto}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Correo de ejemplo
            <textarea rows={8} value={muestra} onChange={(e) => setMuestra(e.target.value)} />
          </label>
          <div className="rejilla">
            <label>
              Remitente *
              <input
                value={formato.remitente}
                required
                placeholder="avisos@banco.pe"
                onChange={(e) => setFormato((x) => ({ ...x, remitente: e.target.value }))}
              />
            </label>
            <label>
              El asunto contiene *
              <input
                value={formato.asunto}
                required
                placeholder="realizaste un consumo"
                onChange={(e) => setFormato((x) => ({ ...x, asunto: e.target.value }))}
              />
            </label>
          </div>
          <div className="rejilla">
            {ETIQUETAS.map(({ campo, texto: titulo, ejemplo }) => (
              <label key={campo}>
                {titulo}
                <input
                  value={formato.etiquetas[campo] ?? ''}
                  placeholder={ejemplo}
                  onChange={(e) =>
                    setFormato((x) => ({ ...x, etiquetas: { ...x.etiquetas, [campo]: e.target.value } }))
                  }
                />
              </label>
            ))}
          </div>
          <div className="rejilla">
            <label>
              Símbolos de soles
              <input value={simbolos.S} onChange={(e) => setSimbolos((s) => ({ ...s, S: e.target.value }))} />
            </label>
            <label>
              Símbolos de dólares
              <input value={simbolos.D} onChange={(e) => setSimbolos((s) => ({ ...s, D: e.target.value }))} />
            </label>
            <label>
              Si no hay símbolo
              <select
                value={formato.moneda_defecto}
                onChange={(e) => setFormato((x) => ({ ...x, moneda_defecto: e.target.value as 'S' | 'D' }))}
              >
                <option value="S">Soles</option>
                <option value="D">Dólares</option>
              </select>
            </label>
            <label>
              Separador decimal
              <select
                value={formato.decimal}
                onChange={(e) => setFormato((x) => ({ ...x, decimal: e.target.value as '.' | ',' }))}
              >
                <option value=".">Punto (1,250.50)</option>
                <option value=",">Coma (1.250,50)</option>
              </select>
            </label>
          </div>

          {prueba?.problema && <p className="error">{prueba.problema}</p>}
          {lectura && (
            <dl className="detalle" aria-live="polite">
              <div>
                <dt>Comercio</dt>
                <dd>{lectura.establecimiento ?? '—'}</dd>
              </div>
              <div>
                <dt>Monto</dt>
                <dd>{lectura.monto == null ? '—' : dinero(lectura.monto, lectura.moneda)}</dd>
              </div>
              <div>
                <dt>Fecha</dt>
                <dd>{lectura.fecha ? etiquetaFechaHora(lectura.fecha) : '—'}</dd>
              </div>
              <div>
                <dt>Tarjeta</dt>
                <dd>{lectura.ultimos4 ?? '—'}</dd>
              </div>
              <div>
                <dt>N.º de operación</dt>
                <dd>{lectura.operacion ?? '—'}</dd>
              </div>
            </dl>
          )}
          {lectura && lectura.errores.length > 0 && <p className="error">{lectura.errores.join('; ')}</p>}
        </fieldset>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {faltaProbar && <span className="suave">Para guardar, prueba el formato con un correo de ejemplo.</span>}
      <div className="acciones-form">
        <button type="button" className="secundario" onClick={onCerrar}>
          Cancelar
        </button>
        <button type="submit" disabled={guardando || faltaProbar || excedido}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
