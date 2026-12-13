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
import { createZodDto } from 'nestjs-zod';
import {
  integracaoAmarracaoErroSchema,
  integracaoFornecedorConfirmadoSchema,
  INTEGRACAO_FORNECEDOR_CREATE_EXAMPLE,
  INTEGRACAO_FORNECEDOR_EXAMPLE,
  INTEGRACAO_LOTE_RESULTADO_EXAMPLE,
} from '@plataforma/contracts';
import { IntegracaoFornecedoresService } from './integracao-fornecedores.service';
import {
  IntegracaoFornecedorCreateDto,
  IntegracaoFornecedorLoteDto,
  IntegracaoFornecedorQueryDto,
  IntegracaoFornecedorUpdateDto,
} from './dto/integracao-fornecedor.dto';
import { ApiKeyGuard, type IntegracaoContext } from '../guards/api-key.guard';
import { CurrentIntegracao } from '../decorators/current-integracao.decorator';
import { ApiBodyExample } from '../../../common/decorators/api-body-example.decorator';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import { ApiIntegracaoAuthResponses } from '../common/api-integracao-responses.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

class IntegracaoFornecedorConfirmadoDto extends createZodDto(
  integracaoFornecedorConfirmadoSchema,
) {}
class IntegracaoFornecedorErroDto extends createZodDto(
  integracaoAmarracaoErroSchema,
) {}

@ApiTags('fornecedores')
@ApiSecurity('apiKey')
@ApiIntegracaoAuthResponses()
@Throttle({ default: { limit: 60, ttl: 60_000 } })
@UseGuards(ApiKeyGuard)
@Controller('integracao/fornecedores')
export class IntegracaoFornecedoresController {
  constructor(private readonly service: IntegracaoFornecedoresService) {}

  @ApiOperation({
    summary: 'Listar fornecedores',
    description:
      'Paginado; filtra por ativo e busca por razão social ou CNPJ/CPF.',
  })
  @ApiPaginationQuery()
  @Get()
  findAll(
    @Query() query: IntegracaoFornecedorQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findAll(integracao.empresaId, query);
  }

  // Fila de envio (Central de Notas, 12/12/2026). Declarada antes de
  // GET :codigo, senão o Nest casa "pendentes" como um código.
  @ApiOperation({
    summary:
      'Listar fornecedores cadastrados na Central de Notas, pendentes de envio ao ERP',
    description:
      'Fornecedores cadastrados pela plataforma a partir do XML do documento recebido. O ERP ' +
      'inclui na SA2 com código e loja gerados lá e confirma com a chave. `codigoMunicipio` é o ' +
      'IBGE com 7 dígitos. Guarde o `alteradoEm`: ele vai no PATCH de confirmação ou de erro.',
  })
  @ApiPaginationQuery()
  @Get('pendentes')
  listarPendentes(
    @Query() query: PaginationQueryDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.listarPendentes(integracao.empresaId, query);
  }

  @ApiOperation({
    summary: 'Confirmar que o ERP incluiu o fornecedor',
    description:
      'Grava a chave (A2_FILIAL-A2_COD-A2_LOJA) e o codigoErp (código + loja). Repetir com a ' +
      'mesma chave é sucesso. 409 se o fornecedor mudou depois da leitura; 404 se o id não existir.',
  })
  @ApiParam({
    name: 'id',
    description: 'id do item (retornado no GET .../pendentes)',
  })
  @ApiBodyExample({
    alteradoEm: '2026-12-12T18:22:35.000Z',
    chave: '-000123-01',
    codigoErp: '00012301',
  })
  @ApiResponse({ status: 404, description: 'Fornecedor não encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Já confirmado, ou mudou depois da leitura',
  })
  @Patch('pendentes/:id')
  confirmarPendente(
    @Param('id') id: string,
    @Body() dto: IntegracaoFornecedorConfirmadoDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.confirmar(
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Devolver o erro do ERP ao incluir o fornecedor',
    description:
      'O fornecedor sai da fila com o motivo, visível na Central de Notas, até alguém reenviar.',
  })
  @ApiParam({
    name: 'id',
    description: 'id do item (retornado no GET .../pendentes)',
  })
  @ApiBodyExample({
    alteradoEm: '2026-12-12T18:22:35.000Z',
    mensagem: 'A2_NATUREZ: campo obrigatório',
  })
  @ApiResponse({ status: 404, description: 'Fornecedor não encontrado' })
  @ApiResponse({
    status: 409,
    description: 'Não está aguardando o ERP, ou mudou depois da leitura',
  })
  @Patch('pendentes/:id/erro')
  registrarErroPendente(
    @Param('id') id: string,
    @Body() dto: IntegracaoFornecedorErroDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.registrarErro(
      integracao.empresaId,
      integracao.apiKeyId,
      id,
      dto,
    );
  }

  @ApiOperation({ summary: 'Detalhar fornecedor por chave' })
  @ApiParam({ name: 'codigo', description: 'chave do fornecedor' })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_FORNECEDOR_EXAMPLE },
  })
  @ApiResponse({ status: 404, description: 'Fornecedor não encontrado' })
  @Get(':codigo')
  findOne(
    @Param('codigo') codigo: string,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.findOne(integracao.empresaId, codigo);
  }

  @ApiOperation({
    summary: 'Criar fornecedor',
    description:
      'Upsert por chave. Carregue os fornecedores **antes** das notas de ' +
      'entrada: o fornecedorChave da nota aponta para cá e o registro precisa ' +
      'já existir.',
  })
  @ApiBodyExample(INTEGRACAO_FORNECEDOR_CREATE_EXAMPLE)
  @ApiResponse({
    status: 201,
    schema: { example: INTEGRACAO_FORNECEDOR_EXAMPLE },
  })
  @Post()
  create(
    @Body() dto: IntegracaoFornecedorCreateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.create(integracao.empresaId, integracao.apiKeyId, dto);
  }

  @ApiOperation({
    summary: 'Enviar lote de fornecedores',
    description:
      'Upsert em lote por chave (máx. 1.000 por chamada). Um registro com ' +
      '"excluido": true é excluído (soft delete) e dispensa os demais campos. ' +
      'Responde 200 com o relatório: um item inválido não desfaz os que já ' +
      'passaram, e vem listado em "erros" com o índice no array enviado.',
  })
  @ApiBodyExample({ registros: [INTEGRACAO_FORNECEDOR_CREATE_EXAMPLE] })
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
    @Body() dto: IntegracaoFornecedorLoteDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.upsertLote(
      integracao.empresaId,
      integracao.apiKeyId,
      dto.registros,
    );
  }

  @ApiOperation({
    summary: 'Atualizar fornecedor',
    description: 'Atualização parcial.',
  })
  @ApiParam({ name: 'codigo', description: 'chave do fornecedor' })
  @ApiResponse({
    status: 200,
    schema: { example: INTEGRACAO_FORNECEDOR_EXAMPLE },
  })
  @ApiResponse({ status: 404, description: 'Fornecedor não encontrado' })
  @Patch(':codigo')
  update(
    @Param('codigo') codigo: string,
    @Body() dto: IntegracaoFornecedorUpdateDto,
    @CurrentIntegracao() integracao: IntegracaoContext,
  ) {
    return this.service.update(
      integracao.empresaId,
      integracao.apiKeyId,
      codigo,
      dto,
    );
  }

  @ApiOperation({ summary: 'Excluir fornecedor (soft delete)' })
  @ApiParam({ name: 'codigo', description: 'chave do fornecedor' })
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
