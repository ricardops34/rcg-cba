import { Module } from '@nestjs/common';
import { CentralNotasModule } from '../central-notas/central-notas.module';
import { NotasSaidaModule } from '../notas-saida/notas-saida.module';
import { OrcamentosModule } from '../orcamentos/orcamentos.module';
import { AvisosController } from './avisos.controller';
import { AvisosService } from './avisos.service';
import { TransportadoraIntegracaoController } from './integracao.controller';
import { TransportadoraIntegracaoService } from './integracao.service';

/**
 * Integração com as transportadoras do SSW, ligada uma a uma no cadastro
 * (docs/planos/2026-12-17-transportadora-integracao.md).
 */
@Module({
  imports: [CentralNotasModule, NotasSaidaModule, OrcamentosModule],
  controllers: [AvisosController, TransportadoraIntegracaoController],
  providers: [AvisosService, TransportadoraIntegracaoService],
})
export class TransportadoraIntegracaoModule {}
