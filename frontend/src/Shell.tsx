import { useEffect, useState } from 'react';
import {
  api,
  type Banco,
  type CategoriaGasto,
  type Diario,
  type EfectivoMes,
  type GastoCategorias,
  type Metodo,
  type Movimiento,
  type Periodo,
  type Presupuesto,
  type Resumen,
} from './api';
import SelectorMetodo from './SelectorMetodo';
import { useRuta, type Ruta } from './ruta';
import Dashboard from './Dashboard';
import EfectivoForm from './EfectivoForm';
import Movimientos from './Movimientos';
import Ajustes from './Ajustes';
import Categorias from './Categorias';
import Plan from './Plan';
import AvisoPresupuesto from './AvisoPresupuesto';

const TABS: { ruta: Ruta; texto: string; titulo: string; icono: string }[] = [
  { ruta: 'resumen', texto: 'Resumen', titulo: 'Resumen', icono: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z' },
  { ruta: 'movimientos', texto: 'Movimientos', titulo: 'Movimientos', icono: 'M4 6h16M4 12h16M4 18h10' },
  { ruta: 'registrar', texto: 'Registrar', titulo: 'Registrar gasto', icono: 'M12 5v14M5 12h14' },
  { ruta: 'plan', texto: 'Plan', titulo: 'Mi plan', icono: 'M12 3a9 9 0 109 9h-9V3zM16 3.5V8h4.5A9 9 0 0016 3.5z' },
  { ruta: 'categorias', texto: 'Categorías', titulo: 'Categorías', icono: 'M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z' },
  { ruta: 'ajustes', texto: 'Ajustes', titulo: 'Ajustes', icono: 'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 00-2-1.2L14.5 3h-4l-.4 2.6a7.6 7.6 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 002 1.2l.4 2.6h4l.4-2.6a7.6 7.6 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z' },
];

// Contenedor de la app: carga los datos compartidos y reparte las secciones.
export default function Shell() {
  const [ruta, ir] = useRuta();
  const [metodos, setMetodos] = useState<Metodo[] | null>(null);
  const [elegido, setElegido] = useState('');
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState('');
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [diario, setDiario] = useState<Diario | null>(null);
  const [banco, setBanco] = useState<Banco | null>(null);
  const [global, setGlobal] = useState<Presupuesto | null>(null);
  const [categorias, setCategorias] = useState<CategoriaGasto[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [efectivoMes, setEfectivoMes] = useState<EfectivoMes | null>(null);
  const [gasto, setGasto] = useState<GastoCategorias | null>(null);
  const [editando, setEditando] = useState<Movimiento | null>(null);
  const refrescar = () => setVersion((v) => v + 1);

  const activos = metodos?.filter((m) => m.activo) ?? [];
  // Sin elección (o si la tarjeta elegida se desactivó) se muestra la principal, la primera de la lista.
  const metodo = elegido === 'efectivo' ? null : (activos.find((m) => String(m.id) === elegido) ?? activos[0] ?? null);
  const vista = elegido === 'efectivo' ? 'efectivo' : metodo ? String(metodo.id) : '';

  // Al cambiar de tarjeta se descartan los datos de la anterior.
  const elegir = (v: string) => {
    if (v === vista) return;
    setElegido(v);
    setPeriodos(null);
    setPeriodo('');
    setResumen(null);
    setDiario(null);
    setBanco(null);
    setError(null);
  };

  useEffect(() => {
    api.metodos().then(setMetodos).catch((e: Error) => setError(e.message));
    api.categorias().then(setCategorias).catch((e: Error) => setError(e.message));
  }, [version]);

  useEffect(() => {
    if (ruta !== 'resumen') return;
    api.efectivoMes().then(setEfectivoMes).catch((e: Error) => setError(e.message));
  }, [ruta, version]);

  // Gasto del ciclo actual, para el aviso del Resumen. Si falla, simplemente no hay aviso.
  useEffect(() => {
    if (ruta !== 'resumen') return;
    api.gastoCategorias('').then(setGasto).catch(() => setGasto(null));
  }, [ruta, version]);

  // Lista de periodos; arranca en el actual (o en el más reciente si no hubiera).
  useEffect(() => {
    if (!vista) return;
    let vigente = true;
    api
      .periodos(vista)
      .then((ps) => {
        if (!vigente) return;
        setPeriodos(ps);
        setPeriodo((actual) => actual || ((ps.find((p) => p.actual) ?? ps[0])?.periodo ?? ''));
      })
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [vista, version]);

  // Estado de la línea del banco (no depende del periodo).
  useEffect(() => {
    if (!vista || vista === 'efectivo') return;
    let vigente = true;
    api
      .banco(vista)
      .then((b) => vigente && setBanco(b))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [vista, version]);

  // Datos del periodo seleccionado. Se descarta la respuesta si la vista o el periodo cambiaron.
  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    setError(null);
    Promise.all([api.resumen(vista, periodo), api.diario(vista, periodo), api.presupuestoGlobal(periodo)])
      .then(([r, d, g]) => {
        if (!vigente) return;
        setResumen(r);
        setDiario(d);
        setGlobal(g);
      })
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [vista, periodo, version]);

  const selector = <SelectorMetodo metodos={activos} valor={vista} onChange={elegir} />;

  const titulo = TABS.find((t) => t.ruta === ruta)?.titulo ?? '';

  return (
    <>
      <header className="barra">
        <strong className="marca">Finanzas</strong>
        <h1 className="pagina-titulo">{titulo}</h1>
        <nav className="nav" aria-label="Secciones">
          {TABS.filter((t) => t.ruta !== 'ajustes').map((t) => (
            <a
              key={t.ruta}
              href={`#/${t.ruta}`}
              className={`nav-item ${ruta === t.ruta ? 'activo' : ''} ${t.ruta === 'registrar' ? 'principal' : ''}`}
              aria-current={ruta === t.ruta ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (t.ruta === 'registrar') setEditando(null);
                ir(t.ruta);
              }}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={t.icono} />
              </svg>
              <span>{t.texto}</span>
            </a>
          ))}
        </nav>
        <a
          href="#/ajustes"
          className={`engranaje ${ruta === 'ajustes' ? 'activo' : ''}`}
          aria-label="Ajustes"
          aria-current={ruta === 'ajustes' ? 'page' : undefined}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={TABS.find((t) => t.ruta === 'ajustes')!.icono} />
          </svg>
        </a>
      </header>

      <main className="contenido">
        {ruta === 'resumen' && gasto && (
          <div className="pagina aviso-resumen">
            <AvisoPresupuesto datos={gasto} />
          </div>
        )}

        {ruta === 'resumen' && (
          <Dashboard
            selector={selector}
            metodo={metodo}
            global={global}
            efectivoMes={efectivoMes}
            periodos={periodos}
            periodo={periodo}
            onPeriodo={setPeriodo}
            resumen={resumen}
            diario={diario}
            banco={banco}
            error={error}
          />
        )}

        {/* Siempre montado para conservar lo escrito al cambiar de sección. */}
        <div className="pagina" hidden={ruta !== 'registrar'}>
          <EfectivoForm
            activo={ruta === 'registrar'}
            editando={editando}
            categorias={categorias}
            onCancelar={() => {
              setEditando(null);
              ir('movimientos');
            }}
            onGuardado={() => {
              refrescar();
              if (editando) {
                setEditando(null);
                ir('movimientos');
              }
            }}
          />
        </div>

        {ruta === 'movimientos' && vista && (
          <Movimientos
            key={vista}
            metodo={vista}
            selector={selector}
            periodos={periodos}
            periodo={periodo}
            onPeriodo={setPeriodo}
            version={version}
            categorias={categorias}
            onCambio={refrescar}
            onEditar={(m) => {
              setEditando(m);
              ir('registrar');
            }}
          />
        )}

        {ruta === 'plan' && <Plan metodos={activos} version={version} />}

        {ruta === 'categorias' && <Categorias metodos={activos} version={version} onCambio={refrescar} />}

        {ruta === 'ajustes' && (
          <Ajustes
            metodos={metodos ?? []}
            selector={selector}
            metodo={metodo}
            global={global}
            categorias={categorias}
            resumen={resumen}
            banco={banco}
            onBanco={setBanco}
            onCambio={refrescar}
          />
        )}
      </main>
    </>
  );
}
