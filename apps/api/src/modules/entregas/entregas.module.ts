import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import {
  EntregasController,
  TransportadorasController,
} from './entregas.controller';
import { EntregasService } from './entregas.service';
import { TransportadorasService } from './transportadoras.service';

/** Transportadoras (SA4) e acompanhamento das entregas. */
@Module({
  imports: [ParametrosModule],
  controllers: [EntregasController, TransportadorasController],
  providers: [EntregasService, TransportadorasService],
})
export class EntregasModule {}
