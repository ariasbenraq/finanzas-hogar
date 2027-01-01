import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { IngestaController, NotificacionesController, TokenIngestaGuard } from '../ingesta/ingesta.controller.js';
import { IngestaService } from '../ingesta/ingesta.service.js';
import { MetodosController } from '../metodos/metodos.controller.js';
import { MetodosService } from '../metodos/metodos.service.js';
import { PresupuestoService } from '../presupuesto/presupuesto.service.js';
import { ConsumosController } from './consumos.controller.js';
import { ConsumosService } from './consumos.service.js';
import { GestionController } from './gestion.controller.js';
import { GestionService } from './gestion.service.js';

@Module({
  imports: [AuthModule],
  controllers: [
    ConsumosController,
    GestionController,
    MetodosController,
    IngestaController,
    NotificacionesController,
  ],
  providers: [ConsumosService, GestionService, MetodosService, IngestaService, PresupuestoService, TokenIngestaGuard],
})
export class ConsumosModule {}
