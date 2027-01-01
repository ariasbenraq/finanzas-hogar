import type { Banco, Diario, Metodo, Periodo, Resumen } from './api';
import SelectorPeriodo from './SelectorPeriodo';
import Ciclo from './Ciclo';
import Presupuesto from './Presupuesto';
import BancoCard from './Banco';
import Tarjetas from './Tarjetas';
import Graficos from './Graficos';
import GraficosCategorias from './GraficosCategorias';

interface Props {
  metodo: Metodo | null; // null: efectivo
  periodos: Periodo[] | null;
  periodo: string;
  onPeriodo: (p: string) => void;
  resumen: Resumen | null;
  diario: Diario | null;
  banco: Banco | null;
  error: string | null;
  onVolver: () => void;
}

// Todo lo de una tarjeta (o del efectivo): presupuesto, fechas de pago, datos del banco y gráficos.
export default function DetalleMetodo(props: Props) {
  const { metodo, periodos, periodo, onPeriodo, resumen, diario, banco, error, onVolver } = props;
  return (
    <div className="pagina">
      <div className="detalle-cabecera">
        <button type="button" className="secundario" onClick={onVolver}>
          ‹ Resumen
        </button>
        <h2>{metodo?.nombre ?? 'Efectivo'}</h2>
      </div>
      {periodos && periodos.length > 0 && <SelectorPeriodo periodos={periodos} valor={periodo} onChange={onPeriodo} mensual={!metodo} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!error && (!resumen || !diario) && <p className="suave">Cargando…</p>}
      {metodo && resumen?.presupuesto && <Presupuesto titulo={`Presupuesto ${metodo.nombre}`} datos={resumen.presupuesto} />}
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
