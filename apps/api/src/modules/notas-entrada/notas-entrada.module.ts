import { Module } from '@nestjs/common';
import { RastreioModule } from '../rastreio/rastreio.module';
import { NotasEntradaController } from './notas-entrada.controller';
import { NotasEntradaService } from './notas-entrada.service';

@Module({
  imports: [RastreioModule],
  controllers: [NotasEntradaController],
  providers: [NotasEntradaService],
  exports: [NotasEntradaService],
})
export class NotasEntradaModule {}
