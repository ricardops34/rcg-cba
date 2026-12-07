import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { LEAD_EXAMPLE } from '@plataforma/contracts';
import { LeadsService } from './leads.service';
import { LeadsSugestaoService } from './leads-sugestao.service';
import {
  LeadAnotacaoDto,
  LeadContatoRegistrarDto,
  LeadProximoPassoDefinirDto,
  LeadAtualizarDto,
  LeadDistribuirDto,
  LeadMapaQueryDto,
  LeadQueryDto,
} from './dto/lead.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import {
  MONTA_ORCAMENTO,
  RequirePermission,
} from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

/**
 * Leads captados pela IA no número institucional.
 *
 * O recorte é diferente do resto do sistema, e está documentado no service:
 * lead não tem carteira. Quem tem equipe vê a fila inteira porque distribuir é
 * o trabalho dele; quem não tem vê só o que lhe foi entregue.
 */
@ApiTags('leads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('leads')
export class LeadsController {
  constructor(
    private readonly service: LeadsService,
    private readonly sugestoes: LeadsSugestaoService,
  ) {}

  @ApiOperation({
    summary: 'Leads captados',
    description:
      'Quentes primeiro e, dentro de cada temperatura, os mais antigos antes — ' +
      'lead esfria esperando. Requer leads.visualizar.',
  })
  @ApiPaginationQuery()
  @ApiResponse({ status: 200, schema: { example: [LEAD_EXAMPLE] } })
  @RequirePermission('leads', 'visualizar')
  @Get()
  listar(@Query() query: LeadQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.listar(user.empresaAtivaId, user, query);
  }

  @ApiOperation({
    summary: 'Atender, direcionar ou descartar um lead',
    description:
      'Entregar a um vendedor tira o lead da fila (passa a "em atendimento") e ' +
      'avisa quem recebeu. `vendedorId: null` devolve o lead à fila da ' +
      'supervisão. Requer leads.editar.',
  })
  @ApiOperation({
    summary: 'O que o usuário pode fazer com leads',
    description:
      'Se distribui (supervisão: vê a fila e troca o dono) e qual é o vendedor ' +
      'dele (para "Assumir"). Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get('contexto')
  contexto(@CurrentUser() user: AuthenticatedUser) {
    return this.service.contexto(user.empresaAtivaId, user);
  }

  @ApiOperation({
    summary: 'Opções dos filtros de CNAE e município',
    description:
      'Só o que existe nos leads que o usuário vê, com a quantidade. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get('filtros')
  filtros(@CurrentUser() user: AuthenticatedUser) {
    return this.service.filtros(user.empresaAtivaId, user);
  }

  @ApiOperation({
    summary: 'Mapa de Leads',
    description:
      'Leads com coordenada, no recorte de quem vê (a supervisão vê todos; o ' +
      'vendedor, os dele). Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get('mapa')
  mapa(
    @Query() query: LeadMapaQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.mapa(user.empresaAtivaId, user, query);
  }

  @ApiOperation({
    summary: 'Distribuir leads em lote',
    description:
      'Entrega vários leads (área do mapa) a um vendedor, ou devolve à fila ' +
      '(`vendedorId: null`). Só a supervisão: a API recusa para quem não tem ' +
      'equipe. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post('distribuir')
  distribuir(
    @Body() dto: LeadDistribuirDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.distribuirEmLote(user.empresaAtivaId, user, dto);
  }

  @ApiOperation({
    summary: 'Ficha da empresa do lead (Receita)',
    description:
      'Dos dados já guardados no lead (coleta ou CNPJ informado): sócios, ' +
      'capital, regime, telefones, CNAEs. Não consulta a Receita. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get(':id/receita')
  receita(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.receita(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'O que oferecer ao lead',
    description:
      'Produtos que os clientes das mesmas atividades (CNAE) do lead compram: ' +
      'primeiro a principal, depois as secundárias. Calculado na hora, com o ' +
      'preço da tabela padrão da praça. Mesmo recorte da listagem. Requer ' +
      'leads.visualizar ou montar orçamento.',
  })
  @RequirePermission('leads', 'visualizar', ...MONTA_ORCAMENTO)
  @Get(':id/sugestao')
  sugestao(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.sugestoes.obter(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Buscar de novo a empresa na Receita',
    description:
      'Só quando pedido: a base é recarregada todo mês e a empresa pode ter ' +
      'mudado (sócios, telefone, situação). Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post(':id/atualizar-receita')
  atualizarReceita(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.atualizarReceita(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Histórico do lead',
    description:
      'Distribuição, quando o vendedor assumiu, atendimentos, dados completados… ' +
      'Mesmo recorte da listagem. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar')
  @Get(':id/eventos')
  eventos(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.eventos(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Assumir o lead recebido',
    description:
      'O vendedor dono marca que pegou o lead que a supervisão lhe entregou. ' +
      'Só o próprio dono. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post(':id/assumir')
  assumir(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.assumir(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Um lead',
    description: 'Mesmo recorte da listagem. Requer leads.visualizar.',
  })
  @RequirePermission('leads', 'visualizar', ...MONTA_ORCAMENTO)
  @Get(':id')
  obter(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.obter(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Registrar contato com o lead',
    description:
      'Tentativa de contato (canal e resultado): vira evidência no histórico, ' +
      'conta nas tentativas, avança a etapa e encerra o próximo passo atual ' +
      '(marca o seguinte, se vier). Quem distribui registra em qualquer lead, ' +
      'inclusive da fila; o vendedor, nos dele. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post(':id/contatos')
  registrarContato(
    @Param('id') id: string,
    @Body() dto: LeadContatoRegistrarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.registrarContato(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Próximo passo do lead',
    description:
      'Marca, troca ou limpa (proximoPasso: null) o próximo passo. Opcional; ' +
      'fica no histórico. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Put(':id/proximo-passo')
  definirProximoPasso(
    @Param('id') id: string,
    @Body() dto: LeadProximoPassoDefinirDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.definirProximoPasso(
      user.empresaAtivaId,
      user,
      id,
      dto.proximoPasso,
    );
  }

  @ApiOperation({
    summary: 'Anotar no lead',
    description: 'Texto livre na linha do tempo. Requer leads.editar.',
  })
  @RequirePermission('leads', 'editar')
  @Post(':id/anotacoes')
  anotar(
    @Param('id') id: string,
    @Body() dto: LeadAnotacaoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.anotar(user.empresaAtivaId, user, id, dto);
  }

  @RequirePermission('leads', 'editar')
  @Patch(':id')
  atualizar(
    @Param('id') id: string,
    @Body() dto: LeadAtualizarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.atualizar(user.empresaAtivaId, user, id, dto);
  }
}
