// Cálculo de ciclos de facturación. Fechas como texto AAAA-MM-DD, sin zonas horarias.
// El periodo AAAA-MM-25 es la etiqueta del mes en que abre el ciclo.

export interface ReglaCiclo {
  dia_corte: number;
  pago_modo: 'dia' | 'dias';
  pago_valor: number;
}

export interface CicloCalculado {
  periodo: string;
  inicio: string;
  cierre: string;
  pago: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const partes = (fecha: string) => fecha.split('-').map(Number) as [number, number, number];

// Día del mes, ajustado al último día si el mes es más corto. `mes` empieza en 0 y puede desbordar.
function enMes(anio: number, mes: number, dia: number): Date {
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(dia, ultimo)));
}

export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = partes(fecha);
  return iso(new Date(Date.UTC(a, m - 1, d + dias)));
}

export function sumarMeses(periodo: string, meses: number): string {
  const [a, m] = partes(periodo);
  return iso(new Date(Date.UTC(a, m - 1 + meses, 25)));
}

export function fechaPago(cierre: string, regla: ReglaCiclo): string {
  if (regla.pago_modo === 'dias') return sumarDias(cierre, regla.pago_valor);
  const [a, m] = partes(cierre);
  const mismoMes = iso(enMes(a, m - 1, regla.pago_valor));
  return mismoMes > cierre ? mismoMes : iso(enMes(a, m, regla.pago_valor));
}

export function cicloDe(periodo: string, regla: ReglaCiclo): CicloCalculado {
  const [a, m] = partes(periodo);
  const cierre = iso(enMes(a, m, regla.dia_corte));
  return {
    periodo,
    inicio: sumarDias(iso(enMes(a, m - 1, regla.dia_corte)), 1),
    cierre,
    pago: fechaPago(cierre, regla),
  };
}

// Periodo al que pertenece una fecha según el día de corte.
export function periodoDe(fecha: string, diaCorte: number): string {
  const [a, m] = partes(fecha);
  const corteDelMes = iso(enMes(a, m - 1, diaCorte));
  return iso(new Date(Date.UTC(a, fecha > corteDelMes ? m - 1 : m - 2, 25)));
}
