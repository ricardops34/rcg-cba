import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { paginationQuerySchema } from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { EmailsEnviadosService } from './emails-enviados.service';

class EmailsDoClienteQueryDto extends createZodDto(paginationQuerySchema) {}

@ApiTags('emails-enviados')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('emails-enviados')
export class EmailsEnviadosController {
  constructor(private readonly service: EmailsEnviadosService) {}

  @ApiOperation({
    summary: 'E-mails enviados a um cliente, com a situação de cada um',
    description:
      'Aba E-mails da Posição de Cliente. O cliente precisa estar na carteira ' +
      'do usuário. Requer posicao-cliente.visualizar.',
  })
  @RequirePermission('posicao-cliente', 'visualizar')
  @Get('cliente/:clienteId')
  listarDoCliente(
    @Param('clienteId') clienteId: string,
    @Query() q: EmailsDoClienteQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listarDoCliente(
      user.empresaAtivaId,
      user,
      clienteId,
      q,
    );
  }
}
