import { useState } from 'react';
import type { GastoCategorias } from './api';
import { dinero } from './format';

export const AVISO = 80; // porcentaje desde el que se avisa

const CLAVE = 'aviso-presupuesto';
type Alerta = { id: string; nombre: string; nivel: 1 | 2; pct: number; gastado: number; limite: number };

export function alertas(d: GastoCategorias): Alerta[] {
  const total = d.categorias.reduce((s, c) => s + c.gastado, d.sin_categoria.gastado);
  const filas = [
    { id: 'total', nombre: 'Presupuesto total', gastado: total, limite: d.presupuesto },
    ...d.categorias.map((c) => ({ id: String(c.id), nombre: c.nombre, gastado: c.gastado, limite: c.limite })),
  ];
  return filas
    .flatMap((f) => {
      if (!f.limite) return [];
      const pct = (f.gastado / f.limite) * 100;
      if (pct < AVISO) return [];
      return [{ ...f, limite: f.limite, pct, nivel: pct > 100 ? (2 as const) : (1 as const) }];
    })
    .sort((a, b) => b.pct - a.pct);
}

function leerOcultas(periodo: string): Record<string, number> {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? '{}');
    return g.periodo === periodo ? g.niveles : {};
  } catch {
    return {};
  }
}

// Aviso de gasto alto. Al ocultarlo no vuelve hasta que algo empeore o cambie el ciclo.
export default function AvisoPresupuesto({ datos }: { datos: GastoCategorias }) {
  const [, repintar] = useState(0);
  if (!datos.actual) return null;
  const lista = alertas(datos);
  const ocultas = leerOcultas(datos.periodo);
  if (!lista.some((a) => a.nivel > (ocultas[a.id] ?? 0))) return null;

  function ocultar() {
    const niveles = Object.fromEntries(lista.map((a) => [a.id, a.nivel]));
    try {
      localStorage.setItem(CLAVE, JSON.stringify({ periodo: datos.periodo, niveles }));
    } catch {
      /* sin almacenamiento el aviso vuelve a aparecer */
    }
    repintar((n) => n + 1);
  }

  return (
    <section className="alerta" role="status">
      <div className="fila-cabecera">
        <h2>⚠ Estás gastando mucho</h2>
        <button type="button" className="secundario" onClick={ocultar}>
          Ocultar
        </button>
      </div>
      <ul>
        {lista.map((a) => (
          <li key={a.id}>
            <strong>{a.nombre}</strong>:{' '}
            {a.nivel === 2 ? `excedido por ${dinero(a.gastado - a.limite, 'S')}` : `vas en ${Math.round(a.pct)}%`}
          </li>
        ))}
      </ul>
    </section>
  );
}
