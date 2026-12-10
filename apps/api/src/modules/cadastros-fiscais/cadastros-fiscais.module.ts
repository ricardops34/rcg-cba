import { Module } from '@nestjs/common';
import {
  CentrosCustoController,
  NaturezasController,
  TesController,
} from './cadastros-fiscais.controller';
import { CadastrosFiscaisService } from './cadastros-fiscais.service';

/** Consulta dos cadastros fiscais da Central de Notas (TES, natureza, centro de custo). */
@Module({
  controllers: [TesController, NaturezasController, CentrosCustoController],
  providers: [CadastrosFiscaisService],
  exports: [CadastrosFiscaisService],
})
export class CadastrosFiscaisModule {}
