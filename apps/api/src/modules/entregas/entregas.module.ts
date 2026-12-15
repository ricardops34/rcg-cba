import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import {
  EntregasController,
  FretesController,
  TransportadorasController,
} from './entregas.controller';
import { EntregasService } from './entregas.service';
import { FretesService } from './fretes.service';
import { TransportadorasService } from './transportadoras.service';

/** Transportadoras (SA4), acompanhamento das entregas e fretes contratados. */
@Module({
  imports: [ParametrosModule],
  controllers: [
    EntregasController,
    FretesController,
    TransportadorasController,
  ],
  providers: [EntregasService, FretesService, TransportadorasService],
  exports: [EntregasService],
})
export class EntregasModule {}
