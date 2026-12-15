import { Module } from '@nestjs/common';
import { ParametrosModule } from '../parametros/parametros.module';
import { EmailsEnviadosModule } from '../emails-enviados/emails-enviados.module';
import { ObjetivosModule } from '../objetivos/objetivos.module';
import { AcompanhamentoModule } from '../acompanhamento/acompanhamento.module';
import { EntregasModule } from '../entregas/entregas.module';
import { ResumoEmailController } from './resumo-email.controller';
import { ResumoEmailConfigService } from './resumo-email-config.service';
import { ResumoEmailMontagemService } from './resumo-email-montagem.service';
import { ResumoEmailCentralService } from './resumo-email-central.service';
import { ResumoEmailFretesService } from './resumo-email-fretes.service';
import { ResumoEmailEnvioService } from './resumo-email-envio.service';

/**
 * Resumo comercial por e-mail (docs/planos/2026-12-03-resumo-por-email.md):
 * os números de Metas, Acompanhamento da equipe e Leads, enviados
 * automaticamente ao vendedor (carteira) e à supervisão (equipe).
 */
@Module({
  imports: [
    ParametrosModule,
    ObjetivosModule,
    AcompanhamentoModule,
    EmailsEnviadosModule,
    EntregasModule,
  ],
  controllers: [ResumoEmailController],
  providers: [
    ResumoEmailConfigService,
    ResumoEmailMontagemService,
    ResumoEmailCentralService,
    ResumoEmailFretesService,
    ResumoEmailEnvioService,
  ],
})
export class ResumoEmailModule {}
