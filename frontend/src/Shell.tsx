import { useEffect, useRef, useState } from 'react';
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
import { useRuta, type Ruta } from './ruta';
import Dashboard from './Dashboard';
import DetalleMetodo from './DetalleMetodo';
import EfectivoForm from './EfectivoForm';
import Movimientos from './Movimientos';
import Ajustes from './Ajustes';
import Categorias from './Categorias';
import Plan from './Plan';
import AvisoPresupuesto from './AvisoPresupuesto';

const TABS: { ruta: Ruta; texto: string; titulo: string; icono: string }[] = [
  { ruta: 'resumen', texto: 'Resumen', titulo: 'Resumen', icono: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { ruta: 'movimientos', texto: 'Movimientos', titulo: 'Movimientos', icono: 'M5 7h14M5 12h14M5 17h9' },
  { ruta: 'registrar', texto: 'Registrar', titulo: 'Registrar gasto', icono: 'M12 5v14M5 12h14' },
  { ruta: 'plan', texto: 'Plan', titulo: 'Mi plan', icono: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6' },
  { ruta: 'categorias', texto: 'Categorías', titulo: 'Categorías', icono: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z' },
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
  const [detalle, setDetalle] = useState(false); // Resumen: viendo una tarjeta o el efectivo
  const [editando, setEditando] = useState<Movimiento | null>(null);
  const refrescar = () => setVersion((v) => v + 1);

  // En el celular se desplaza solo el contenido, no la página: al cambiar de vista se vuelve arriba.
  const contenido = useRef<HTMLElement>(null);
  useEffect(() => {
    contenido.current?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [ruta, detalle]);

  const activos = metodos?.filter((m) => m.activo) ?? [];
  // Sin elección (o si la tarjeta elegida se desactivó) se muestra la principal, la primera de la lista.
  const metodo = elegido === 'efectivo' ? null : (activos.find((m) => String(m.id) === elegido) ?? activos[0] ?? null);
  const vista = elegido === 'efectivo' ? 'efectivo' : metodo ? String(metodo.id) : '';

  // Al cambiar de tarjeta se descartan los datos de la anterior.
  const elegir = (v: string) => {
    const misma = (v || String(activos[0]?.id ?? '')) === vista;
    setElegido(v);
    if (misma) return;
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
    if (ruta !== 'resumen' && ruta !== 'registrar') return;
    api.efectivoMes().then(setEfectivoMes).catch((e: Error) => setError(e.message));
  }, [ruta, version]);

  // Gasto por categoría del ciclo visto, para el Resumen y su aviso. Si falla, no se muestran.
  const periodoGasto = vista === 'efectivo' ? '' : periodo;
  useEffect(() => {
    if (ruta !== 'resumen') return;
    let vigente = true;
    api
      .gastoCategorias(periodoGasto)
      .then((g) => vigente && setGasto(g))
      .catch(() => vigente && setGasto(null));
    return () => {
      vigente = false;
    };
  }, [ruta, periodoGasto, version]);

  // El inicio siempre muestra la tarjeta principal: es la que marca las fechas del ciclo.
  useEffect(() => {
    if (ruta === 'resumen' && !detalle && elegido !== '') elegir('');
  });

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

  const abrir = (v: string) => {
    elegir(v);
    setDetalle(true);
  };

  const titulo = TABS.find((t) => t.ruta === ruta)?.titulo ?? '';

  return (
    <div className="app">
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
                if (t.ruta === 'resumen') setDetalle(false);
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

      <main className="contenido" ref={contenido}>
        {ruta === 'resumen' &&
          (detalle ? (
            <DetalleMetodo
              metodo={metodo}
              periodos={periodos}
              periodo={periodo}
              onPeriodo={setPeriodo}
              resumen={resumen}
              diario={diario}
              banco={banco}
              error={error}
              onVolver={() => setDetalle(false)}
            />
          ) : (
            <Dashboard
              periodos={periodos}
              periodo={periodo}
              onPeriodo={setPeriodo}
              resumen={resumen}
              global={global}
              efectivoMes={efectivoMes}
              gasto={gasto}
              aviso={gasto && <AvisoPresupuesto datos={gasto} />}
              version={version}
              error={error}
              onAbrir={abrir}
            />
          ))}

        {/* Siempre montado para conservar lo escrito al cambiar de sección. */}
        <div className="pagina" hidden={ruta !== 'registrar'}>
          <EfectivoForm
            activo={ruta === 'registrar'}
            editando={editando}
            categorias={categorias}
            efectivoMes={efectivoMes}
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

        {ruta === 'movimientos' && activos.length > 0 && (
          <Movimientos
            metodos={activos}
            version={version}
            categorias={categorias}
            onCambio={refrescar}
            onEditar={(m) => {
              setEditando(m);
              ir('registrar');
            }}
          />
        )}

        {ruta === 'plan' && <Plan version={version} onCambio={refrescar} />}

        {ruta === 'categorias' && <Categorias metodos={activos} version={version} onCambio={refrescar} />}

        {ruta === 'ajustes' && (
          <Ajustes
            metodos={metodos ?? []}
            global={global}
            categorias={categorias}
            version={version}
            onCambio={refrescar}
          />
        )}
      </main>
    </div>
  );
}
