import { Module } from '@nestjs/common';
import { ClientesModule } from '../clientes/clientes.module';
import { EmpresasModule } from '../empresas/empresas.module';
import { ParametrosModule } from '../parametros/parametros.module';
import { RastreioModule } from '../rastreio/rastreio.module';
import { NotasSaidaModule } from '../notas-saida/notas-saida.module';
import { NotasEntradaModule } from '../notas-entrada/notas-entrada.module';
import { CentralEmitidasController } from './central-emitidas.controller';
import { CentralEmitidasService } from './central-emitidas.service';
import { CentralNotasController } from './central-notas.controller';
import { CentralNotasService } from './central-notas.service';
import { DocumentoErpService } from './documento-erp.service';
import { EnvioErpAutomaticoService } from './envio-erp-automatico.service';
import { DocumentoPainelService } from './documento-painel.service';
import { FornecedorCentralService } from './fornecedor-central.service';
import { PesoProdutoCteService } from './peso-produto-cte.service';
import { SefazColetaService } from './sefaz/sefaz-coleta.service';

/**
 * Central de Notas: documentos fiscais recebidos (NF-e, CT-e) — upload, ERP
 * e a coleta na SEFAZ com o certificado A1 da empresa.
 */
@Module({
  imports: [
    ClientesModule,
    EmpresasModule,
    ParametrosModule,
    RastreioModule,
    NotasSaidaModule,
    NotasEntradaModule,
  ],
  // Emitidas antes: `central-notas/emitidas` não pode cair em `central-notas/:id`.
  controllers: [CentralEmitidasController, CentralNotasController],
  providers: [
    CentralNotasService,
    CentralEmitidasService,
    SefazColetaService,
    FornecedorCentralService,
    DocumentoPainelService,
    DocumentoErpService,
    EnvioErpAutomaticoService,
    PesoProdutoCteService,
  ],
  exports: [CentralNotasService, DocumentoErpService],
})
export class CentralNotasModule {}
