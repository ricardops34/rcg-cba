import { Module } from '@nestjs/common';
import { ClientesController } from './clientes.controller';
import { ClientesService } from './clientes.service';
import { ClienteCnaesController } from './cliente-cnaes.controller';
import { ClienteCnaesService } from './cliente-cnaes.service';
import { ClienteAlteracoesController } from './cliente-alteracoes.controller';
import { ClienteAlteracoesService } from './cliente-alteracoes.service';
import { EnriquecimentoService } from './enriquecimento.service';
import { ClientesReceitaLoteService } from './clientes-receita-lote.service';
import {
  ComodatoBaixasController,
  EquipamentosClienteController,
} from './comodato-baixas.controller';
import { ComodatoBaixasService } from './comodato-baixas.service';
import { ClienteCampoConfigModule } from '../cliente-campo-config/cliente-campo-config.module';
import { GeocodificacaoModule } from '../geocodificacao/geocodificacao.module';
import { SugestaoCompraModule } from '../sugestao-compra/sugestao-compra.module';
import { ClientesNovosErpService } from './clientes-novos-erp.service';

@Module({
  // SugestaoCompraModule: o preparo do cliente novo do ERP calcula a sugestão.
  imports: [
    ClienteCampoConfigModule,
    GeocodificacaoModule,
    SugestaoCompraModule,
  ],
  // ClientesController antes do aninhado: as rotas mais específicas de
  // /clientes (consulta-cnpj, posicao…) precisam ser avaliadas antes de :id.
  controllers: [
    ClientesController,
    ClienteCnaesController,
    ClienteAlteracoesController,
    ComodatoBaixasController,
    EquipamentosClienteController,
  ],
  providers: [
    ClientesService,
    ClienteCnaesService,
    ClienteAlteracoesService,
    EnriquecimentoService,
    ComodatoBaixasService,
    ClientesReceitaLoteService,
    ClientesNovosErpService,
  ],
  // ClienteAlteracoesService sai do módulo porque a integração do ERP também
  // enfileira alteração de cliente (ver IntegracaoClientesService).
  exports: [
    ClientesService,
    ClienteCnaesService,
    ClienteAlteracoesService,
    // O agente consulta CNPJ para atualizar o ramo do cliente (ver
    // agente-tools.service).
    EnriquecimentoService,
  ],
})
export class ClientesModule {}
