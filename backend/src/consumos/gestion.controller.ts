import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import { GestionService, type EfectivoDatos } from './gestion.service.js';

const FECHA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function nombreValido(body: Record<string, unknown>): string {
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : '';
  if (nombre.length < 1 || nombre.length > 40) {
    throw new BadRequestException('el nombre debe tener entre 1 y 40 caracteres');
  }
  return nombre;
}

function fechaValida(v: unknown, campo: string): string {
  if (typeof v !== 'string' || !FECHA.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new BadRequestException(`${campo} inválida (usa AAAA-MM-DD)`);
  }
  return v;
}

// null o vacío quita el límite.
function limiteValido(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v) * 100) / 100;
  if (!Number.isFinite(n) || n <= 0 || n >= 1e10) {
    throw new BadRequestException('el límite debe ser un número mayor a 0');
  }
  return n;
}

function metodoId(body: Record<string, unknown>): number {
  const id = Number(body?.metodo_id);
  if (!Number.isInteger(id)) throw new BadRequestException('metodo_id inválido');
  return id;
}

function efectivoValido(body: Record<string, unknown>): EfectivoDatos {
  const fecha = body?.fecha;
  if (typeof fecha !== 'string' || !FECHA_HORA.test(fecha) || Number.isNaN(Date.parse(`${fecha}:00Z`))) {
    throw new BadRequestException('fecha inválida (usa AAAA-MM-DDTHH:mm)');
  }
  const establecimiento = typeof body.establecimiento === 'string' ? body.establecimiento.trim() : '';
  if (establecimiento.length > 120) {
    throw new BadRequestException('el concepto admite hasta 120 caracteres');
  }
  const monto = Number(body.monto);
  if (!Number.isFinite(monto) || monto <= 0 || monto >= 1e10) {
    throw new BadRequestException('el monto debe ser un número mayor a 0');
  }
  if (body.moneda !== 'S' && body.moneda !== 'D') {
    throw new BadRequestException('moneda debe ser S o D');
  }
  const nota = typeof body.nota === 'string' && body.nota.trim() ? body.nota.trim().slice(0, 300) : null;
  let categoria_id: number | null = null;
  if (body.categoria_id !== null && body.categoria_id !== undefined && body.categoria_id !== '') {
    categoria_id = Number(body.categoria_id);
    if (!Number.isInteger(categoria_id)) throw new BadRequestException('categoria_id inválido');
  }
  return {
    fecha,
    establecimiento,
    monto: Math.round(monto * 100) / 100,
    moneda: body.moneda,
    nota,
    categoria_id,
  };
}

@UseGuards(AuthGuard)
@Controller()
export class GestionController {
  constructor(private svc: GestionService) {}

  // ---- Categorías ----
  @Get('categorias')
  categorias() {
    return this.svc.categorias();
  }

  @Get('categorias/gasto')
  gastoCategorias(@Query('periodo') periodo?: string) {
    if (periodo && !/^\d{4}-\d{2}-25$/.test(periodo)) {
      throw new BadRequestException('periodo inválido (usa AAAA-MM-25)');
    }
    return this.svc.gastoCategorias(periodo || undefined);
  }

  @Put('categorias/:id/limite')
  guardarLimite(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.guardarLimite(id, limiteValido(body?.limite), limiteValido(body?.limite_usd));
  }

  @Post('categorias')
  crearCategoria(@Body() body: Record<string, unknown>) {
    const ambito = body?.ambito === 'efectivo' ? 'efectivo' : 'tarjeta';
    return this.svc.crearCategoria(nombreValido(body), limiteValido(body?.limite), ambito);
  }

  @Put('categorias/:id')
  renombrarCategoria(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.renombrarCategoria(id, nombreValido(body));
  }

  @Delete('categorias/:id')
  eliminarCategoria(@Param('id', ParseIntPipe) id: number) {
    return this.svc.eliminarCategoria(id);
  }

  @Put('movimientos/:clave/categoria')
  asignarCategoria(@Param('clave') clave: string, @Body() body: Record<string, unknown>) {
    const raw = body?.categoria_id;
    if (raw === null || raw === undefined) return this.svc.asignarCategoria(clave, null);
    const id = Number(raw);
    if (!Number.isInteger(id)) throw new BadRequestException('categoria_id inválido');
    return this.svc.asignarCategoria(clave, id);
  }

  // ---- Partes de una compra ----
  @Post('movimientos/:clave/partes')
  separarParte(@Param('clave') clave: string, @Body() body: Record<string, unknown>) {
    const categoriaId = Number(body?.categoria_id);
    if (!Number.isInteger(categoriaId) || categoriaId <= 0) throw new BadRequestException('elige una categoría');
    const monto = Math.round(Number(body.monto) * 100) / 100;
    if (!Number.isFinite(monto) || monto <= 0 || monto >= 1e10) {
      throw new BadRequestException('el monto debe ser un número mayor a 0');
    }
    const nota = typeof body.nota === 'string' && body.nota.trim() ? body.nota.trim().slice(0, 120) : null;
    return this.svc.separarParte(clave, categoriaId, monto, nota);
  }

  @Delete('movimientos/:clave/partes/:id')
  quitarParte(@Param('clave') clave: string, @Param('id', ParseIntPipe) id: number) {
    return this.svc.quitarParte(clave, id);
  }

  // ---- Efectivo ----
  @Get('efectivo/mes')
  efectivoMes() {
    return this.svc.efectivoMes();
  }

  @Put('efectivo/maximo')
  guardarMaximoEfectivo(@Body() body: Record<string, unknown>) {
    return this.svc.guardarMaximoEfectivo(limiteValido(body?.monto));
  }

  @Post('efectivo')
  crearEfectivo(@Body() body: Record<string, unknown>) {
    return this.svc.crearEfectivo(efectivoValido(body));
  }

  @Put('efectivo/:id')
  actualizarEfectivo(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.actualizarEfectivo(id, efectivoValido(body));
  }

  @Delete('efectivo/:id')
  eliminarEfectivo(@Param('id', ParseIntPipe) id: number) {
    return this.svc.eliminarEfectivo(id);
  }

  // ---- Cortes de ciclo (la ruta fija va antes que la de :periodo) ----
  @Put('ciclos/anio')
  cambiarCorteAnio(@Body() body: Record<string, unknown>) {
    const anio = Number(body?.anio);
    const dia = Number(body?.dia_corte);
    if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) throw new BadRequestException('año inválido');
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) {
      throw new BadRequestException('dia_corte debe ser un entero entre 1 y 31');
    }
    return this.svc.cambiarCorteAnio(metodoId(body), anio, dia);
  }

  @Put('ciclos/:periodo')
  cambiarCorte(@Param('periodo') periodo: string, @Body() body: Record<string, unknown>) {
    if (!/^\d{4}-\d{2}-25$/.test(periodo)) throw new BadRequestException('periodo inválido (usa AAAA-MM-25)');
    const cierre = fechaValida(body?.cierre, 'cierre');
    const pago = body?.pago ? fechaValida(body.pago, 'pago') : null;
    if (pago && pago < cierre) throw new BadRequestException('el pago no puede ser anterior al cierre');
    return this.svc.cambiarCorte(metodoId(body), periodo, cierre, pago);
  }
}
