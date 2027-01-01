import { BadRequestException, Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import { ConsumosService } from './consumos.service.js';

@UseGuards(AuthGuard)
@Controller()
export class ConsumosController {
  constructor(private svc: ConsumosService) {}

  private async contexto(metodo?: string, periodo?: string) {
    const a = await this.svc.ambito(metodo);
    const p = periodo ?? (await this.svc.periodoDe(a));
    if (!/^\d{4}-\d{2}-25$/.test(p)) {
      throw new BadRequestException('periodo inválido (usa AAAA-MM-25)');
    }
    return { a, p };
  }

  @Get('periodos')
  async periodos(@Query('metodo') metodo?: string) {
    return this.svc.periodos(await this.svc.ambito(metodo));
  }

  @Get('resumen')
  async resumen(@Query('metodo') metodo?: string, @Query('periodo') periodo?: string) {
    const { a, p } = await this.contexto(metodo, periodo);
    return this.svc.resumen(a, p);
  }

  @Get('diario')
  async diario(@Query('metodo') metodo?: string, @Query('periodo') periodo?: string) {
    const { a, p } = await this.contexto(metodo, periodo);
    return this.svc.diario(a, p);
  }

  @Get('movimientos')
  async movimientos(
    @Query('metodo') metodo?: string,
    @Query('periodo') periodo?: string,
    @Query('categoria_id') categoriaId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    let catId: number | 'sin' | null = null;
    if (categoriaId === 'sin') catId = 'sin';
    else if (categoriaId) {
      catId = Number(categoriaId);
      if (!Number.isInteger(catId)) throw new BadRequestException('categoria_id inválido');
    }
    const lim = Math.min(Math.max(parseInt(limit ?? '50', 10) || 50, 1), 200);
    const off = Math.max(parseInt(offset ?? '0', 10) || 0, 0);
    const todo = metodo === 'todo';
    const { a, p } = await this.contexto(todo ? undefined : metodo, periodo);
    return this.svc.movimientos(todo ? { ...a, clave: 'todo', todo } : a, p, catId, lim, off);
  }

  @Get('presupuesto-global')
  async presupuestoGlobal(@Query('periodo') periodo?: string) {
    const { p } = await this.contexto(undefined, periodo);
    return this.svc.presupuestoGlobal(p);
  }

  @Get('presupuesto-asignacion')
  asignacion() {
    return this.svc.asignacion();
  }

  @Put('presupuesto-global')
  guardarPresupuestoGlobal(@Body() body: Record<string, unknown>) {
    const monto = Number(body?.monto);
    if (!Number.isFinite(monto) || monto < 0 || monto >= 1e10) {
      throw new BadRequestException('el presupuesto debe ser un número positivo');
    }
    return this.svc.guardarPresupuestoGlobal(Math.round(monto * 100) / 100);
  }

  @Get('banco')
  async banco(@Query('metodo') metodo?: string) {
    return this.svc.banco((await this.svc.ambito(metodo)).metodo);
  }

  @Put('banco')
  async guardarBanco(@Body() body: Record<string, unknown>) {
    const moneda = body?.moneda;
    if (moneda !== 'S' && moneda !== 'D') {
      throw new BadRequestException('moneda debe ser S o D');
    }
    const numero = (v: unknown): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        throw new BadRequestException('los montos deben ser números positivos');
      }
      return Math.round(n * 100) / 100;
    };
    const { metodo } = await this.svc.ambito(String(body.metodo_id ?? ''));
    return this.svc.guardarBanco(metodo, {
      moneda,
      a_pagar: numero(body.a_pagar),
      consumido: numero(body.consumido),
      disponible: numero(body.disponible),
    });
  }

  @Get('reglas')
  reglas() {
    return this.svc.reglas();
  }
}
