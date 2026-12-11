import type { Banco, Diario, Resumen } from './api';
import SelectorPeriodo from './SelectorPeriodo';
import type { Periodo } from './api';
import Ciclo from './Ciclo';
import Presupuesto from './Presupuesto';
import BancoCard from './Banco';
import Tarjetas from './Tarjetas';
import Graficos from './Graficos';
import GraficosCategorias from './GraficosCategorias';

interface Props {
  periodos: Periodo[] | null;
  periodo: string;
  onPeriodo: (p: string) => void;
  resumen: Resumen | null;
  diario: Diario | null;
  banco: Banco | null;
  error: string | null;
}

// Página de resumen: solo lectura. Lo que se edita vive en Registrar, Movimientos y Ajustes.
export default function Dashboard({ periodos, periodo, onPeriodo, resumen, diario, banco, error }: Props) {
  const cargando = !error && (!resumen || !diario);
  return (
    <div className="pagina">
      {periodos && periodos.length > 0 && <SelectorPeriodo periodos={periodos} valor={periodo} onChange={onPeriodo} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {cargando && <p className="suave">Cargando…</p>}
      {resumen && <Presupuesto datos={resumen.presupuesto} />}
      {resumen && <Tarjetas resumen={resumen} />}
      {resumen && <Ciclo resumen={resumen} />}
      {resumen && <BancoCard resumen={resumen} banco={banco} />}
      {resumen?.gastos_categoria && resumen.gastos_categoria.length > 0 && (
        <GraficosCategorias datos={resumen.gastos_categoria} />
      )}
      {diario && <Graficos series={diario.series} />}
    </div>
  );
}
