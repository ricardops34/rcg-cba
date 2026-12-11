import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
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
  integracaoDocumentoRecebidoXmlSchema,
} from '@plataforma/contracts';
import { CentralNotasService } from '../../central-notas/central-notas.service';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';
import { autorIntegracao } from '../common/autor-integracao';

class IntegracaoDocumentoRecebidoXmlDto extends createZodDto(
  integracaoDocumentoRecebidoXmlSchema,
) {}

// Central de Notas, fase 2b (docs/planos/2026-12-10-central-de-notas.md): o
// XML de entrada que a rotina de importação do ERP guardou (SDS + arquivo).

@ApiTags('documentos-recebidos')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@UseGuards(ApiKeyGuard)
@Controller('integracao/documentos-recebidos')
export class IntegracaoDocumentosRecebidosController {
  constructor(private readonly central: CentralNotasService) {}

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
