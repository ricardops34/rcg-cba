import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CondicoesPagamentoService } from './condicoes-pagamento.service';
import {
  CondicaoPagamentoQueryDto,
  CondicaoPagamentoUpdateDto,
} from './dto/condicao-pagamento.dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../../common/decorators/current-user.decorator';

// Condições de pagamento entram pelo import (e no futuro pela API externa de
// manutenção). Daqui só se edita a marcação da plataforma (usadoOrcamento).
@ApiTags('condicoes-pagamento')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('condicoes-pagamento')
export class CondicoesPagamentoController {
  constructor(private readonly service: CondicoesPagamentoService) {}

  @ApiOperation({
    summary: 'Listar condições de pagamento',
    description:
      'Condições de pagamento da empresa ativa. Busca por descrição ou código ERP. ' +
      'Requer condicoes-pagamento.visualizar, orcamentos.cadastrar ou orcamentos.editar.',
  })
  @ApiPaginationQuery()
  // O seletor do orçamento lista daqui: quem monta orçamento precisa enxergar
  // as condições sem depender da permissão do cadastro — antes dependia, e o
  // seletor ficava só com "Sem condição" + a do cliente para o perfil que não a
  // tinha (reportado pelo usuário em 19/11 e de novo em 01/12/2026). Só leitura;
  // editar a marcação segue exigindo condicoes-pagamento.editar.
  @RequirePermission(
    'condicoes-pagamento',
    'visualizar',
    ['orcamentos', 'cadastrar'],
    ['orcamentos', 'editar'],
  )
  @Get()
  findAll(
    @Query() query: CondicaoPagamentoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.findAll(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Detalhar condição de pagamento',
    description: 'Requer condicoes-pagamento.visualizar.',
  })
  @RequirePermission('condicoes-pagamento', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Habilitar/desabilitar a condição no orçamento',
    description:
      'Só a marcação da plataforma se edita — o resto vem do import. `usadoOrcamento` ' +
      'escolhe as condições que aparecem para escolha no orçamento. Requer ' +
      'condicoes-pagamento.editar.',
  })
  @RequirePermission('condicoes-pagamento', 'editar')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: CondicaoPagamentoUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.update(user.empresaAtivaId, user, id, dto);
  }
}
