import { useEffect, useState } from 'react';
import { api, type MovimientosPagina } from './api';
import { dinero, hoyLima } from './format';

const DIA = 86_400_000;
const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA);

// Gasto acumulado con tarjetas frente a gastar parejo todo el ciclo.
export default function Ritmo({
  periodo,
  inicio,
  cierre,
  monto,
  version,
}: {
  periodo: string;
  inicio: string;
  cierre: string;
  monto: number;
  version: number;
}) {
  const [datos, setDatos] = useState<MovimientosPagina | null>(null);
  useEffect(() => {
    let vigente = true;
    api
      .movimientos({ metodo: 'todo', periodo, limit: 1 })
      .then((d) => vigente && setDatos(d))
      .catch(() => vigente && setDatos(null));
    return () => {
      vigente = false;
    };
  }, [periodo, version]);
  if (!datos || datos.periodo !== periodo) return null;

  const total = dias(inicio, cierre) + 1;
  const hoy = hoyLima();
  const transcurridos = hoy > cierre ? total : Math.max(1, dias(inicio, hoy) + 1);

  // Las compras fuera de las fechas de la principal (otra tarjeta cierra otro día) van al extremo.
  const porDia = new Array<number>(transcurridos).fill(0);
  for (const g of datos.por_dia) {
    if (g.fuente !== 'tarjeta' || g.moneda !== 'S') continue;
    porDia[Math.min(transcurridos - 1, Math.max(0, dias(inicio, g.dia)))] += g.monto;
  }
  const acumulado = porDia.reduce<number[]>((s, v) => [...s, (s.at(-1) ?? 0) + v], []);
  const gastado = acumulado.at(-1) ?? 0;
  const plan = (monto * transcurridos) / total;
  const rapido = gastado > plan;

  const techo = Math.max(monto, gastado) || 1;
  const x = (dia: number) => 6 + (dia / total) * 302;
  const y = (v: number) => 92 - (v / techo) * 84;
  const linea = [`${x(0)},${y(0)}`, ...acumulado.map((v, i) => `${x(i + 1)},${y(v)}`)].join(' ');

  return (
    <section className="tarjeta ritmo">
      <div className="fila-cabecera">
        <h2>Tu ritmo</h2>
        <span className={rapido ? 'pildora rojo' : 'pildora verde'}>
          {rapido ? '⚠ Vas más rápido que el plan' : '✓ Vas dentro del plan'}
        </span>
      </div>
      <svg
        viewBox="0 0 314 98"
        role="img"
        aria-label={`Gastado ${dinero(gastado, 'S')} al día ${transcurridos} de ${total}; al ritmo del plan serían ${dinero(plan, 'S')}`}
      >
        <line x1="6" y1="92" x2="308" y2="92" className="eje" />
        <line x1={x(0)} y1={y(0)} x2={x(total)} y2={y(monto)} className="plan" />
        <polyline points={linea} className="real" />
        <circle cx={x(transcurridos)} cy={y(gastado)} r="4.5" />
      </svg>
      <p className="suave leyenda">
        <span>— Tú</span>
        <span>- - Plan</span>
      </p>
    </section>
  );
}
