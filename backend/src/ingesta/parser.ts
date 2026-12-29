// Lectura declarativa de correos de consumo: el usuario indica la etiqueta que precede a cada dato.

export const CAMPOS_ETIQUETA = [
  'establecimiento',
  'monto',
  'fecha',
  'hora',
  'tarjeta',
  'operacion',
  'moneda',
] as const;
export type CampoEtiqueta = (typeof CAMPOS_ETIQUETA)[number];

export interface Formato {
  remitente: string; // dirección exacta, o "@dominio"
  asunto: string; // texto que debe contener el asunto
  etiquetas: Partial<Record<CampoEtiqueta, string>>;
  decimal: '.' | ',';
  monedas: { S: string[]; D: string[] };
  moneda_defecto: 'S' | 'D';
}

export interface Lectura {
  establecimiento: string | null;
  monto: number | null;
  moneda: 'S' | 'D';
  fecha: string | null; // AAAA-MM-DDTHH:mm, hora de Lima
  ultimos4: string | null;
  operacion: string | null;
  errores: string[];
}

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ',
};

// Deja el correo como líneas "Etiqueta: valor", venga en HTML o en texto con tablas "| a | b |".
export function normalizar(texto: string): string {
  let t = texto;
  if (/<\/?(table|tr|td|div|p|br|html|body)\b/i.test(t)) {
    t = t
      .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/\s+/g, ' ')
      .replace(/<br\s*\/?>|<\/(tr|p|div|table|li|h\d)>/gi, '\n')
      .replace(/<\/?[a-z!][^>]*>/gi, ' ');
  }
  return t
    .replace(/&(#\d+|[a-z]+);/gi, (todo, e: string) =>
      e[0] === '#' ? String.fromCodePoint(Number(e.slice(1)) || 32) : (ENTIDADES[e.toLowerCase()] ?? todo),
    )
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/\|/g, ' ')
        .replace(/(^|\s)\*(?=\s|$)/g, '$1') // negritas sueltas; respeta "IZI*TIENDA"
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('\n');
}

// Minúsculas sin tildes conservando la longitud, para poder usar los índices sobre el original.
const plano = (s: string) =>
  Array.from({ length: s.length }, (_, i) => s[i].normalize('NFD')[0].toLowerCase()[0]).join('');

function valorDe(lineas: string[], etiqueta: string | undefined, otras: string[]): string | null {
  if (!etiqueta) return null;
  const buscada = plano(etiqueta.trim());
  for (let i = 0; i < lineas.length; i++) {
    const pos = plano(lineas[i]).indexOf(buscada);
    if (pos < 0) continue;
    let valor = lineas[i].slice(pos + buscada.length).trim();
    if (!valor) valor = lineas[i + 1] ?? '';
    // Si varios datos vienen en la misma línea, corta en la siguiente etiqueta conocida.
    for (const otra of otras) {
      const corte = plano(valor).indexOf(plano(otra.trim()));
      if (corte > 0) valor = valor.slice(0, corte);
    }
    return valor.trim() || null;
  }
  return null;
}

function leerMoneda(valor: string, f: Formato): 'S' | 'D' {
  const v = valor.toUpperCase();
  // Primero el símbolo más largo, para que "US$" no se confunda con otro.
  const simbolos = (['S', 'D'] as const)
    .flatMap((m) => f.monedas[m].map((s) => ({ m, s: s.toUpperCase() })))
    .sort((a, b) => b.s.length - a.s.length);
  return simbolos.find((x) => v.includes(x.s))?.m ?? f.moneda_defecto;
}

function leerMonto(valor: string, decimal: '.' | ','): number | null {
  const m = valor.match(/\d[\d.,]*/);
  if (!m) return null;
  let n = m[0].replace(/[.,]+$/, '');
  n = decimal === '.' ? n.replace(/,/g, '') : n.replace(/\./g, '').replace(',', '.');
  const monto = Number(n);
  return Number.isFinite(monto) && monto > 0 && monto < 1e10 ? Math.round(monto * 100) / 100 : null;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set|sep', 'oct', 'nov', 'dic'];

function leerFecha(valor: string, horaAparte: string | null): string | null {
  const v = plano(valor);
  let a: number, m: number, d: number, resto: string;
  let r: RegExpMatchArray | null;
  if ((r = v.match(/(\d{4})-(\d{2})-(\d{2})/))) {
    [a, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  } else if ((r = v.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})/))) {
    [d, m, a] = [Number(r[1]), Number(r[2]), Number(r[3])];
  } else if ((r = v.match(/(\d{1,2})(?: de)?[ -]([a-z]{3,})\.?(?: del?)?[ -,]+(\d{4})/))) {
    const mes = r[2];
    [d, m, a] = [Number(r[1]), MESES.findIndex((x) => new RegExp(`^(${x})`).test(mes)) + 1, Number(r[3])];
  } else {
    return null;
  }
  resto = horaAparte ? plano(horaAparte) : v.slice((r.index ?? 0) + r[0].length);
  if (a < 100) a += 2000;
  const fecha = new Date(Date.UTC(a, m - 1, d));
  if (fecha.getUTCMonth() !== m - 1 || fecha.getUTCDate() !== d) return null;

  let h = 0;
  let min = 0;
  const t = resto.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?\s?(m)?/);
  if (t) {
    h = Number(t[1]);
    min = Number(t[2]);
    if (t[3] && t[4]) h = (h % 12) + (t[3] === 'p' ? 12 : 0);
    if (h > 23 || min > 59) return null;
  }
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${a}-${dos(m)}-${dos(d)}T${dos(h)}:${dos(min)}`;
}

export function coincideOrigen(f: Formato, remitente: string, asunto: string): boolean {
  const direccion = (remitente.match(/<([^>]+)>/)?.[1] ?? remitente).trim().toLowerCase();
  const esperado = f.remitente.trim().toLowerCase();
  const remitenteOk = esperado.startsWith('@') ? direccion.endsWith(esperado) : direccion === esperado;
  return remitenteOk && plano(asunto).includes(plano(f.asunto.trim()));
}

export function leerCorreo(texto: string, f: Formato): Lectura {
  const lineas = normalizar(texto).split('\n');
  const etiquetas = Object.values(f.etiquetas).filter((e): e is string => !!e?.trim());
  const valor = (campo: CampoEtiqueta) =>
    valorDe(
      lineas,
      f.etiquetas[campo],
      etiquetas.filter((e) => e !== f.etiquetas[campo]),
    );

  const montoTexto = valor('monto');
  const fechaTexto = valor('fecha');
  const establecimiento = valor('establecimiento')?.slice(0, 120) ?? null;
  const monto = montoTexto ? leerMonto(montoTexto, f.decimal) : null;
  const fecha = fechaTexto ? leerFecha(fechaTexto, valor('hora')) : null;

  const errores: string[] = [];
  if (!establecimiento) errores.push('no se encontró el comercio');
  if (monto == null) errores.push('no se pudo leer el monto');
  if (!fecha) errores.push('no se pudo leer la fecha');

  return {
    establecimiento,
    monto,
    moneda: leerMoneda(valor('moneda') ?? montoTexto ?? '', f),
    fecha,
    ultimos4: valor('tarjeta')?.match(/(\d{4})\D*$/)?.[1] ?? null,
    operacion: valor('operacion')?.slice(0, 60) ?? null,
    errores,
  };
}

const SINONIMOS: Partial<Record<CampoEtiqueta, RegExp>> = {
  establecimiento: /(establecimiento|comercio|empresa|tienda)[^:\n]{0,30}:/i,
  monto: /(monto|importe|total)[^:\n]{0,30}:/i,
  fecha: /fecha[^:\n]{0,30}:/i,
  tarjeta: /(n[uú]mero de tarjeta|tarjeta)[^:\n]{0,30}:/i,
  operacion: /(n[uú]mero|nro\.?|n°|c[oó]digo) de (operaci[oó]n|transacci[oó]n)[^:\n]{0,20}:/i,
};

// Propone las etiquetas a partir de un correo de ejemplo.
export function proponerEtiquetas(texto: string): Partial<Record<CampoEtiqueta, string>> {
  const limpio = normalizar(texto);
  const res: Partial<Record<CampoEtiqueta, string>> = {};
  for (const [campo, regex] of Object.entries(SINONIMOS)) {
    const m = limpio.match(regex);
    if (m) res[campo as CampoEtiqueta] = m[0];
  }
  return res;
}

// Valida y limpia un formato recibido del cliente. Lanza Error con un mensaje legible.
export function validarFormato(v: unknown): Formato {
  const o = (v ?? {}) as Record<string, any>;
  const texto = (x: unknown, max = 120) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
  const remitente = texto(o.remitente).toLowerCase();
  if (!/^[^\s@()"{}]*@[^\s@()"{}]+\.[^\s@()"{}]+$/.test(remitente)) {
    throw new Error('el remitente debe ser una dirección de correo o @dominio');
  }
  const asunto = texto(o.asunto);
  if (!asunto) throw new Error('indica un texto que aparezca en el asunto');
  const etiquetas: Formato['etiquetas'] = {};
  for (const campo of CAMPOS_ETIQUETA) {
    const e = texto(o.etiquetas?.[campo], 60);
    if (e) etiquetas[campo] = e;
  }
  if (!etiquetas.establecimiento || !etiquetas.monto || !etiquetas.fecha) {
    throw new Error('faltan las etiquetas de comercio, monto o fecha');
  }
  const simbolos = (x: unknown, porDefecto: string[]) => {
    const lista = Array.isArray(x) ? x.map((s) => texto(s, 8)).filter(Boolean) : [];
    return lista.length ? lista.slice(0, 8) : porDefecto;
  };
  return {
    remitente,
    asunto,
    etiquetas,
    decimal: o.decimal === ',' ? ',' : '.',
    monedas: {
      S: simbolos(o.monedas?.S, ['S/.', 'S/', 'PEN']),
      D: simbolos(o.monedas?.D, ['US$', 'USD', '$']),
    },
    moneda_defecto: o.moneda_defecto === 'D' ? 'D' : 'S',
  };
}
