import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import { EntregaCompraService } from './entrega-compra.service';
import { RastreioService } from './rastreio.service';

@Module({
  imports: [ParametrosModule],
  providers: [RastreioService, EntregaCompraService],
  exports: [EntregaCompraService],
})
export class RastreioModule {}
