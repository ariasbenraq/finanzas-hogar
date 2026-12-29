import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  Param,
  ParseIntPipe,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AuthGuard } from '../auth/auth.guard.js';
import { IngestaService } from './ingesta.service.js';

// Acceso de n8n: Authorization: Bearer <INGESTA_TOKEN>. Sin token configurado no entra nadie.
@Injectable()
export class TokenIngestaGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const token = process.env.INGESTA_TOKEN;
    const enviado = String(ctx.switchToHttp().getRequest().headers.authorization ?? '');
    const hash = (s: string) => createHash('sha256').update(s).digest();
    if (!token || !timingSafeEqual(hash(enviado), hash(`Bearer ${token}`))) throw new UnauthorizedException();
    return true;
  }
}

@UseGuards(TokenIngestaGuard)
@Controller('ingesta')
export class IngestaController {
  constructor(private svc: IngestaService) {}

  @Get('filtros')
  filtros() {
    return this.svc.filtros();
  }

  @Post()
  @HttpCode(200)
  recibir(@Body() body: Record<string, unknown>) {
    const campo = (nombre: string, max: number) => {
      const v = body?.[nombre];
      if (typeof v !== 'string' || !v.trim()) throw new BadRequestException(`falta ${nombre}`);
      return v.slice(0, max);
    };
    return this.svc.recibir({
      mensaje_id: campo('mensaje_id', 200),
      remitente: campo('remitente', 200),
      asunto: campo('asunto', 300),
      texto: campo('texto', 60_000),
    });
  }
}

@UseGuards(AuthGuard)
@Controller('notificaciones')
export class NotificacionesController {
  constructor(private svc: IngestaService) {}

  @Get()
  pendientes() {
    return this.svc.pendientes();
  }

  @Post(':id/reprocesar')
  @HttpCode(200)
  reprocesar(@Param('id', ParseIntPipe) id: number) {
    return this.svc.reprocesar(id);
  }
}
