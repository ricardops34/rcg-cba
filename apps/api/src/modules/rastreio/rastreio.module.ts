import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import { EntregaCompraService } from './entrega-compra.service';
import { EntregaVendaService } from './entrega-venda.service';
import { FaturaEmailService } from './fatura-email.service';
import { RastreioService } from './rastreio.service';

@Module({
  imports: [ParametrosModule],
  providers: [
    RastreioService,
    EntregaCompraService,
    EntregaVendaService,
    FaturaEmailService,
  ],
  exports: [EntregaCompraService, EntregaVendaService],
})
export class RastreioModule {}
