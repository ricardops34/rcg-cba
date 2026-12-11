import { Module } from '@nestjs/common';
import { CentralNotasController } from './central-notas.controller';
import { CentralNotasService } from './central-notas.service';

/** Central de Notas: documentos fiscais recebidos (NF-e, CT-e). */
@Module({
  controllers: [CentralNotasController],
  providers: [CentralNotasService],
  exports: [CentralNotasService],
})
export class CentralNotasModule {}
