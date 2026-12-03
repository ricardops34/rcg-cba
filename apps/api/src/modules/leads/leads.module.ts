import { Module } from '@nestjs/common';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { ProspeccaoController } from './prospeccao.controller';
import { LeadsOrganizacaoController } from './leads-organizacao.controller';
import { LeadsOrganizacaoService } from './leads-organizacao.service';
import { ProspeccaoService } from './prospeccao.service';
import { GeocodificacaoModule } from '../geocodificacao/geocodificacao.module';
import { ReceitaBaseModule } from '../receita-base/receita-base.module';

/**
 * Leads: a distribuição dos captados pela IA e a prospecção na base da
 * Receita. A **captação** pelo WhatsApp fica no módulo de WhatsApp, junto da
 * triagem que conversa — é lá que o dado nasce.
 */
@Module({
  // Coordenadas pelo Google ao salvar o endereço do lead.
  // Fonte e limites da coleta (parâmetros de Administração > Base da Receita).
  imports: [GeocodificacaoModule, ReceitaBaseModule],
  // A prospecção vem antes: `leads/prospeccao/...` não pode cair numa rota
  // `leads/:id` (hoje só há PATCH :id, mas a ordem evita a surpresa).
  // Pelo mesmo motivo a organização (etiquetas, visões) vem antes.
  controllers: [
    ProspeccaoController,
    LeadsOrganizacaoController,
    LeadsController,
  ],
  providers: [LeadsService, ProspeccaoService, LeadsOrganizacaoService],
})
export class LeadsModule {}
