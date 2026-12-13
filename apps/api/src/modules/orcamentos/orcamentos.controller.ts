import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiProduces, ApiQuery } from '@nestjs/swagger';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { OrcamentosService } from './orcamentos.service';
import {
  OrcamentoAutorizarDescontoDto,
  OrcamentoCreateDto,
  OrcamentoQueryDto,
  OrcamentoUpdateDto,
} from './dto/orcamento.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('orcamentos')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('orcamentos')
export class OrcamentosController {
  constructor(private readonly service: OrcamentosService) {}

  // Declarado antes de GET :id, senão o Nest casa "preco-produto" como :id.
  @ApiOperation({
    summary: 'Preço de um produto pra um cliente',
    description:
      'vlrTabela vem da Tabela de Preço vinculada ao cliente; ultimoPreco do produto é ' +
      'retornado como referência quando não há preço de tabela. Alimenta o pré-preenchimento ' +
      'do form de orçamento. Requer orcamentos.visualizar.',
  })
  @ApiQuery({ name: 'clienteId', required: false })
  @ApiQuery({ name: 'municipio', required: false })
  @ApiQuery({ name: 'uf', required: false })
  @ApiQuery({ name: 'produtoId', required: true })
  @ApiQuery({ name: 'tabelaPrecoId', required: false })
  @RequirePermission('orcamentos', 'visualizar')
  @Get('preco-produto')
  precoProduto(
    @Query('clienteId') clienteId: string | undefined,
    @Query('produtoId') produtoId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('tabelaPrecoId') tabelaPrecoId?: string,
    // Praça do interessado, no orçamento para quem ainda não é cliente.
    @Query('municipio') municipio?: string,
    @Query('uf') uf?: string,
  ) {
    return this.service.precoProduto(
      user.empresaAtivaId,
      user,
      clienteId || null,
      produtoId,
      tabelaPrecoId || undefined,
      { municipio, uf },
    );
  }

  @ApiOperation({
    summary: 'Tabela de preços do cliente para o orçamento',
    description:
      'Devolve a tabela com que o orçamento começa (a do cadastro do cliente) e podeAlterar, ' +
      'que vem do parâmetro ORCAMENTO_ALTERA_TABELA_PRECO. Requer orcamentos.visualizar.',
  })
  @ApiQuery({ name: 'clienteId', required: false })
  @ApiQuery({ name: 'municipio', required: false })
  @ApiQuery({ name: 'uf', required: false })
  @RequirePermission('orcamentos', 'visualizar')
  @Get('tabela-preco-cliente')
  tabelaPrecoCliente(
    @Query('clienteId') clienteId: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Query('municipio') municipio?: string,
    @Query('uf') uf?: string,
  ) {
    return this.service.tabelaPrecoDoCliente(
      user.empresaAtivaId,
      user,
      clienteId || null,
      { municipio, uf },
    );
  }

  @ApiOperation({
    summary: 'Listar orçamentos',
    description:
      'Propostas comerciais (cabeçalho + itens), restritas ao escopo hierárquico do usuário ' +
      'logado. Busca por título, filtra por status, cliente, oportunidade, vendedor e ativo. ' +
      'Requer orcamentos.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('orcamentos', 'visualizar')
  @Get()
  findAll(@Query() query: OrcamentoQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findAll(user.empresaAtivaId, user, query);
  }

  @ApiOperation({ summary: 'Detalhar orçamento', description: 'Requer orcamentos.visualizar.' })
  @RequirePermission('orcamentos', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Cadastrar orçamento',
    description:
      'Cria o orçamento junto com os itens. O preço unitário de cada item é informado pelo ' +
      'vendedor (pré-preenchido no front a partir da Tabela de Preço do cliente); o server ' +
      'recalcula vlrTabela/desconto/total a partir da mesma tabela. Requer orcamentos.cadastrar.',
  })
  @RequirePermission('orcamentos', 'cadastrar')
  @Post()
  create(@Body() dto: OrcamentoCreateDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.create(user.empresaAtivaId, user, dto);
  }

  @ApiOperation({
    summary: 'Editar orçamento',
    description:
      'Quando "itens" é enviado, substitui o conjunto inteiro de itens e recalcula o total. ' +
      'Orçamento com status "aprovado" não pode mais ser alterado (409). Requer orcamentos.editar.',
  })
  @RequirePermission('orcamentos', 'editar')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: OrcamentoUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.update(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Excluir orçamento (soft delete)',
    description: 'Requer orcamentos.excluir.',
  })
  @RequirePermission('orcamentos', 'excluir')
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remove(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Reabrir orçamento recusado pelo ERP',
    description:
      'Orçamento efetivado que o ERP recusou (Erro de integração), sem pedido gerado, volta a ' +
      'rascunho para o vendedor corrigir e efetivar de novo. Desfaz a decisão do cliente e ' +
      'registra o motivo do ERP no histórico. 409 em qualquer outra situação. Requer orcamentos.editar.',
  })
  @RequirePermission('orcamentos', 'editar')
  @Post(':id/reabrir')
  reabrir(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.reabrirAposErroErp(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Solicitar autorização de desconto',
    description:
      'Primeira etapa da liberação de um orçamento com item cujo desconto alcançou ou passou o ' +
      '"% Desc Máximo" da regra: registra a solicitação e abre uma Atividade pendente na agenda ' +
      'do supervisor (ou gerente) do vendedor. Recusa com 409 se não houver item nessa situação, ' +
      'ou se o desconto já estiver autorizado. Exige a justificativa do vendedor. Requer orcamentos.editar.',
  })
  @RequirePermission('orcamentos', 'editar')
  @Post(':id/solicitar-autorizacao-desconto')
  solicitarAutorizacaoDesconto(
    @Param('id') id: string,
    @Body() dto: OrcamentoAutorizarDescontoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.solicitarAutorizacaoDesconto(
      user.empresaAtivaId,
      user,
      id,
      dto.justificativa,
    );
  }

  @ApiOperation({
    summary: 'Autorizar o desconto do orçamento',
    description:
      'Segunda etapa: libera a proposta em PDF e a efetivação (status aprovado) do orçamento, ' +
      'conclui a pendência aberta na solicitação e registra o evento no histórico. A autorização ' +
      'vale para os itens como estão — alterá-los derruba a liberação. Exige justificativa. Requer orcamentos.aprovar.',
  })
  @RequirePermission('orcamentos', 'aprovar')
  @Post(':id/autorizar-desconto')
  autorizarDesconto(
    @Param('id') id: string,
    @Body() dto: OrcamentoAutorizarDescontoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.autorizarDesconto(
      user.empresaAtivaId,
      user,
      id,
      dto.justificativa,
    );
  }

  @ApiOperation({
    summary: 'Recusar o desconto do orçamento',
    description:
      'Recusa o desconto acima do máximo, com ou sem pedido do vendedor: grava o motivo ' +
      '(obrigatório), desfaz o pedido se houver, conclui a pendência da agenda e avisa o ' +
      'vendedor no sino. Requer orcamentos.aprovar.',
  })
  @RequirePermission('orcamentos', 'aprovar')
  @Post(':id/recusar-desconto')
  recusarDesconto(
    @Param('id') id: string,
    @Body() dto: OrcamentoAutorizarDescontoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.recusarDesconto(
      user.empresaAtivaId,
      user,
      id,
      dto.justificativa,
    );
  }

  @ApiOperation({
    summary: 'Histórico completo do orçamento',
    description:
      'Tudo o que aconteceu com o orçamento, do mais recente ao mais antigo: cadastro, ' +
      'alterações (com os campos alterados), PDF, envio, link, decisão, autorização de ' +
      'desconto e retornos — com quem fez e quando. Requer orcamentos.visualizar.',
  })
  @RequirePermission('orcamentos', 'visualizar')
  @Get(':id/historico')
  historico(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.historico(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Entrega das notas do orçamento',
    description:
      'Quem entrega cada nota do pedido (própria, retirada ou transportadora) e, quando é ' +
      'transportadora, a situação e a linha do tempo. `acompanhar` diz se a trilha aparece ' +
      '(rastreio ligado e entrega não própria). Requer orcamentos.visualizar.',
  })
  @RequirePermission('orcamentos', 'visualizar')
  @Get(':id/entregas')
  entregas(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.entregas(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Histórico da autorização de desconto',
    description:
      'Cada pedido, liberação e recusa de desconto do orçamento, em ordem: quem fez, quando e ' +
      'a justificativa. Requer orcamentos.visualizar.',
  })
  @RequirePermission('orcamentos', 'visualizar')
  @Get(':id/historico-desconto')
  historicoDesconto(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.historicoDesconto(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Baixar a proposta comercial em PDF',
    description:
      'Monta o arquivo no servidor e registra a emissão no histórico do orçamento/cliente. ' +
      'Recusa com 409 quando há desconto igual ou acima do máximo da regra sem autorização — a ' +
      'mesma trava que a tela aplica no botão. É a mesma proposta que o envio pelo WhatsApp ' +
      'anexa na conversa. Requer orcamentos.visualizar.',
  })
  @ApiProduces('application/pdf')
  @RequirePermission('orcamentos', 'visualizar')
  @Get(':id/pdf')
  async pdf(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { conteudo, nomeArquivo } = await this.service.gerarPdf(
      user.empresaAtivaId,
      { tipo: 'usuario', user },
      id,
    );
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${nomeArquivo}"`,
      'Content-Length': String(conteudo.length),
    });
    return new StreamableFile(conteudo);
  }
}
