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
import {
  INTEGRACAO_CENTRO_CUSTO_CREATE_EXAMPLE,
  INTEGRACAO_LOTE_RESULTADO_EXAMPLE,
  INTEGRACAO_NATUREZA_CREATE_EXAMPLE,
  INTEGRACAO_TES_CREATE_EXAMPLE,
  INTEGRACAO_TRANSPORTADORA_CREATE_EXAMPLE,
} from '@plataforma/contracts';
import {
  IntegracaoCentrosCustoService,
  IntegracaoNaturezasService,
  IntegracaoTesService,
  IntegracaoTransportadorasService,
} from './integracao-cadastros-fiscais.service';
import {
  IntegracaoCadastroFiscalQueryDto,
  IntegracaoCentroCustoCreateDto,
  IntegracaoCentroCustoLoteDto,
  IntegracaoNaturezaCreateDto,
  IntegracaoNaturezaLoteDto,
  IntegracaoTesCreateDto,
  IntegracaoTesLoteDto,
  IntegracaoTransportadoraCreateDto,
  IntegracaoTransportadoraLoteDto,
} from './dto/integracao-cadastros-fiscais.dto';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';

// Cadastros fiscais da Central de Notas (docs/planos/2026-12-10-central-de-notas.md).
// Sem PATCH, como /integracao/pedidos: o mapeador manda o registro inteiro.

@ApiTags('tes')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/tes')
export class IntegracaoTesController {
  constructor(private readonly service: IntegracaoTesService) {}

  @ApiOperation({
    summary: 'Listar TES',
    description: 'Paginado; filtra por ativo e busca por descrição ou código.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoCadastroFiscalQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  @ApiOperation({ summary: 'Detalhar TES por chave' })
  @ApiParam({ name: 'chave', description: 'chave da TES' })
  @ApiResponse({ status: 404, description: 'TES não encontrada' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar TES',
    description: 'Upsert por chave: o ERP é a fonte da verdade.',
  })
  @ApiBodyExample(INTEGRACAO_TES_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoTesCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de TES',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_TES_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoTesLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({ summary: 'Excluir TES (soft delete)' })
  @ApiParam({ name: 'chave', description: 'chave da TES' })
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

@ApiTags('naturezas')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/naturezas')
export class IntegracaoNaturezasController {
  constructor(private readonly service: IntegracaoNaturezasService) {}

  @ApiOperation({
    summary: 'Listar naturezas',
    description: 'Paginado; filtra por ativo e busca por descrição ou código.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoCadastroFiscalQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  @ApiOperation({ summary: 'Detalhar natureza por chave' })
  @ApiParam({ name: 'chave', description: 'chave da natureza' })
  @ApiResponse({ status: 404, description: 'Natureza não encontrada' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar natureza',
    description: 'Upsert por chave: o ERP é a fonte da verdade.',
  })
  @ApiBodyExample(INTEGRACAO_NATUREZA_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoNaturezaCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de naturezas',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_NATUREZA_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoNaturezaLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({ summary: 'Excluir natureza (soft delete)' })
  @ApiParam({ name: 'chave', description: 'chave da natureza' })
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

@ApiTags('transportadoras')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/transportadoras')
export class IntegracaoTransportadorasController {
  constructor(private readonly service: IntegracaoTransportadorasService) {}

  @ApiOperation({
    summary: 'Listar transportadoras',
    description: 'Paginado; filtra por ativo e busca por nome ou código.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoCadastroFiscalQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  @ApiOperation({ summary: 'Detalhar transportadora por chave' })
  @ApiParam({ name: 'chave', description: 'chave da transportadora' })
  @ApiResponse({ status: 404, description: 'Transportadora não encontrada' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar transportadora',
    description: 'Upsert por chave: o ERP é a fonte da verdade.',
  })
  @ApiBodyExample(INTEGRACAO_TRANSPORTADORA_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoTransportadoraCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de transportadoras',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_TRANSPORTADORA_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoTransportadoraLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({ summary: 'Excluir transportadora (soft delete)' })
  @ApiParam({ name: 'chave', description: 'chave da transportadora' })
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

@ApiTags('centros-custo')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/centros-custo')
export class IntegracaoCentrosCustoController {
  constructor(private readonly service: IntegracaoCentrosCustoService) {}

  @ApiOperation({
    summary: 'Listar centros de custo',
    description: 'Paginado; filtra por ativo e busca por descrição ou código.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoCadastroFiscalQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  @ApiOperation({ summary: 'Detalhar centro de custo por chave' })
  @ApiParam({ name: 'chave', description: 'chave do centro de custo' })
  @ApiResponse({ status: 404, description: 'Centro de custo não encontrado' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar centro de custo',
    description: 'Upsert por chave: o ERP é a fonte da verdade.',
  })
  @ApiBodyExample(INTEGRACAO_CENTRO_CUSTO_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoCentroCustoCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de centros de custo',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_CENTRO_CUSTO_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoCentroCustoLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({ summary: 'Excluir centro de custo (soft delete)' })
  @ApiParam({ name: 'chave', description: 'chave do centro de custo' })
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
