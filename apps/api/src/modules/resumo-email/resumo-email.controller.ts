import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { ResumoEmailConfigService } from './resumo-email-config.service';
import { ResumoEmailEnvioService } from './resumo-email-envio.service';
import {
  ResumoEmailConfigDto,
  ResumoEmailExcluirDto,
  ResumoEmailHistoricoQueryDto,
  ResumoEmailPreviaQueryDto,
  ResumoEmailTesteDto,
} from './resumo-email.dto';

/**
 * Administração > Resumo por e-mail
 * (docs/planos/2026-12-03-resumo-por-email.md). Só administradores (rotina
 * `resumo-email`, como a de E-mail).
 */
@ApiTags('resumo-email')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('resumo-email')
export class ResumoEmailController {
  constructor(
    private readonly config: ResumoEmailConfigService,
    private readonly envio: ResumoEmailEnvioService,
  ) {}

  @ApiOperation({
    summary: 'Configuração, destinatários e próximos envios',
    description: 'Requer resumo-email.visualizar.',
  })
  @RequirePermission('resumo-email', 'visualizar')
  @Get()
  estado(@CurrentUser() user: AuthenticatedUser) {
    return this.envio.estado(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Salvar a configuração',
    description: 'Grava os parâmetros RESUMO_*. Requer resumo-email.editar.',
  })
  @RequirePermission('resumo-email', 'editar')
  @Put()
  async salvar(
    @Body() dto: ResumoEmailConfigDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.config.salvar(user.empresaAtivaId, dto, user.id);
    return this.envio.estado(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Prévia do resumo de uma pessoa',
    description: 'Monta o e-mail sem enviar. Requer resumo-email.visualizar.',
  })
  @RequirePermission('resumo-email', 'visualizar')
  @Get('previa')
  previa(
    @Query() q: ResumoEmailPreviaQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.envio.previa(
      user.empresaAtivaId,
      q.usuarioId,
      q.publico,
      q.tipo,
    );
  }

  @ApiOperation({
    summary: 'Enviar teste para mim',
    description:
      'Manda o resumo da pessoa escolhida para o e-mail de quem pede. ' +
      'Requer resumo-email.editar.',
  })
  @RequirePermission('resumo-email', 'editar')
  @Post('teste')
  teste(
    @Body() dto: ResumoEmailTesteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.envio.teste(
      user.empresaAtivaId,
      user,
      dto.usuarioId,
      dto.publico,
      dto.tipo,
    );
  }

  @ApiOperation({
    summary: 'Histórico de envios do período',
    description:
      'Sem período, os últimos 30 dias. Requer resumo-email.visualizar.',
  })
  @RequirePermission('resumo-email', 'visualizar')
  @Get('envios')
  historico(
    @Query() q: ResumoEmailHistoricoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.envio.historico(user.empresaAtivaId, q);
  }

  @ApiOperation({
    summary: 'Excluir linhas do histórico',
    description:
      'Os envios de hoje ficam (`ignorados`), menos os testes: é a linha que impede ' +
      'mandar o mesmo e-mail de novo. Requer resumo-email.editar, só do administrador.',
  })
  @RequirePermission('resumo-email', 'editar')
  @Post('envios/excluir')
  excluir(
    @Body() dto: ResumoEmailExcluirDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.envio.excluirHistorico(user.empresaAtivaId, dto.ids);
  }
}
