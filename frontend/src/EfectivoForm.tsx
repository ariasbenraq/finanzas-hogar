import { useEffect, useRef, useState } from 'react';
import { api, type CategoriaGasto, type Movimiento } from './api';

interface Borrador {
  fecha: string;
  establecimiento: string;
  monto: string;
  moneda: 'S' | 'D';
  categoria_id: string;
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
  categoria_id: '',
  nota: '',
});

interface Props {
  abierto: boolean;
  editando: Movimiento | null;
  categorias: CategoriaGasto[];
  onCerrar: () => void;
  onGuardado: () => void;
}

// Formulario de gastos en efectivo. El componente queda montado aunque esté cerrado, así lo escrito
// no se pierde al cerrar, al recargar la tabla ni ante un error: solo se limpia tras guardar con éxito.
export default function EfectivoForm({ abierto, editando, categorias, onCerrar, onGuardado }: Props) {
  const [f, setF] = useState<Borrador>(nuevo);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const primero = useRef<HTMLInputElement>(null);

  // Al editar un gasto existente se cargan sus datos; al volver a "nuevo" se recupera un formulario limpio.
  const claveEdicion = editando?.clave ?? null;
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
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveEdicion]);

  useEffect(() => {
    if (abierto) primero.current?.focus();
  }, [abierto]);

  const set = <K extends keyof Borrador>(k: K, v: Borrador[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setError(null);
  };

  function validar(): string | null {
    if (!f.fecha) return 'La fecha es obligatoria';
    if (!f.establecimiento.trim()) return 'Indica en qué gastaste (establecimiento o concepto)';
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
      fecha: f.fecha,
      establecimiento: f.establecimiento.trim(),
      monto: Number(f.monto.replace(',', '.')),
      moneda: f.moneda,
      nota: f.nota.trim() || null,
      categoria_id: f.categoria_id ? Number(f.categoria_id) : null,
    };
    try {
      if (editando) await api.actualizarEfectivo(Number(editando.clave.slice(2)), datos);
      else await api.crearEfectivo(datos);
      setF(nuevo());
      onGuardado();
    } catch (e) {
      setError((e as Error).message); // se conservan los campos para reintentar
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div
      className="modal-fondo"
      hidden={!abierto}
      onKeyDown={(e) => e.key === 'Escape' && onCerrar()}
    >
      <form
        className="modal tarjeta"
        role="dialog"
        aria-label={editando ? 'Editar gasto en efectivo' : 'Nuevo gasto en efectivo'}
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
        noValidate
      >
        <h2>{editando ? 'Editar gasto en efectivo' : 'Nuevo gasto en efectivo'}</h2>
        <label>
          Fecha y hora *
          <input type="datetime-local" value={f.fecha} onChange={(e) => set('fecha', e.target.value)} required />
        </label>
        <label>
          Establecimiento / concepto *
          <input
            ref={primero}
            type="text"
            maxLength={120}
            value={f.establecimiento}
            onChange={(e) => set('establecimiento', e.target.value)}
            required
          />
        </label>
        <div className="fila-form">
          <label>
            Monto *
            <input
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              value={f.monto}
              onChange={(e) => set('monto', e.target.value)}
              required
            />
          </label>
          <label>
            Moneda *
            <select value={f.moneda} onChange={(e) => set('moneda', e.target.value as 'S' | 'D')}>
              <option value="S">Soles (S/)</option>
              <option value="D">Dólares (US$)</option>
            </select>
          </label>
        </div>
        <label>
          Categoría
          <select value={f.categoria_id} onChange={(e) => set('categoria_id', e.target.value)}>
            <option value="">Sin categoría</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nota
          <input type="text" maxLength={300} value={f.nota} onChange={(e) => set('nota', e.target.value)} />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="banco-acciones">
          <button type="button" className="secundario" onClick={onCerrar}>
            Cerrar
          </button>
          <button type="submit" disabled={guardando}>
            {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Guardar gasto'}
          </button>
        </div>
      </form>
    </div>
  );
}
