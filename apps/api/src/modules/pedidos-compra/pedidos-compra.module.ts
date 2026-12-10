import { Module } from '@nestjs/common';
import { PedidosCompraController } from './pedidos-compra.controller';
import { PedidosCompraService } from './pedidos-compra.service';

/** Consulta dos pedidos de compra (SC7) da Central de Notas. */
@Module({
  controllers: [PedidosCompraController],
  providers: [PedidosCompraService],
  exports: [PedidosCompraService],
})
export class PedidosCompraModule {}
