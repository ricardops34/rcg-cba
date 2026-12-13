import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createZodDto } from 'nestjs-zod';
import {
  INTEGRACAO_DOCUMENTO_RECEBIDO_XML_EXAMPLE,
  integracaoAmarracaoErroSchema,
  integracaoDocumentoRecebidoGravadoSchema,
  integracaoDocumentoRecebidoXmlSchema,
} from '@plataforma/contracts';
import { CentralNotasService } from '../../central-notas/central-notas.service';
import { DocumentoErpService } from '../../central-notas/documento-erp.service';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';
import { autorIntegracao } from '../common/autor-integracao';

class IntegracaoDocumentoRecebidoXmlDto extends createZodDto(
  integracaoDocumentoRecebidoXmlSchema,
) {}
class IntegracaoDocumentoRecebidoGravadoDto extends createZodDto(
  integracaoDocumentoRecebidoGravadoSchema,
) {}
class IntegracaoDocumentoRecebidoErroDto extends createZodDto(
  integracaoAmarracaoErroSchema,
) {}

// Central de Notas, fase 2b (docs/planos/2026-12-10-central-de-notas.md): o
// XML de entrada que a rotina de importação do ERP guardou (SDS + arquivo).

@ApiTags('documentos-recebidos')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@UseGuards(ApiKeyGuard)
@Controller('integracao/documentos-recebidos')
export class IntegracaoDocumentosRecebidosController {
  constructor(
    private readonly central: CentralNotasService,
    private readonly documentosErp: DocumentoErpService,
  ) {}

  // Fila de envio (13/12/2026): a NF-e que alguém mandou ao ERP pela tela.
  @ApiOperation({
    summary: 'Listar as NF-e pendentes de gravação no ERP',
    description:
      'Cabeçalho e itens lidos do XML, para o ERP gravar o documento importado (SDS/SDT) sem ' +
      'abrir o arquivo. O XML vem à parte, em .../pendentes/{id}/xml. Guarde o `alteradoEm`: ele ' +
      'vai no PATCH de confirmação ou de erro.',
  })
  @ApiPaginationQuery()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('pendentes')
  listarPendentes(
    @Query() query: PaginationQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.documentosErp.listarPendentes(integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'XML de uma NF-e pendente, em base64',
    description: 'Os bytes do arquivo, na codificação que o prólogo declara.',
  })
  @ApiParam({ name: 'id', description: 'id do item em .../pendentes' })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        chave: '50261299888777000166550010000045671000045678',
        xmlBase64: 'PD94bWwg...',
      },
    },
  })
  @ApiResponse({ status: 404, description: 'Documento ou XML não encontrado' })
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('pendentes/:id/xml')
  xmlPendente(
    @Param('id') id: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.documentosErp.xmlPendente(integracao.empresaId, id);
  }

  @ApiOperation({
    summary: 'Confirmar que o ERP gravou a NF-e',
    description:
      'Repetir a confirmação é sucesso. 409 se o documento foi reenviado depois da leitura.',
  })
  @ApiParam({ name: 'id', description: 'id do item em .../pendentes' })
  @ApiBodyExample({
    alteradoEm: '2026-12-13T18:22:35.000Z',
    mensagem: 'Gravado na SDS/SDT com 2 itens.',
  })
  @ApiResponse({ status: 404, description: 'Documento não encontrado' })
  @ApiResponse({ status: 409, description: 'Mudou depois da leitura' })
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Patch('pendentes/:id')
  confirmarPendente(
    @Param('id') id: string,
    @Body() dto: IntegracaoDocumentoRecebidoGravadoDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.documentosErp.concluir(
      integracao.empresaId,
      autorIntegracao(integracao.apiKeyId),
      id,
      'gravado',
      dto,
    );
  }

  @ApiOperation({
    summary: 'Devolver o erro do ERP ao gravar a NF-e',
    description:
      'Sai da fila com o motivo, visível na Central de Notas, até alguém reenviar.',
  })
  @ApiParam({ name: 'id', description: 'id do item em .../pendentes' })
  @ApiBodyExample({
    alteradoEm: '2026-12-13T18:22:35.000Z',
    mensagem: 'Fornecedor com CNPJ 99888777000166 nao encontrado na SA2.',
  })
  @ApiResponse({ status: 404, description: 'Documento não encontrado' })
  @ApiResponse({ status: 409, description: 'Mudou depois da leitura' })
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Patch('pendentes/:id/erro')
  registrarErroPendente(
    @Param('id') id: string,
    @Body() dto: IntegracaoDocumentoRecebidoErroDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.documentosErp.concluir(
      integracao.empresaId,
      autorIntegracao(integracao.apiKeyId),
      id,
      'erro',
      dto,
    );
  }

  @ApiOperation({
    summary: 'Enviar o XML de um documento recebido (NF-e/CT-e)',
    description:
      'Envie "xml" (texto), "xmlBase64" ou, quando o arquivo não foi encontrado, "resumo" — ' +
      'exatamente um dos três. A plataforma lê o próprio XML; recusa com 409 o que não for ' +
      'NF-e/CT-e, a chave que não conferir com a da rota e o documento em que a empresa não é ' +
      'destinatária (NF-e) ou tomadora (CT-e). Documento que já tem XML não é regravado.',
  })
  @ApiParam({ name: 'chave', description: 'Chave de acesso (44 dígitos)' })
  @ApiBodyExample(INTEGRACAO_DOCUMENTO_RECEBIDO_XML_EXAMPLE)
  @ApiResponse({
    status: 201,
    schema: {
      example: {
        chave: '50261299888777000166550010000045671000045678',
        situacao: 'incluido',
        mensagem: 'Documento incluído.',
      },
    },
  })
  @ApiResponse({
    status: 409,
    description: 'XML inválido, chave divergente ou documento de outra empresa',
  })
  // Mesmo limite do XML da saída: a carga inicial manda milhares de arquivos.
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post(':chave/xml')
  enviarXml(
    @Param('chave') chave: string,
    @Body() dto: IntegracaoDocumentoRecebidoXmlDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.central.receberDoErp(
      integracao.empresaId,
      autorIntegracao(integracao.apiKeyId),
      chave,
      dto,
    );
  }
}
