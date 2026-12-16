import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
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
  INTEGRACAO_LOTE_RESULTADO_EXAMPLE,
  INTEGRACAO_PRODUTO_CREATE_EXAMPLE,
  INTEGRACAO_PRODUTO_EXAMPLE,
} from '@plataforma/contracts';
import { IntegracaoProdutosService } from './integracao-produtos.service';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import {
  IntegracaoPesoConfirmadoDto,
  IntegracaoPesoErroDto,
  IntegracaoProdutoCreateDto,
  IntegracaoProdutoLoteDto,
  IntegracaoProdutoQueryDto,
  IntegracaoProdutoUpdateDto,
} from './dto/integracao-produto.dto';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';

@ApiTags('produtos')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/produtos')
export class IntegracaoProdutosController {
  constructor(private readonly service: IntegracaoProdutosService) {}

  @ApiOperation({
    summary: 'Listar produtos',
    description: 'Paginado; filtra por ativo e busca por descrição.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoProdutoQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'Listar os pesos brutos pendentes de envio ao ERP',
    description:
      'Peso calculado do CT-e ou digitado na tela. `origem` = calculado só entra se o ERP ' +
      'estiver sem peso; digitado substitui. Guarde o `alteradoEm`: ele vai no PATCH.',
  })
  @ApiPaginationQuery()
  @Get('pesos/pendentes')
  pesosPendentes(
    @Query() query: PaginationQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.pesosPendentes(integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'Confirmar o peso bruto no ERP',
    description:
      '`pesoBruto` é o que ficou no ERP. 409 se o peso mudou depois da leitura ou já foi ' +
      'confirmado; 404 se o id não existir.',
  })
  @ApiParam({ name: 'id', description: 'id do item em .../pesos/pendentes' })
  @ApiBodyExample({ alteradoEm: '2026-12-16T18:22:35.000Z', pesoBruto: 5.4 })
  @Patch('pesos/pendentes/:id')
  confirmarPeso(
    @Param('id') id: string,
    @Body() dto: IntegracaoPesoConfirmadoDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.confirmarPeso(
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Devolver o erro do ERP ao gravar o peso bruto',
    description:
      'Sai da fila com o motivo, visível no produto, até o peso mudar.',
  })
  @ApiParam({ name: 'id', description: 'id do item em .../pesos/pendentes' })
  @ApiBodyExample({
    alteradoEm: '2026-12-16T18:22:35.000Z',
    mensagem: 'Campo obrigatório não preenchido',
  })
  @Patch('pesos/pendentes/:id/erro')
  erroDoPeso(
    @Param('id') id: string,
    @Body() dto: IntegracaoPesoErroDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.erroDoPeso(
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({ summary: 'Detalhar produto por chave' })
  @ApiParam({ name: 'codigo', description: 'chave do produto' })
  @ApiResponse({ status: 200, schema: { example: INTEGRACAO_PRODUTO_EXAMPLE } })
  @ApiResponse({ status: 404, description: 'Produto não encontrado' })
  @Get(':codigo')
  findOne(
    @Param('codigo') codigo: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, codigo);
  }

  @ApiOperation({
    summary: 'Criar produto',
    description:
      'categoriaChave/subCategoriaChave/armazemChave referenciam os respectivos cadastros ' +
      'pela chave (precisam já existir). Se armazemChave vier ausente, nulo ou vazio, ' +
      'a API usa o parâmetro ARMAZEM_PADRAO da empresa.',
  })
  @ApiBodyExample(INTEGRACAO_PRODUTO_CREATE_EXAMPLE)
  @ApiResponse({ status: 201, schema: { example: INTEGRACAO_PRODUTO_EXAMPLE } })
  @ApiResponse({
    status: 409,
    description: 'Já existe produto com essa chave',
  })
  @Post()
  create(
    @Body() dto: IntegracaoProdutoCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de produtos',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos. ' +
      'Produto sem armazemChave usa o parâmetro ARMAZEM_PADRAO da empresa. ' +
      'Responde 200 com o relatório: um item inválido não desfaz os que já ' +
      'passaram, e vem listado em "erros" com o índice no array enviado.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_PRODUTO_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @ApiResponse({
    status: 400,
    description: 'Lote vazio ou acima de 1.000 registros',
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoProdutoLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({
    summary: 'Atualizar produto',
    description: 'Atualização parcial.',
  })
  @ApiParam({ name: 'codigo', description: 'chave do produto' })
  @ApiResponse({ status: 200, schema: { example: INTEGRACAO_PRODUTO_EXAMPLE } })
  @ApiResponse({ status: 404, description: 'Produto não encontrado' })
  @Patch(':codigo')
  update(
    @Param('codigo') codigo: string,
    @Body() dto: IntegracaoProdutoUpdateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.update(
      integracao.empresaId,
      integracao.apiKeyId,
      codigo,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Excluir produto (soft delete idempotente)',
    description:
      'Se a chave já não existir, a operação também retorna sucesso.',
  })
  @ApiParam({ name: 'codigo', description: 'chave do produto' })
  @ApiResponse({ status: 200, description: 'Excluído' })
  @Delete(':codigo')
  remove(
    @Param('codigo') codigo: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.remove(
      integracao.empresaId,
      integracao.apiKeyId,
      codigo,
    );
  }
}
