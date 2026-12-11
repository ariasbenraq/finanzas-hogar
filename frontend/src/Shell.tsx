import { useEffect, useState } from 'react';
import { api, type Banco, type CategoriaGasto, type Diario, type Movimiento, type Periodo, type Resumen } from './api';
import { useRuta, type Ruta } from './ruta';
import Dashboard from './Dashboard';
import EfectivoForm from './EfectivoForm';
import Movimientos from './Movimientos';
import Ajustes from './Ajustes';

const TABS: { ruta: Ruta; texto: string; titulo: string; icono: string }[] = [
  { ruta: 'resumen', texto: 'Resumen', titulo: 'Resumen', icono: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z' },
  { ruta: 'registrar', texto: 'Registrar', titulo: 'Registrar gasto', icono: 'M12 5v14M5 12h14' },
  { ruta: 'movimientos', texto: 'Movimientos', titulo: 'Movimientos', icono: 'M4 6h16M4 12h16M4 18h10' },
  { ruta: 'ajustes', texto: 'Ajustes', titulo: 'Ajustes', icono: 'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 00-2-1.2L14.5 3h-4l-.4 2.6a7.6 7.6 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 002 1.2l.4 2.6h4l.4-2.6a7.6 7.6 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z' },
];

// Contenedor de la app: carga los datos compartidos y reparte las cuatro secciones.
export default function Shell() {
  const [ruta, ir] = useRuta();
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState('');
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [diario, setDiario] = useState<Diario | null>(null);
  const [banco, setBanco] = useState<Banco | null>(null);
  const [categorias, setCategorias] = useState<CategoriaGasto[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<Movimiento | null>(null);
  const refrescar = () => setVersion((v) => v + 1);

  // Lista de periodos; arranca en el actual (o en el más reciente si no hubiera).
  useEffect(() => {
    api
      .periodos()
      .then((ps) => {
        setPeriodos(ps);
        setPeriodo((actual) => actual || ((ps.find((p) => p.actual) ?? ps[0])?.periodo ?? ''));
      })
      .catch((e: Error) => setError(e.message));
  }, [version]);

  useEffect(() => {
    api.categorias().then(setCategorias).catch((e: Error) => setError(e.message));
  }, [version]);

  useEffect(() => {
    api.banco().then(setBanco).catch((e: Error) => setError(e.message));
  }, []);

  // Resumen y serie diaria del periodo seleccionado. Se descarta la respuesta si el periodo cambió.
  useEffect(() => {
    if (!periodo) return;
    let vigente = true;
    setError(null);
    Promise.all([api.resumen(periodo), api.diario(periodo)])
      .then(([r, d]) => {
        if (!vigente) return;
        setResumen(r);
        setDiario(d);
      })
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [periodo, version]);

  const titulo = TABS.find((t) => t.ruta === ruta)?.titulo ?? '';

  return (
    <>
      <header className="barra">
        <strong className="marca">Finanzas</strong>
        <h1 className="pagina-titulo">{titulo}</h1>
        <nav className="nav" aria-label="Secciones">
          {TABS.map((t) => (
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
      </header>

      <main className="contenido">
        {ruta === 'resumen' && (
          <Dashboard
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

        {ruta === 'movimientos' && (
          <Movimientos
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

        {ruta === 'ajustes' && (
          <Ajustes
            resumen={resumen}
            banco={banco}
            onBanco={setBanco}
            categorias={categorias}
            onCambio={refrescar}
          />
        )}
      </main>
    </>
  );
}
