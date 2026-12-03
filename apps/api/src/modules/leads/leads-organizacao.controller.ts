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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { LeadsOrganizacaoService } from './leads-organizacao.service';
import { LeadsCadenciasService } from './leads-cadencias.service';
import { LeadsRelatoriosService } from './leads-relatorios.service';
import {
  LeadRelatorioQueryDto,
  LeadCadenciaAplicarDto,
  LeadCadenciaLoteDto,
  LeadCadenciaSalvarDto,
  LeadCriarDto,
  LeadEtiquetaSalvarDto,
  LeadEtiquetasDefinirDto,
  LeadMesclarDto,
  LeadPessoaSalvarDto,
  LeadVisaoSalvarDto,
} from './dto/lead.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

/**
 * Organização dos leads (Fase 2 de docs/planos/2026-12-03-trabalhar-o-lead.md):
 * etiquetas, pessoas de contato, visões salvas, duplicados, mesclagem e
 * cadastro manual. Registrado **antes** do `LeadsController`, para
 * `leads/etiquetas` e `leads/visoes` não caírem em `leads/:id`.
 */
@ApiTags('leads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('leads')
export class LeadsOrganizacaoController {
  constructor(
    private readonly service: LeadsOrganizacaoService,
    private readonly cadencias: LeadsCadenciasService,
    private readonly relatorios: LeadsRelatoriosService,
  ) {}

  @ApiOperation({
    summary: 'Relatórios gerenciais de leads',
    description:
      'Equipe, funil, tempo por etapa, origem, motivos de perda, velocidade × ' +
      'conversão, municípios, evolução e orçamentos. Só supervisores e ' +
      'gerentes: requer leads-relatorios.visualizar **e** que o usuário ' +
      'distribua (equipe abaixo ou sem limite de carteira).',
  })
  @RequirePermission('leads-relatorios', 'visualizar')
  @Get('relatorios')
  relatorio(
    @Query() query: LeadRelatorioQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.relatorios.relatorio(user.empresaAtivaId, user, query);
  }

  @ApiOperation({
    summary: 'Cadências de lead',
    description:
      'Sequências de passos (dia e o quê) com a quantidade de leads em ' +
      'andamento. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get('cadencias')
  listarCadencias(@CurrentUser() user: AuthenticatedUser) {
    return this.cadencias.listar(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Nova cadência',
    description: 'Só quem distribui (supervisão). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post('cadencias')
  criarCadencia(
    @Body() dto: LeadCadenciaSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.cadencias.salvar(user.empresaAtivaId, user, null, dto);
  }

  @ApiOperation({
    summary: 'Aplicar cadência em lote',
    description:
      'Nos leads abertos selecionados. Só quem distribui. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post('cadencias/lote')
  aplicarCadenciaLote(
    @Body() dto: LeadCadenciaLoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.cadencias.aplicarEmLote(
      user.empresaAtivaId,
      user,
      dto.leadIds,
      dto.cadenciaId,
    );
  }

  @ApiOperation({
    summary: 'Alterar cadência',
    description: 'Só quem distribui (supervisão). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Patch('cadencias/:cadenciaId')
  alterarCadencia(
    @Param('cadenciaId') cadenciaId: string,
    @Body() dto: LeadCadenciaSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.cadencias.salvar(user.empresaAtivaId, user, cadenciaId, dto);
  }

  @ApiOperation({
    summary: 'Excluir cadência',
    description:
      'Os leads em andamento ficam sem cadência. Só quem distribui. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Delete('cadencias/:cadenciaId')
  excluirCadencia(
    @Param('cadenciaId') cadenciaId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.cadencias.excluir(user.empresaAtivaId, user, cadenciaId);
  }

  @ApiOperation({
    summary: 'Cadência do lead',
    description:
      'Aplica a cadência (marca o primeiro passo) ou retira (cadenciaId: null). ' +
      'Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Put(':id/cadencia')
  aplicarCadencia(
    @Param('id') id: string,
    @Body() dto: LeadCadenciaAplicarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.cadencias.aplicar(
      user.empresaAtivaId,
      user,
      id,
      dto.cadenciaId,
    );
  }

  @ApiOperation({
    summary: 'Cadastrar lead à mão',
    description:
      'Origem "manual". O vendedor que cadastra fica como dono; quem distribui ' +
      'escolhe o vendedor ou deixa na fila. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post()
  criar(@Body() dto: LeadCriarDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.criar(user.empresaAtivaId, user, dto);
  }

  @ApiOperation({
    summary: 'Etiquetas de lead',
    description:
      'Todas da empresa, com a quantidade de leads. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get('etiquetas')
  etiquetas(@CurrentUser() user: AuthenticatedUser) {
    return this.service.etiquetas(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Nova etiqueta',
    description: 'Só quem distribui (supervisão). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post('etiquetas')
  criarEtiqueta(
    @Body() dto: LeadEtiquetaSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarEtiqueta(user.empresaAtivaId, user, null, dto);
  }

  @ApiOperation({
    summary: 'Alterar etiqueta',
    description: 'Só quem distribui (supervisão). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Patch('etiquetas/:etiquetaId')
  alterarEtiqueta(
    @Param('etiquetaId') etiquetaId: string,
    @Body() dto: LeadEtiquetaSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarEtiqueta(
      user.empresaAtivaId,
      user,
      etiquetaId,
      dto,
    );
  }

  @ApiOperation({
    summary: 'Excluir etiqueta',
    description:
      'Sai de todos os leads. Só quem distribui (supervisão). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Delete('etiquetas/:etiquetaId')
  excluirEtiqueta(
    @Param('etiquetaId') etiquetaId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.excluirEtiqueta(user.empresaAtivaId, user, etiquetaId);
  }

  @ApiOperation({
    summary: 'Minhas visões salvas',
    description: 'Filtros com nome da tela de Leads, do próprio usuário.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get('visoes')
  visoes(@CurrentUser() user: AuthenticatedUser) {
    return this.service.visoes(user.empresaAtivaId, user);
  }

  @ApiOperation({
    summary: 'Salvar visão',
    description: 'Mesmo nome regrava. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Post('visoes')
  salvarVisao(
    @Body() dto: LeadVisaoSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarVisao(user.empresaAtivaId, user, dto);
  }

  @RequirePermission('leads', 'visualizar')
  @Delete('visoes/:visaoId')
  excluirVisao(
    @Param('visaoId') visaoId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.excluirVisao(user.empresaAtivaId, user, visaoId);
  }

  @ApiOperation({
    summary: 'Etiquetas do lead',
    description: 'Troca pelas informadas (só ativas). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Put(':id/etiquetas')
  definirEtiquetas(
    @Param('id') id: string,
    @Body() dto: LeadEtiquetasDefinirDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.definirEtiquetas(
      user.empresaAtivaId,
      user,
      id,
      dto.etiquetaIds,
    );
  }

  @ApiOperation({
    summary: 'Pessoas de contato do lead',
    description:
      'Viram contatos do cliente na conversão. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get(':id/pessoas')
  pessoas(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.pessoas(user.empresaAtivaId, user, id);
  }

  @RequirePermission('leads', 'editar')
  @Post(':id/pessoas')
  incluirPessoa(
    @Param('id') id: string,
    @Body() dto: LeadPessoaSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarPessoa(user.empresaAtivaId, user, id, null, dto);
  }

  @RequirePermission('leads', 'editar')
  @Patch(':id/pessoas/:pessoaId')
  alterarPessoa(
    @Param('id') id: string,
    @Param('pessoaId') pessoaId: string,
    @Body() dto: LeadPessoaSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarPessoa(
      user.empresaAtivaId,
      user,
      id,
      pessoaId,
      dto,
    );
  }

  @RequirePermission('leads', 'editar')
  @Delete(':id/pessoas/:pessoaId')
  excluirPessoa(
    @Param('id') id: string,
    @Param('pessoaId') pessoaId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.excluirPessoa(user.empresaAtivaId, user, id, pessoaId);
  }

  @ApiOperation({
    summary: 'Possíveis duplicados',
    description:
      'Leads e clientes com o mesmo telefone ou CNPJ. O que o usuário não vê ' +
      'entra só na contagem. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get(':id/duplicados')
  duplicados(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.duplicados(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Mesclar duplicado neste lead',
    description:
      'Traz histórico, pessoas, etiquetas, atividades e orçamentos do outro ' +
      'lead, copia o que falta e o encerra como duplicado. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post(':id/mesclar')
  mesclar(
    @Param('id') id: string,
    @Body() dto: LeadMesclarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.mesclar(user.empresaAtivaId, user, id, dto.origemId);
  }
}
