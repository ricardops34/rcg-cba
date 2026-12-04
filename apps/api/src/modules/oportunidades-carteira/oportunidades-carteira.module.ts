import { Module } from '@nestjs/common';
import { AcompanhamentoModule } from '../acompanhamento/acompanhamento.module';
import { ParametrosModule } from '../parametros/parametros.module';
import { OportunidadesCarteiraController } from './oportunidades-carteira.controller';
import { OportunidadesCarteiraService } from './oportunidades-carteira.service';

/** Comercial > Oportunidades da Carteira (03/12/2026). */
@Module({
  imports: [AcompanhamentoModule, ParametrosModule],
  controllers: [OportunidadesCarteiraController],
  providers: [OportunidadesCarteiraService],
})
export class OportunidadesCarteiraModule {}
