import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { oportunidadesCarteiraQuerySchema } from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { OportunidadesCarteiraService } from './oportunidades-carteira.service';

class OportunidadesCarteiraQueryDto extends createZodDto(
  oportunidadesCarteiraQuerySchema,
) {}

@ApiTags('oportunidades-carteira')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('oportunidades-carteira')
export class OportunidadesCarteiraController {
  constructor(private readonly service: OportunidadesCarteiraService) {}

  @ApiOperation({
    summary:
      'Clientes com chance de compra, em risco de perda ou com comodato sem venda',
    description:
      'A lista que o resumo por e-mail só conta (LGPD). Recorte pela carteira ' +
      '(hierarquia de Vendedores). Requer oportunidades-carteira.visualizar.',
  })
  @RequirePermission('oportunidades-carteira', 'visualizar')
  @Get()
  listar(
    @Query() q: OportunidadesCarteiraQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, user, q);
  }
}
