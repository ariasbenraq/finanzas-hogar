import { useEffect, useState, type ReactNode } from 'react';
import { api, type Asignacion, type Banco, type CategoriaGasto, Metodo, Presupuesto, Resumen } from './api';
import { useAuth } from './auth';
import { CicloEditor } from './Ciclo';
import { BancoForm } from './Banco';
import { PresupuestoGlobalForm } from './Presupuesto';
import MetodosPago from './MetodosPago';
import { EfectivoAjustes } from './Efectivo';

interface Props {
  metodos: Metodo[];
  selector: ReactNode;
  metodo: Metodo | null;
  resumen: Resumen | null;
  banco: Banco | null;
  onBanco: (b: Banco) => void;
  global: Presupuesto | null;
  categorias: CategoriaGasto[];
  onCambio: () => void;
}

export default function Ajustes(props: Props) {
  const { metodos, selector, metodo, resumen, banco, onBanco, global, categorias, onCambio } = props;
  const { email, logout } = useAuth();
  const [asignacion, setAsignacion] = useState<Asignacion | null>(null);
  // Se vuelve a pedir cuando cambian las tarjetas o el presupuesto global.
  useEffect(() => {
    api.asignacion().then(setAsignacion).catch(() => setAsignacion(null));
  }, [metodos, global]);
  return (
    <div className="pagina">
      <MetodosPago metodos={metodos} global={asignacion?.presupuesto ?? null} onCambio={onCambio} />
      {global && <PresupuestoGlobalForm
          key={global.monto ?? 'sin'}
          actual={global.monto}
          asignacion={asignacion}
          metodos={metodos}
          onCambio={onCambio}
        />}

      <EfectivoAjustes categorias={categorias} onCambio={onCambio} />

      <h2 className="nota-seccion">Corte y datos del banco</h2>
      {selector}
      {!metodo && <p className="suave">El efectivo va por mes calendario: no tiene corte ni datos del banco.</p>}
      {metodo && resumen && (
        <CicloEditor
          key={`${metodo.id}${resumen.periodo}${resumen.ciclo.cierre}`}
          resumen={resumen}
          metodoId={metodo.id}
          onCambio={onCambio}
        />
      )}
      {metodo && <BancoForm key={metodo.id} metodo={metodo} banco={banco} onGuardado={onBanco} />}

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
