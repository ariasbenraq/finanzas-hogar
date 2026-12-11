import type { Banco, CategoriaGasto, Resumen } from './api';
import { useAuth } from './auth';
import { CicloEditor } from './Ciclo';
import { BancoForm } from './Banco';
import Categorias from './Categorias';

interface Props {
  resumen: Resumen | null;
  banco: Banco | null;
  onBanco: (b: Banco) => void;
  categorias: CategoriaGasto[];
  onCambio: () => void;
}

export default function Ajustes({ resumen, banco, onBanco, categorias, onCambio }: Props) {
  const { email, logout } = useAuth();
  return (
    <div className="pagina">
      <Categorias categorias={categorias} onCambio={onCambio} />
      {resumen && <CicloEditor key={`${resumen.periodo}${resumen.ciclo.cierre}`} resumen={resumen} onCambio={onCambio} />}
      <BancoForm banco={banco} onGuardado={onBanco} />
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
