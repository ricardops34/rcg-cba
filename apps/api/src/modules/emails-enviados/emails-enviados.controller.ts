import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { emailEnviadoQuerySchema } from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { EmailsEnviadosService } from './emails-enviados.service';

class EmailEnviadoQueryDto extends createZodDto(emailEnviadoQuerySchema) {}

@ApiTags('emails-enviados')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('emails-enviados')
export class EmailsEnviadosController {
  constructor(private readonly service: EmailsEnviadosService) {}

  @ApiOperation({
    summary: 'E-mails enviados a clientes e à equipe, com a situação do envio',
    description:
      'Recorte pela hierarquia de Vendedores. Requer emails-enviados.visualizar.',
  })
  @RequirePermission('emails-enviados', 'visualizar')
  @Get()
  listar(
    @Query() q: EmailEnviadoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, user, q);
  }
}
