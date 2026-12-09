import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ConsumosController } from './consumos.controller.js';
import { ConsumosService } from './consumos.service.js';
import { GestionController } from './gestion.controller.js';
import { GestionService } from './gestion.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ConsumosController, GestionController],
  providers: [ConsumosService, GestionService],
})
export class ConsumosModule {}
