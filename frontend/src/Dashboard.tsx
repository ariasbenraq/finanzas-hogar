import type { ReactNode } from 'react';
import type { Banco, Diario, EfectivoMes, Metodo, Periodo, Presupuesto as PresupuestoDatos, Resumen } from './api';
import SelectorPeriodo from './SelectorPeriodo';
import { EfectivoResumen } from './Efectivo';
import Ciclo from './Ciclo';
import Presupuesto from './Presupuesto';
import BancoCard from './Banco';
import Tarjetas from './Tarjetas';
import Graficos from './Graficos';
import GraficosCategorias from './GraficosCategorias';

interface Props {
  selector: ReactNode;
  metodo: Metodo | null; // null: vista de efectivo
  periodos: Periodo[] | null;
  periodo: string;
  onPeriodo: (p: string) => void;
  resumen: Resumen | null;
  diario: Diario | null;
  banco: Banco | null;
  global: PresupuestoDatos | null;
  efectivoMes: EfectivoMes | null;
  error: string | null;
}

// Página de resumen: solo lectura. Lo que se edita vive en Registrar, Movimientos y Ajustes.
export default function Dashboard(props: Props) {
  const { selector, metodo, periodos, periodo, onPeriodo, resumen, diario, banco, global, efectivoMes, error } = props;
  const cargando = !error && (!resumen || !diario);
  return (
    <div className="pagina">
      {selector}
      {periodos && periodos.length > 0 && <SelectorPeriodo periodos={periodos} valor={periodo} onChange={onPeriodo} mensual={!metodo} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {cargando && <p className="suave">Cargando…</p>}
      {global && <Presupuesto titulo="Presupuesto global de tarjetas" datos={global} />}
      {efectivoMes && <EfectivoResumen datos={efectivoMes} />}
      {metodo && resumen?.presupuesto && (
        <Presupuesto titulo={`Presupuesto ${metodo.nombre}`} datos={resumen.presupuesto} />
      )}
      {resumen && <Tarjetas resumen={resumen} titulo={metodo?.nombre ?? 'Efectivo'} verde={!metodo} />}
      {resumen && <Ciclo resumen={resumen} mensual={!metodo} />}
      {metodo && resumen && <BancoCard metodo={metodo} resumen={resumen} banco={banco} />}
      {resumen?.gastos_categoria && resumen.gastos_categoria.length > 0 && (
        <GraficosCategorias datos={resumen.gastos_categoria} />
      )}
      {diario && <Graficos series={diario.series} />}
    </div>
  );
}
