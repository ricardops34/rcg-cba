import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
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
  INTEGRACAO_LOTE_RESULTADO_EXAMPLE,
  INTEGRACAO_PEDIDO_COMPRA_CREATE_EXAMPLE,
  integracaoPedidoCompraCreateSchema,
  integracaoPedidoCompraLoteSchema,
  integracaoPedidoCompraQuerySchema,
} from '@plataforma/contracts';
import { IntegracaoPedidosCompraService } from './integracao-pedidos-compra.service';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';

class IntegracaoPedidoCompraQueryDto extends createZodDto(
  integracaoPedidoCompraQuerySchema,
) {}
class IntegracaoPedidoCompraCreateDto extends createZodDto(
  integracaoPedidoCompraCreateSchema,
) {}
class IntegracaoPedidoCompraLoteDto extends createZodDto(
  integracaoPedidoCompraLoteSchema,
) {}

// Pedido de compra (SC7), Central de Notas (docs/planos/2026-12-10-central-de-notas.md).
// Sem PATCH, como /integracao/pedidos: o mapeador manda o pedido inteiro.

@ApiTags('pedidos-compra')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/pedidos-compra')
export class IntegracaoPedidosCompraController {
  constructor(private readonly service: IntegracaoPedidosCompraService) {}

  @ApiOperation({
    summary: 'Listar pedidos de compra',
    description:
      'Paginado; filtra por ativo e fornecedorChave, e busca por número.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoPedidoCompraQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  @ApiOperation({ summary: 'Detalhar pedido de compra por chave' })
  @ApiParam({ name: 'chave', description: 'C7_FILIAL-C7_NUM' })
  @ApiResponse({ status: 404, description: 'Pedido não encontrado' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar pedido de compra',
    description:
      'Upsert por chave, com os itens casados pela chave de cada um; item ausente não é ' +
      'excluído, item com delete=true é. Situação (aberto/parcial/atendido) e total saem dos itens.',
  })
  @ApiBodyExample(INTEGRACAO_PEDIDO_COMPRA_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoPedidoCompraCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de pedidos de compra',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_PEDIDO_COMPRA_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoPedidoCompraLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({ summary: 'Excluir pedido de compra (soft delete)' })
  @ApiParam({ name: 'chave', description: 'C7_FILIAL-C7_NUM' })
  @Delete(':chave')
  remove(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.remove(
      integracao.empresaId,
      integracao.apiKeyId,
      chave,
    );
  }
}
