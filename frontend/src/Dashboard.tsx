import { useEffect, useState } from 'react';
import {
  api,
  type Banco,
  type CategoriaGasto,
  type Diario,
  type Metodo,
  type Periodo,
  type Presupuesto as PresupuestoDatos,
  type Resumen,
} from './api';
import { useAuth } from './auth';
import SelectorPeriodo from './SelectorPeriodo';
import Ciclo from './Ciclo';
import Presupuesto from './Presupuesto';
import BancoCard from './Banco';
import Tarjetas from './Tarjetas';
import Graficos from './Graficos';
import GraficosCategorias from './GraficosCategorias';
import Movimientos from './Movimientos';
import Configuracion from './Configuracion';

export default function Dashboard() {
  const { email, logout } = useAuth();
  const [pestana, setPestana] = useState<'panel' | 'configuracion'>('panel');
  const [metodos, setMetodos] = useState<Metodo[] | null>(null);
  const [elegido, setElegido] = useState('');
  const [categorias, setCategorias] = useState<CategoriaGasto[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const refrescar = () => setVersion((v) => v + 1);

  useEffect(() => {
    api.metodos().then(setMetodos).catch((e: Error) => setError(e.message));
    api.categorias().then(setCategorias).catch((e: Error) => setError(e.message));
  }, [version]);

  const activos = metodos?.filter((m) => m.activo) ?? [];
  // Si la tarjeta elegida ya no está disponible, se vuelve a la principal (la primera de la lista).
  const metodo = activos.find((m) => String(m.id) === elegido) ?? activos[0];
  const vista = elegido === 'efectivo' ? 'efectivo' : metodo ? String(metodo.id) : '';

  return (
    <>
      <header className="barra">
        <strong>Finanzas</strong>
        <span className="suave correo">{email}</span>
        <button className="secundario" onClick={() => void logout()}>
          Salir
        </button>
      </header>

      <main className="contenido">
        <h1 className="titulo">{pestana === 'panel' ? 'Consumos' : 'Configuración'}</h1>

        <nav className="pestanas">
          {(['panel', 'configuracion'] as const).map((p) => (
            <button key={p} className={pestana === p ? '' : 'secundario'} onClick={() => setPestana(p)}>
              {p === 'panel' ? 'Panel' : 'Configuración'}
            </button>
          ))}
        </nav>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        {pestana === 'configuracion' && metodos && (
          <Configuracion metodos={metodos} categorias={categorias} onCambio={refrescar} />
        )}

        {pestana === 'panel' && vista && (
          <>
            <div className="pestanas" role="group" aria-label="Método de pago">
              {activos.map((m) => (
                <button
                  key={m.id}
                  className={vista === String(m.id) ? '' : 'secundario'}
                  onClick={() => setElegido(String(m.id))}
                >
                  <span className="punto" style={{ background: m.color }} />
                  {m.nombre}
                </button>
              ))}
              <button className={vista === 'efectivo' ? '' : 'secundario'} onClick={() => setElegido('efectivo')}>
                Efectivo
              </button>
            </div>
            <Panel
              key={vista}
              vista={vista}
              metodo={vista === 'efectivo' ? null : metodo!}
              categorias={categorias}
              version={version}
              onCambio={refrescar}
            />
          </>
        )}
      </main>
    </>
  );
}

// Panel de una tarjeta (o del efectivo). Se vuelve a montar al cambiar de vista.
function Panel({
  vista,
  metodo,
  categorias,
  version,
  onCambio,
}: {
  vista: string;
  metodo: Metodo | null;
  categorias: CategoriaGasto[];
  version: number;
  onCambio: () => void;
}) {
  const [periodos, setPeriodos] = useState<Periodo[] | null>(null);
  const [periodo, setPeriodo] = useState('');
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [diario, setDiario] = useState<Diario | null>(null);
  const [banco, setBanco] = useState<Banco | null>(null);
  const [global, setGlobal] = useState<PresupuestoDatos | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Lista de periodos; arranca en el actual (o en el más reciente si no hubiera).
  useEffect(() => {
    api
      .periodos(vista)
      .then((ps) => {
        setPeriodos(ps);
        setPeriodo((actual) => actual || ((ps.find((p) => p.actual) ?? ps[0])?.periodo ?? ''));
      })
      .catch((e: Error) => setError(e.message));
  }, [vista, version]);

  // Estado de la línea del banco (no depende del periodo).
  useEffect(() => {
    if (!metodo) return;
    api
      .banco(vista)
      .then(setBanco)
      .catch((e: Error) => setError(e.message));
  }, [vista, version]);

  // Datos del periodo seleccionado. Se descarta la respuesta si el periodo cambió.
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

  return (
    <>
      <div className="herramientas">
        {periodos && periodos.length > 0 && (
          <SelectorPeriodo periodos={periodos} valor={periodo} onChange={setPeriodo} />
        )}
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!error && (!resumen || !diario) && <p className="suave">Cargando…</p>}

      {global && (
        <Presupuesto
          titulo="Presupuesto global de tarjetas (S/)"
          datos={global}
          onGuardar={async (monto) => {
            await api.guardarPresupuestoGlobal(monto);
            onCambio();
          }}
        />
      )}
      {resumen && (
        <Ciclo
          key={`${resumen.periodo}${resumen.ciclo.cierre}`}
          resumen={resumen}
          metodoId={metodo?.id ?? null}
          onCambio={onCambio}
        />
      )}
      {metodo && resumen?.presupuesto && (
        <Presupuesto titulo={`Presupuesto ${metodo.nombre} (S/)`} datos={resumen.presupuesto} />
      )}
      {metodo && resumen && <BancoCard metodo={metodo} resumen={resumen} banco={banco} onGuardado={setBanco} />}
      {resumen && <Tarjetas resumen={resumen} titulo={metodo?.nombre ?? 'Efectivo'} verde={!metodo} />}
      {resumen?.gastos_categoria && resumen.gastos_categoria.length > 0 && (
        <GraficosCategorias datos={resumen.gastos_categoria} />
      )}
      {diario && <Graficos series={diario.series} />}
      {periodo && (
        <Movimientos metodo={vista} periodo={periodo} version={version} categorias={categorias} onCambio={onCambio} />
      )}
    </>
  );
}
