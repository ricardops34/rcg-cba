import { Global, Module } from '@nestjs/common';
import { ServicosExternosController } from './servicos-externos.controller';
import { ServicosExternosService } from './servicos-externos.service';

/** Global: a Central de Notas, o rastreio e as transportadoras usam. */
@Global()
@Module({
  controllers: [ServicosExternosController],
  providers: [ServicosExternosService],
  exports: [ServicosExternosService],
})
export class ServicosExternosModule {}
