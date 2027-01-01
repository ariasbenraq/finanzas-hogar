import { useEffect, useRef, useState } from 'react';
import { soloMonto } from './entrada';
import { api, type CategoriaGasto, type EfectivoMes, type Movimiento } from './api';
import { dinero } from './format';

interface Borrador {
  fecha: string;
  establecimiento: string;
  monto: string;
  moneda: 'S' | 'D';
  categoria_id: string | null; // null: aún no se eligió, se usa la habitual
  nota: string;
}

function ahoraLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

const nuevo = (): Borrador => ({
  fecha: ahoraLocal(),
  establecimiento: '',
  monto: '',
  moneda: 'S',
  categoria_id: null,
  nota: '',
});

const ULTIMA = 'categoria-efectivo';
const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

function leerUltima(): string | null {
  try {
    return localStorage.getItem(ULTIMA);
  } catch {
    return null;
  }
}

// Lo que queda en el monto al pulsar una tecla del teclado propio.
function pulsar(actual: string, tecla: string): string {
  const m = actual.replace(',', '.');
  if (tecla === '⌫') return m.slice(0, -1);
  if (tecla === '.') return m.includes('.') ? m : `${m || '0'}.`;
  if (/\.\d\d$/.test(m) || m.length >= 9) return m;
  return m === '0' ? tecla : m + tecla;
}

interface Props {
  activo: boolean;
  editando: Movimiento | null;
  categorias: CategoriaGasto[];
  efectivoMes: EfectivoMes | null;
  onCancelar: () => void;
  onGuardado: () => void;
}

// Registro de gastos en efectivo: monto, categoría y guardar. Queda montado aunque no esté visible,
// así lo escrito no se pierde al cambiar de sección ni ante un error: solo se limpia tras guardar.
export default function EfectivoForm({ activo, editando, categorias, efectivoMes, onCancelar, onGuardado }: Props) {
  const [f, setF] = useState<Borrador>(nuevo);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const monto = useRef<HTMLInputElement>(null);
  const fechaElegida = useRef(false);

  // Al editar un gasto existente se cargan sus datos; al volver a "nuevo" se recupera un formulario limpio.
  const claveEdicion = editando?.clave ?? null;
  const previa = useRef<string | null>(null);
  useEffect(() => {
    if (editando) {
      setF({
        fecha: editando.fecha_local,
        establecimiento: editando.establecimiento ?? '',
        monto: String(editando.monto),
        moneda: editando.moneda === 'D' ? 'D' : 'S',
        categoria_id: editando.categoria_id != null ? String(editando.categoria_id) : '',
        nota: editando.nota ?? '',
      });
      setError(null);
      setAviso(null);
    } else if (previa.current) {
      setF(nuevo()); // se canceló una edición
    }
    previa.current = claveEdicion;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveEdicion]);

  useEffect(() => {
    if (activo) monto.current?.focus({ preventScroll: true });
    else setAviso(null);
  }, [activo]);

  const propias = categorias.filter((c) => c.ambito === 'efectivo');
  const habitual = propias.find((c) => String(c.id) === leerUltima()) ?? propias[0];
  const elegida = f.categoria_id ?? (habitual ? String(habitual.id) : '');

  // Cuánto quedará del efectivo del mes con este gasto. Al editar se descuenta el monto anterior.
  const escrito = Number(f.monto.replace(',', '.')) || 0;
  const delMes = !!efectivoMes && f.moneda === 'S' && f.fecha.startsWith(efectivoMes.mes);
  const previo = editando && editando.moneda === 'S' && efectivoMes && editando.fecha_local.startsWith(efectivoMes.mes) ? editando.monto : 0;
  const maximo = delMes ? efectivoMes.maximo : null;
  const queda = maximo == null ? null : Math.round((maximo - efectivoMes!.gastado + previo - escrito) * 100) / 100;

  const set = <K extends keyof Borrador>(k: K, v: Borrador[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setError(null);
    setAviso(null);
  };

  function validar(): string | null {
    if (!f.fecha) return 'La fecha es obligatoria';
    const m = Number(f.monto.replace(',', '.'));
    if (!f.monto.trim() || !Number.isFinite(m) || m <= 0) return 'El monto debe ser un número mayor a 0';
    return null;
  }

  async function guardar() {
    const problema = validar();
    if (problema) {
      setError(problema);
      return;
    }
    setGuardando(true);
    setError(null);
    const datos = {
      fecha: editando || fechaElegida.current ? f.fecha : ahoraLocal(),
      establecimiento: f.establecimiento.trim(),
      monto: Number(f.monto.replace(',', '.')),
      moneda: f.moneda,
      nota: f.nota.trim() || null,
      categoria_id: elegida ? Number(elegida) : null,
    };
    try {
      if (editando) await api.actualizarEfectivo(Number(editando.clave.slice(2)), datos);
      else await api.crearEfectivo(datos);
      try {
        if (elegida) localStorage.setItem(ULTIMA, elegida);
      } catch {
        /* sin almacenamiento se preselecciona la primera */
      }
      fechaElegida.current = false;
      setF(nuevo());
      setAviso(editando ? null : 'Gasto guardado ✓');
      onGuardado();
      if (!editando) monto.current?.focus({ preventScroll: true });
    } catch (e) {
      setError((e as Error).message); // se conservan los campos para reintentar
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form
      className="form-registro"
      aria-label={editando ? 'Editar gasto en efectivo' : 'Nuevo gasto en efectivo'}
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
      noValidate
    >
      <p className="suave subtitulo">
        {editando ? 'Editando un gasto en efectivo' : 'Efectivo'}
        {efectivoMes?.maximo != null && ` · quedan ${dinero(efectivoMes.maximo - efectivoMes.gastado, 'S')}`}
      </p>

      <div className="monto-grande">
        <span aria-hidden="true">{f.moneda === 'S' ? 'S/' : 'US$'}</span>
        {/* inputMode none: en el celular se usa el teclado de abajo; en la computadora se puede escribir. */}
        <input
          ref={monto}
          type="text"
          inputMode="none"
          autoComplete="off"
          placeholder="0.00"
          aria-label="Monto"
          size={Math.max(4, f.monto.length)}
          value={f.monto}
          onChange={(e) => set('monto', soloMonto(e.target.value))}
          required
        />
      </div>

      {queda != null && (
        <div className={queda < 0 ? 'despues excedido' : 'despues'}>
          <div className="barra-avance" aria-hidden="true">
            <div className="barra-relleno" style={{ width: `${Math.max(0, Math.min(100, maximo! > 0 ? (queda / maximo!) * 100 : 0))}%` }} />
          </div>
          <p aria-live="polite">
            {queda < 0 ? `⚠ Te pasarías en ${dinero(-queda, 'S')} (se guarda igual)` : `En efectivo te quedarán ${dinero(queda, 'S')}`}
          </p>
        </div>
      )}

      <div className="opciones-categoria" role="group" aria-label="Categoría">
        {propias.map((c) => {
          const activa = elegida === String(c.id);
          return (
            <button
              key={c.id}
              type="button"
              className={activa ? '' : 'secundario'}
              aria-pressed={activa}
              onClick={() => set('categoria_id', activa ? '' : String(c.id))}
            >
              {activa && '✓ '}
              {c.nombre}
            </button>
          );
        })}
      </div>

      <input
        type="text"
        maxLength={120}
        autoComplete="off"
        aria-label="En qué gastaste (opcional)"
        placeholder="¿En qué gastaste? (opcional)"
        value={f.establecimiento}
        onChange={(e) => set('establecimiento', e.target.value)}
      />

      <div className="teclado">
        {TECLAS.map((t) => (
          <button key={t} type="button" className="secundario" aria-label={t === '⌫' ? 'Borrar' : t} onClick={() => set('monto', pulsar(f.monto, t))}>
            {t}
          </button>
        ))}
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p className="exito" role="status">
          {aviso}
        </p>
      )}

      <div className="acciones-form">
        {editando && (
          <button type="button" className="secundario" onClick={onCancelar}>
            Cancelar
          </button>
        )}
        <button type="submit" disabled={guardando}>
          {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Guardar gasto'}
        </button>
      </div>

      <details>
        <summary>Fecha, moneda y nota</summary>
        <div className="form">
          <label>
            Moneda
            <select value={f.moneda} onChange={(e) => set('moneda', e.target.value === 'D' ? 'D' : 'S')}>
              <option value="S">Soles (S/)</option>
              <option value="D">Dólares (US$)</option>
            </select>
          </label>
          <label>
            Fecha y hora
            <input type="datetime-local" value={f.fecha} onChange={(e) => {
              fechaElegida.current = true;
              set('fecha', e.target.value);
            }} required />
          </label>
          <label>
            Nota (opcional)
            <input type="text" maxLength={300} value={f.nota} onChange={(e) => set('nota', e.target.value)} />
          </label>
        </div>
      </details>
    </form>
  );
}
