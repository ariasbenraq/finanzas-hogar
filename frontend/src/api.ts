export interface Periodo {
  periodo: string;
  consumos: number;
  actual: boolean;
  parcial: boolean;
}

// Una línea del resumen: totales de una categoría para una moneda concreta.
export interface ResumenLinea {
  moneda: string;
  consumos: number;
  total: number;
  promedio_diario: number;
  proyeccion: number;
  dias_periodo: number;
  dias_transcurridos: number;
}

// Ciclo real de facturación del periodo.
export interface Ciclo {
  inicio: string;
  cierre: string;
  pago: string | null;
  dias_ciclo: number;
  dias_transcurridos: number;
  dias_para_pago: number | null;
  cerrado: boolean;
}

// Presupuesto mensual de la tarjeta (en soles) frente a lo gastado y lo proyectado.
export interface GastoTarjeta {
  id: number;
  nombre: string;
  color: string;
  presupuesto: number | null;
  gastado: number; // soles
  gastado_usd: number;
}

export interface Presupuesto {
  tarjetas?: GastoTarjeta[]; // solo en el global
  moneda: string;
  monto: number | null;
  gastado: number;
  porcentaje: number | null;
  proyeccion: number;
  excedido: boolean;
}

// Cuánto del presupuesto global está repartido, en soles.
export interface Asignacion {
  presupuesto: number | null;
  tarjetas: number;
  categorias: number;
}

export interface GastoPorCategoria {
  categoria: string;
  consumos: number;
  total: number;
}

export interface Resumen {
  periodo: string;
  actual: boolean;
  ciclo: Ciclo;
  lineas: ResumenLinea[];
  presupuesto: Presupuesto | null; // null en la vista de efectivo
  gastos_categoria?: GastoPorCategoria[];
}

// Estado de la línea, cargado a mano.
export interface BancoMoneda {
  moneda: string;
  a_pagar: number | null;
  linea_total: number | null;
  consumido: number | null;
  disponible: number | null;
  actualizado_en: string | null;
}

export interface Banco {
  monedas: BancoMoneda[];
}

export type BancoDatos = Omit<BancoMoneda, 'actualizado_en' | 'linea_total'> & { metodo_id: number };

export type CampoEtiqueta = 'establecimiento' | 'monto' | 'fecha' | 'hora' | 'tarjeta' | 'operacion' | 'moneda';

// Cómo leer el correo de consumo de una tarjeta.
export interface Formato {
  remitente: string;
  asunto: string;
  etiquetas: Partial<Record<CampoEtiqueta, string>>;
  decimal: '.' | ',';
  monedas: { S: string[]; D: string[] };
  moneda_defecto: 'S' | 'D';
}

export interface MetodoDatos {
  nombre: string;
  banco: string;
  tipo: 'credito' | 'debito';
  ultimos4: string | null;
  linea_credito: number | null;
  moneda_linea: 'S' | 'D';
  dia_corte: number;
  pago_modo: 'dia' | 'dias';
  pago_valor: number;
  presupuesto: number | null;
  color: string;
  activo: boolean;
  formato: Formato | null;
}

export interface Metodo extends MetodoDatos {
  id: number;
  lectura: 'externa' | 'correo'; // externa: la carga n8n directamente
  es_principal: boolean;
}

export interface Lectura {
  establecimiento: string | null;
  monto: number | null;
  moneda: 'S' | 'D';
  fecha: string | null;
  ultimos4: string | null;
  operacion: string | null;
  errores: string[];
}

export interface PruebaFormato {
  sugerencias: Partial<Record<CampoEtiqueta, string>>;
  lectura: Lectura | null;
  problema: string | null;
}

export interface CicloPrevisto {
  periodo: string;
  inicio: string;
  cierre: string;
  pago: string;
}

export interface Notificacion {
  id: number;
  remitente: string;
  asunto: string;
  texto: string | null; // solo se conserva en los que fallaron
  estado: 'ignorado' | 'error';
  detalle: string | null;
  recibido: string;
}

// Serie diaria de una categoría y moneda (un punto por día del periodo).
export interface PuntoDiario {
  dia: string;
  total: number;
  consumos: number;
  acumulado: number;
}

export interface SerieDiaria {
  categoria: string;
  moneda: string;
  puntos: PuntoDiario[];
}

export interface Diario {
  periodo: string;
  actual: boolean;
  series: SerieDiaria[];
}

// Las categorías de tarjeta y las de efectivo son listas separadas.
export type AmbitoCategoria = 'tarjeta' | 'efectivo';

export interface CategoriaGasto {
  id: number;
  nombre: string;
  ambito: AmbitoCategoria;
}

// Efectivo del mes calendario en curso frente a su máximo.
export interface EfectivoMes {
  mes: string; // AAAA-MM
  maximo: number | null;
  gastado: number;
  gastado_usd: number;
  categorias: { id: number | null; nombre: string; gastado: number; gastado_usd: number }[];
}

export interface CategoriaGastada extends Omit<CategoriaGasto, 'ambito'>, Gasto {
  limite: number | null;
  limite_usd: number | null;
}

export interface Gasto {
  gastado: number; // con tarjeta, en soles
  gastado_usd: number;
  anterior: number; // tarjeta en soles, ciclo anterior hasta el mismo día
}

export interface GastoCategorias {
  periodo: string;
  actual: boolean;
  presupuesto: number | null;
  ciclo: { inicio: string; cierre: string; dias_restantes: number };
  hay_anterior: boolean;
  categorias: CategoriaGastada[];
  sin_categoria: Gasto;
}

// Parte de una compra separada hacia otra categoría.
export interface Parte {
  id: number;
  categoria: string;
  monto: number;
  nota: string | null;
}

export interface Movimiento {
  partes: Parte[];
  clave: string; // 'c:<id>' consumo, 'e:<id>' efectivo manual
  manual: boolean;
  fecha_local: string;
  establecimiento: string | null;
  monto: number;
  moneda: string;
  categoria: string; // fuente: tarjeta | efectivo
  metodo_id: number | null;
  categoria_id: number | null;
  categoria_nombre: string | null;
  categoria_automatica: boolean | null;
  sugerencia_id: number | null;
  sugerencia_nombre: string | null;
  nota: string | null;
}

export interface MovimientosPagina {
  periodo: string;
  total: number;
  limit: number;
  offset: number;
  items: Movimiento[];
  // Gasto de todo el filtro, por día.
  por_dia: { dia: string; fuente: string; moneda: string; monto: number }[];
}

export interface EfectivoDatos {
  fecha: string; // AAAA-MM-DDTHH:mm
  establecimiento: string;
  monto: number;
  moneda: 'S' | 'D';
  nota: string | null;
  categoria_id: number | null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Se llama cuando el servidor responde 401 en una ruta protegida (sesión vencida o cerrada).
let onUnauthorized: (() => void) | null = null;
export function setOnUnauthorized(fn: (() => void) | null) {
  onUnauthorized = fn;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });

  if (!res.ok) {
    let mensaje = res.statusText || `Error ${res.status}`;
    try {
      const body = await res.json();
      const m = body?.message;
      if (Array.isArray(m)) mensaje = m.join(', ');
      else if (typeof m === 'string') mensaje = m;
    } catch {
      /* la respuesta no traía JSON */
    }
    const esAuth = path === '/auth/login' || path === '/auth/me';
    if (res.status === 401 && !esAuth) onUnauthorized?.();
    throw new ApiError(res.status, mensaje);
  }
  return (await res.json()) as T;
}

export const api = {
  me: () => request<{ email: string }>('/auth/me'),
  login: (email: string, password: string) =>
    request<{ email: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST', body: '{}' }),
  periodos: (metodo: string) => request<Periodo[]>(`/periodos?metodo=${metodo}`),
  resumen: (metodo: string, periodo: string) =>
    request<Resumen>(`/resumen?metodo=${metodo}&periodo=${encodeURIComponent(periodo)}`),
  diario: (metodo: string, periodo: string) =>
    request<Diario>(`/diario?metodo=${metodo}&periodo=${encodeURIComponent(periodo)}`),
  movimientos: (opts: {
    metodo: string;
    periodo: string;
    categoriaId?: string | null;
    limit?: number;
    offset?: number;
  }) => {
    const q = new URLSearchParams({ metodo: opts.metodo, periodo: opts.periodo });
    if (opts.categoriaId) q.set('categoria_id', opts.categoriaId);
    if (opts.limit != null) q.set('limit', String(opts.limit));
    if (opts.offset != null) q.set('offset', String(opts.offset));
    return request<MovimientosPagina>(`/movimientos?${q}`);
  },
  presupuestoGlobal: (periodo: string) =>
    request<Presupuesto>(`/presupuesto-global?periodo=${encodeURIComponent(periodo)}`),
  asignacion: () => request<Asignacion>('/presupuesto-asignacion'),
  guardarPresupuestoGlobal: (monto: number) =>
    request<{ ok: boolean }>('/presupuesto-global', { method: 'PUT', body: JSON.stringify({ monto }) }),
  banco: (metodo: string) => request<Banco>(`/banco?metodo=${metodo}`),
  guardarBanco: (datos: BancoDatos) =>
    request<Banco>('/banco', { method: 'PUT', body: JSON.stringify(datos) }),
  metodos: () => request<Metodo[]>('/metodos'),
  crearMetodo: (d: MetodoDatos) => request<Metodo>('/metodos', { method: 'POST', body: JSON.stringify(d) }),
  actualizarMetodo: (id: number, d: MetodoDatos) =>
    request<Metodo>(`/metodos/${id}`, { method: 'PUT', body: JSON.stringify(d) }),
  eliminarMetodo: (id: number) => request<{ ok: boolean }>(`/metodos/${id}`, { method: 'DELETE' }),
  probarFormato: (texto: string, formato: Formato) =>
    request<PruebaFormato>('/metodos/probar-formato', { method: 'POST', body: JSON.stringify({ texto, formato }) }),
  vistaCiclos: (diaCorte: number, pagoModo: string, pagoValor: number) =>
    request<CicloPrevisto[]>(
      `/metodos/vista-ciclos?dia_corte=${diaCorte}&pago_modo=${pagoModo}&pago_valor=${pagoValor}`,
    ),
  notificaciones: () => request<Notificacion[]>('/notificaciones'),
  reprocesar: (id: number) =>
    request<{ estado: string; detalle: string | null }>(`/notificaciones/${id}/reprocesar`, {
      method: 'POST',
      body: '{}',
    }),
  categorias: () => request<CategoriaGasto[]>('/categorias'),
  gastoCategorias: (periodo: string) =>
    request<GastoCategorias>(`/categorias/gasto?periodo=${encodeURIComponent(periodo)}`),
  guardarLimite: (id: number, limite: number | null, limiteUsd: number | null) =>
    request<{ ok: boolean }>(`/categorias/${id}/limite`, {
      method: 'PUT',
      body: JSON.stringify({ limite, limite_usd: limiteUsd }),
    }),
  crearCategoria: (nombre: string, limite: number | null, ambito: AmbitoCategoria = 'tarjeta') =>
    request<CategoriaGasto>('/categorias', { method: 'POST', body: JSON.stringify({ nombre, limite, ambito }) }),
  renombrarCategoria: (id: number, nombre: string) =>
    request<CategoriaGasto>(`/categorias/${id}`, { method: 'PUT', body: JSON.stringify({ nombre }) }),
  eliminarCategoria: (id: number) => request<{ ok: boolean }>(`/categorias/${id}`, { method: 'DELETE' }),
  asignarCategoria: (clave: string, categoriaId: number | null) =>
    request<{ ok: boolean }>(`/movimientos/${encodeURIComponent(clave)}/categoria`, {
      method: 'PUT',
      body: JSON.stringify({ categoria_id: categoriaId }),
    }),
  separarParte: (clave: string, categoriaId: number, monto: number, nota: string | null) =>
    request<{ id: number }>(`/movimientos/${encodeURIComponent(clave)}/partes`, {
      method: 'POST',
      body: JSON.stringify({ categoria_id: categoriaId, monto, nota }),
    }),
  quitarParte: (clave: string, id: number) =>
    request<{ ok: boolean }>(`/movimientos/${encodeURIComponent(clave)}/partes/${id}`, { method: 'DELETE' }),
  efectivoMes: () => request<EfectivoMes>('/efectivo/mes'),
  guardarMaximoEfectivo: (monto: number | null) =>
    request<{ ok: boolean }>('/efectivo/maximo', { method: 'PUT', body: JSON.stringify({ monto }) }),
  crearEfectivo: (d: EfectivoDatos) =>
    request<{ id: number }>('/efectivo', { method: 'POST', body: JSON.stringify(d) }),
  actualizarEfectivo: (id: number, d: EfectivoDatos) =>
    request<{ id: number }>(`/efectivo/${id}`, { method: 'PUT', body: JSON.stringify(d) }),
  eliminarEfectivo: (id: number) => request<{ ok: boolean }>(`/efectivo/${id}`, { method: 'DELETE' }),
  cambiarCorte: (metodoId: number, periodo: string, cierre: string, pago: string | null) =>
    request<{ ok: boolean }>(`/ciclos/${periodo}`, {
      method: 'PUT',
      body: JSON.stringify({ metodo_id: metodoId, cierre, pago }),
    }),
  cambiarCorteAnio: (metodoId: number, anio: number, diaCorte: number) =>
    request<{ ok: boolean; ciclos_actualizados: number }>('/ciclos/anio', {
      method: 'PUT',
      body: JSON.stringify({ metodo_id: metodoId, anio, dia_corte: diaCorte }),
    }),
};
