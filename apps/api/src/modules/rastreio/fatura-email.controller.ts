import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CaixaFaturasTeste } from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { FaturaEmailService } from './fatura-email.service';

@ApiTags('entregas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('entregas/caixa-faturas')
export class FaturaEmailController {
  constructor(private readonly service: FaturaEmailService) {}

  @ApiOperation({
    summary: 'Testar a caixa das faturas das transportadoras',
    description:
      'Usa o que está gravado nos parâmetros FRETE_EMAIL_*, mesmo com a leitura ' +
      'desligada. Só abre a caixa e lê as faturas do SSW: não baixa foto nem ' +
      'anexa. Requer parametros.editar.',
  })
  @RequirePermission('parametros', 'editar')
  @HttpCode(200)
  @Post('teste')
  teste(@CurrentUser() user: AuthenticatedUser): Promise<CaixaFaturasTeste> {
    return this.service.testar(user.empresaAtivaId);
  }
}
