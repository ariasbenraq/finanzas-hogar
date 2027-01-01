import { useEffect, useRef, useState } from 'react';
import { soloMonto } from './entrada';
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
  activo: boolean;
  editando: Movimiento | null;
  categorias: CategoriaGasto[];
  onCancelar: () => void;
  onGuardado: () => void;
}

// Formulario de gastos en efectivo (página "Registrar"). Queda montado aunque no esté visible,
// así lo escrito no se pierde al cambiar de sección ni ante un error: solo se limpia tras guardar.
export default function EfectivoForm({ activo, editando, categorias, onCancelar, onGuardado }: Props) {
  const [f, setF] = useState<Borrador>(nuevo);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const monto = useRef<HTMLInputElement>(null);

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

  const set = <K extends keyof Borrador>(k: K, v: Borrador[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setError(null);
    setAviso(null);
  };

  function validar(): string | null {
    if (!f.fecha) return 'La fecha es obligatoria';
    const m = Number(f.monto.replace(',', '.'));
    if (!f.monto.trim() || !Number.isFinite(m) || m <= 0) return 'El monto debe ser un número mayor a 0';
    if (!f.establecimiento.trim()) return 'Indica en qué gastaste (establecimiento o concepto)';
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
      className="tarjeta form-registro"
      aria-label={editando ? 'Editar gasto en efectivo' : 'Nuevo gasto en efectivo'}
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
      noValidate
    >
      <h2>{editando ? 'Editar gasto en efectivo' : 'Nuevo gasto en efectivo'}</h2>

      <div className="monto-grande">
        <div className="segmentos" role="radiogroup" aria-label="Moneda">
          {(['S', 'D'] as const).map((m) => (
            <label key={m} className={f.moneda === m ? 'activo' : ''}>
              <input
                type="radio"
                name="moneda"
                value={m}
                checked={f.moneda === m}
                onChange={() => set('moneda', m)}
              />
              {m === 'S' ? 'S/' : 'US$'}
            </label>
          ))}
        </div>
        <input
          ref={monto}
          className="monto"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          aria-label="Monto"
          value={f.monto}
          onChange={(e) => set('monto', soloMonto(e.target.value))}
          required
        />
      </div>

      <label>
        ¿En qué gastaste? *
        <input
          type="text"
          maxLength={120}
          autoComplete="off"
          placeholder="Ej. Menú, taxi, bodega"
          value={f.establecimiento}
          onChange={(e) => set('establecimiento', e.target.value)}
          required
        />
      </label>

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
        Fecha y hora
        <input type="datetime-local" value={f.fecha} onChange={(e) => set('fecha', e.target.value)} required />
      </label>

      <label>
        Nota (opcional)
        <input type="text" maxLength={300} value={f.nota} onChange={(e) => set('nota', e.target.value)} />
      </label>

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
    </form>
  );
}
