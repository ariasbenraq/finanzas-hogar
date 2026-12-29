import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import { ConsumosService } from '../consumos/consumos.service.js';
import { leerCorreo, proponerEtiquetas, validarFormato } from '../ingesta/parser.js';
import { cicloDe, periodoDe, sumarMeses, type ReglaCiclo } from './ciclos.js';
import { MetodosService, type MetodoDatos } from './metodos.service.js';

function metodoValido(b: Record<string, unknown>): MetodoDatos {
  const texto = (campo: string, max: number) => {
    const v = typeof b?.[campo] === 'string' ? (b[campo] as string).trim() : '';
    if (!v || v.length > max) throw new BadRequestException(`${campo}: obligatorio (máx. ${max} caracteres)`);
    return v;
  };
  const entero = (campo: string, max: number) => {
    const n = Number(b[campo]);
    if (!Number.isInteger(n) || n < 1 || n > max) {
      throw new BadRequestException(`${campo} debe ser un entero entre 1 y ${max}`);
    }
    return n;
  };
  const monto = (campo: string) => {
    const v = b[campo];
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n >= 1e10) throw new BadRequestException(`${campo} debe ser un monto válido`);
    return Math.round(n * 100) / 100;
  };
  const nombre = texto('nombre', 40);
  const banco = texto('banco', 60);
  const ultimos4 = b.ultimos4 ? String(b.ultimos4).trim() : null;
  if (ultimos4 && !/^\d{4}$/.test(ultimos4)) throw new BadRequestException('últimos 4: deben ser 4 dígitos');
  const color = typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#2563eb';
  const pagoModo = b.pago_modo === 'dias' ? 'dias' : 'dia';
  let formato = null;
  if (b.formato) {
    try {
      formato = validarFormato(b.formato);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
  return {
    nombre,
    banco,
    tipo: b.tipo === 'debito' ? 'debito' : 'credito',
    ultimos4,
    linea_credito: monto('linea_credito'),
    moneda_linea: b.moneda_linea === 'D' ? 'D' : 'S',
    dia_corte: entero('dia_corte', 31),
    pago_modo: pagoModo,
    pago_valor: entero('pago_valor', pagoModo === 'dia' ? 31 : 60),
    presupuesto: monto('presupuesto'),
    color,
    activo: b.activo !== false,
    formato,
  };
}

@UseGuards(AuthGuard)
@Controller('metodos')
export class MetodosController {
  constructor(
    private svc: MetodosService,
    private consumos: ConsumosService,
  ) {}

  @Get()
  listar() {
    return this.svc.listar();
  }

  @Post()
  async crear(@Body() body: Record<string, unknown>) {
    const m = await this.svc.crear(metodoValido(body));
    await this.consumos.invalidar();
    return m;
  }

  // Vista previa del ciclo en curso y los dos siguientes para una regla de corte y pago.
  @Get('vista-ciclos')
  vistaCiclos(@Query() q: Record<string, string>) {
    const regla: ReglaCiclo = {
      dia_corte: Number(q.dia_corte),
      pago_modo: q.pago_modo === 'dias' ? 'dias' : 'dia',
      pago_valor: Number(q.pago_valor),
    };
    const valido = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;
    if (!valido(regla.dia_corte, 31) || !valido(regla.pago_valor, 60)) {
      throw new BadRequestException('regla de corte o pago inválida');
    }
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
    const actual = periodoDe(hoy, regla.dia_corte);
    return [0, 1, 2].map((i) => cicloDe(sumarMeses(actual, i), regla));
  }

  // Vista previa: qué se leería de un correo de ejemplo con el formato indicado.
  @Post('probar-formato')
  @HttpCode(200)
  probar(@Body() body: Record<string, any>) {
    const texto = typeof body?.texto === 'string' ? body.texto.slice(0, 60_000) : '';
    if (!texto.trim()) throw new BadRequestException('pega el texto del correo');
    const sugerencias = proponerEtiquetas(texto);
    const f = body.formato ?? {};
    try {
      // El origen no afecta a la lectura del cuerpo: se completa para poder probar antes de escribirlo.
      const formato = validarFormato({ ...f, remitente: 'prueba@ejemplo.com', asunto: 'prueba' });
      return { sugerencias, lectura: leerCorreo(texto, formato), problema: null };
    } catch (e) {
      return { sugerencias, lectura: null, problema: (e as Error).message };
    }
  }

  @Put(':id')
  async actualizar(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    const m = await this.svc.actualizar(id, metodoValido(body));
    await this.consumos.invalidar();
    return m;
  }

  @Delete(':id')
  async eliminar(@Param('id', ParseIntPipe) id: number) {
    const res = await this.svc.eliminar(id);
    await this.consumos.invalidar();
    return res;
  }
}
