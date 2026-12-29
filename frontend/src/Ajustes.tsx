import type { ReactNode } from 'react';
import type { Banco, CategoriaGasto, Metodo, Presupuesto, Resumen } from './api';
import { useAuth } from './auth';
import { CicloEditor } from './Ciclo';
import { BancoForm } from './Banco';
import { PresupuestoGlobalForm } from './Presupuesto';
import Categorias from './Categorias';
import MetodosPago from './MetodosPago';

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
  return (
    <div className="pagina">
      <MetodosPago metodos={metodos} onCambio={onCambio} />
      {global && <PresupuestoGlobalForm key={global.monto ?? 'sin'} actual={global.monto} onCambio={onCambio} />}
      <Categorias categorias={categorias} onCambio={onCambio} />

      <h2 className="nota-seccion">Corte y datos del banco</h2>
      {selector}
      {!metodo && <p className="suave">El efectivo usa el ciclo de la tarjeta principal.</p>}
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
