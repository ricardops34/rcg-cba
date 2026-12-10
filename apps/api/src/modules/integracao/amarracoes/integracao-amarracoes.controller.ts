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
  INTEGRACAO_PRODUTO_CLIENTE_CREATE_EXAMPLE,
  INTEGRACAO_PRODUTO_FORNECEDOR_CREATE_EXAMPLE,
} from '@plataforma/contracts';
import { IntegracaoAmarracoesService } from './integracao-amarracoes.service';
import {
  IntegracaoAmarracaoConfirmadaDto,
  IntegracaoAmarracaoErroDto,
  IntegracaoAmarracaoQueryDto,
  IntegracaoProdutoClienteCreateDto,
  IntegracaoProdutoClienteLoteDto,
  IntegracaoProdutoFornecedorCreateDto,
  IntegracaoProdutoFornecedorLoteDto,
} from './dto/integracao-amarracoes.dto';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

// Amarração de produtos da Central de Notas (docs/planos/2026-12-10-central-de-notas.md).
// Sem PATCH de registro: o mapeador manda o registro inteiro. O PATCH que há é
// o da fila de pendentes (o ERP confirmando o que a tela mudou).
// As rotas `pendentes` vêm antes de `:chave` — senão o Nest casa "pendentes"
// como uma chave.

@ApiTags('produtos-fornecedor')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/produtos-fornecedor')
export class IntegracaoProdutosFornecedorController {
  constructor(private readonly service: IntegracaoAmarracoesService) {}

  @ApiOperation({
    summary:
      'Listar amarrações produto × fornecedor (SA5) pendentes de envio ao ERP',
    description:
      'Fila de envio: amarrações criadas ou alteradas na tela. `operacao` = incluir (sem ' +
      'chave) ou alterar. Código e loja do fornecedor e código do produto já vêm separados. ' +
      'Guarde o `alteradoEm`: ele vai no PATCH de confirmação ou de erro.',
  })
  @ApiPaginationQuery()
  @Get('pendentes')
  listarPendentes(
    @Query() query: PaginationQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.listarPendentes(
      'fornecedor',
      integracao.empresaId,
      query,
    );
  }

  @ApiOperation({
    summary: 'Confirmar que o ERP gravou a amarração',
    description:
      'Tira o item da fila e grava a chave do registro no ERP (A5_FILIAL-A5_FORNECE-A5_LOJA-A5_PRODUTO). Se a ' +
      'amarração mudou depois da leitura, 409 e o item segue pendente — leia de novo. 409 ' +
      'também quando já confirmada; 404 se o id não existir.',
  })
  @ApiParam({
    name: 'id',
    description: 'id do item (retornado no GET .../pendentes)',
  })
  @ApiBodyExample({
    alteradoEm: '2026-12-10T18:22:35.000Z',
    chave: INTEGRACAO_PRODUTO_FORNECEDOR_CREATE_EXAMPLE.chave,
  })
  @ApiResponse({ status: 404, description: 'Item não encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Já confirmada, ou a amarração mudou depois da leitura',
  })
  @Patch('pendentes/:id')
  confirmar(
    @Param('id') id: string,
    @Body() dto: IntegracaoAmarracaoConfirmadaDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.confirmar(
      'fornecedor',
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Devolver o erro do ERP ao gravar a amarração',
    description:
      'O item sai da fila com o motivo, visível na tela, até o usuário corrigir e salvar de novo.',
  })
  @ApiParam({
    name: 'id',
    description: 'id do item (retornado no GET .../pendentes)',
  })
  @ApiBodyExample({
    alteradoEm: '2026-12-10T18:22:35.000Z',
    mensagem: 'Produto bloqueado para uso',
  })
  @ApiResponse({ status: 404, description: 'Item não encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Já confirmada, ou mudou depois da leitura',
  })
  @Patch('pendentes/:id/erro')
  registrarErro(
    @Param('id') id: string,
    @Body() dto: IntegracaoAmarracaoErroDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.registrarErro(
      'fornecedor',
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Listar amarrações produto × fornecedor (SA5)',
    description:
      'Paginado; filtra por ativo e parceiroChave, e busca pelo código ou descrição no fornecedor.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoAmarracaoQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll('fornecedor', integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'Detalhar amarração produto × fornecedor (SA5) por chave',
  })
  @ApiParam({
    name: 'chave',
    description: 'A5_FILIAL-A5_FORNECE-A5_LOJA-A5_PRODUTO',
  })
  @ApiResponse({ status: 404, description: 'Amarração não encontrada' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne('fornecedor', integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar amarração produto × fornecedor (SA5)',
    description:
      'Upsert por chave: o ERP é a fonte da verdade. A amarração criada na tela com o mesmo ' +
      'fornecedor e produto é adotada (recebe a chave). Se ela ainda estiver pendente, só a ' +
      'chave é gravada — o que o usuário fez segue na fila.',
  })
  @ApiBodyExample(INTEGRACAO_PRODUTO_FORNECEDOR_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoProdutoFornecedorCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(
      'fornecedor',
      integracao.empresaId,
      integracao.apiKeyId,
      IntegracaoAmarracoesService.deFornecedor(dto),
    );
  }

  @ApiOperation({
    summary: 'Enviar lote de amarrações produto × fornecedor (SA5)',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_PRODUTO_FORNECEDOR_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoProdutoFornecedorLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      'fornecedor',
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
      IntegracaoAmarracoesService.deFornecedor,
    );
  }

  @ApiOperation({
    summary: 'Excluir amarração produto × fornecedor (SA5) (soft delete)',
  })
  @ApiParam({
    name: 'chave',
    description: 'A5_FILIAL-A5_FORNECE-A5_LOJA-A5_PRODUTO',
  })
  @Delete(':chave')
  remove(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.remove(
      'fornecedor',
      integracao.empresaId,
      integracao.apiKeyId,
      chave,
    );
  }
}

@ApiTags('produtos-cliente')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/produtos-cliente')
export class IntegracaoProdutosClienteController {
  constructor(private readonly service: IntegracaoAmarracoesService) {}

  @ApiOperation({
    summary:
      'Listar amarrações produto × cliente (SA7) pendentes de envio ao ERP',
    description:
      'Fila de envio: amarrações criadas ou alteradas na tela. `operacao` = incluir (sem ' +
      'chave) ou alterar. Código e loja do cliente e código do produto já vêm separados. ' +
      'Guarde o `alteradoEm`: ele vai no PATCH de confirmação ou de erro.',
  })
  @ApiPaginationQuery()
  @Get('pendentes')
  listarPendentes(
    @Query() query: PaginationQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.listarPendentes('cliente', integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'Confirmar que o ERP gravou a amarração',
    description:
      'Tira o item da fila e grava a chave do registro no ERP (A7_FILIAL-A7_CLIENTE-A7_LOJA-A7_PRODUTO). Se a ' +
      'amarração mudou depois da leitura, 409 e o item segue pendente — leia de novo. 409 ' +
      'também quando já confirmada; 404 se o id não existir.',
  })
  @ApiParam({
    name: 'id',
    description: 'id do item (retornado no GET .../pendentes)',
  })
  @ApiBodyExample({
    alteradoEm: '2026-12-10T18:22:35.000Z',
    chave: INTEGRACAO_PRODUTO_CLIENTE_CREATE_EXAMPLE.chave,
  })
  @ApiResponse({ status: 404, description: 'Item não encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Já confirmada, ou a amarração mudou depois da leitura',
  })
  @Patch('pendentes/:id')
  confirmar(
    @Param('id') id: string,
    @Body() dto: IntegracaoAmarracaoConfirmadaDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.confirmar(
      'cliente',
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Devolver o erro do ERP ao gravar a amarração',
    description:
      'O item sai da fila com o motivo, visível na tela, até o usuário corrigir e salvar de novo.',
  })
  @ApiParam({
    name: 'id',
    description: 'id do item (retornado no GET .../pendentes)',
  })
  @ApiBodyExample({
    alteradoEm: '2026-12-10T18:22:35.000Z',
    mensagem: 'Produto bloqueado para uso',
  })
  @ApiResponse({ status: 404, description: 'Item não encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Já confirmada, ou mudou depois da leitura',
  })
  @Patch('pendentes/:id/erro')
  registrarErro(
    @Param('id') id: string,
    @Body() dto: IntegracaoAmarracaoErroDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.registrarErro(
      'cliente',
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Listar amarrações produto × cliente (SA7)',
    description:
      'Paginado; filtra por ativo e parceiroChave, e busca pelo código ou descrição no cliente.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoAmarracaoQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll('cliente', integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'Detalhar amarração produto × cliente (SA7) por chave',
  })
  @ApiParam({
    name: 'chave',
    description: 'A7_FILIAL-A7_CLIENTE-A7_LOJA-A7_PRODUTO',
  })
  @ApiResponse({ status: 404, description: 'Amarração não encontrada' })
  @Get(':chave')
  findOne(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne('cliente', integracao.empresaId, chave);
  }

  @ApiOperation({
    summary: 'Criar amarração produto × cliente (SA7)',
    description:
      'Upsert por chave: o ERP é a fonte da verdade. A amarração criada na tela com o mesmo ' +
      'cliente e produto é adotada (recebe a chave). Se ela ainda estiver pendente, só a ' +
      'chave é gravada — o que o usuário fez segue na fila.',
  })
  @ApiBodyExample(INTEGRACAO_PRODUTO_CLIENTE_CREATE_EXAMPLE)
  @Post()
  create(
    @Body() dto: IntegracaoProdutoClienteCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(
      'cliente',
      integracao.empresaId,
      integracao.apiKeyId,
      IntegracaoAmarracoesService.deCliente(dto),
    );
  }

  @ApiOperation({
    summary: 'Enviar lote de amarrações produto × cliente (SA7)',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_PRODUTO_CLIENTE_CREATE_EXAMPLE] })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_LOTE_RESULTADO_EXAMPLE },
  })
  @Put()
  upsertLote(
    @Body() dto: IntegracaoProdutoClienteLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      'cliente',
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
      IntegracaoAmarracoesService.deCliente,
    );
  }

  @ApiOperation({
    summary: 'Excluir amarração produto × cliente (SA7) (soft delete)',
  })
  @ApiParam({
    name: 'chave',
    description: 'A7_FILIAL-A7_CLIENTE-A7_LOJA-A7_PRODUTO',
  })
  @Delete(':chave')
  remove(
    @Param('chave') chave: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.remove(
      'cliente',
      integracao.empresaId,
      integracao.apiKeyId,
      chave,
    );
  }
}
