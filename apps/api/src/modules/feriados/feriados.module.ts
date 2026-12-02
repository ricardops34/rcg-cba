import { Module } from '@nestjs/common';
import { FeriadosController } from './feriados.controller';
import { FeriadosService } from './feriados.service';
import { FeriadosVarreduraService } from './feriados-varredura.service';

@Module({
  controllers: [FeriadosController],
  providers: [FeriadosService, FeriadosVarreduraService],
})
export class FeriadosModule {}
