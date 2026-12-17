import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  freteCotarSchema,
  notaColetaSchema,
  notaEnviarTransportadoraSchema,
  transportadoraIntegracaoUpdateSchema,
} from '@plataforma/contracts';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { TransportadoraIntegracaoService } from './integracao.service';

class IntegracaoUpdateDto extends createZodDto(
  transportadoraIntegracaoUpdateSchema,
) {}
class FreteCotarDto extends createZodDto(freteCotarSchema) {}
class NotaColetaDto extends createZodDto(notaColetaSchema) {}
class NotaEnviarDto extends createZodDto(notaEnviarTransportadoraSchema) {}

@ApiTags('transportadoras')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class TransportadoraIntegracaoController {
  constructor(private readonly service: TransportadoraIntegracaoService) {}

  // Editar, e não visualizar: a resposta traz o endereço secreto.
  @ApiOperation({
    summary: 'Integração com a transportadora',
    description:
      'O que está ligado, os endereços de recebimento e o último recebimento. Nunca traz senha. Requer transportadoras.editar.',
  })
  @RequirePermission('transportadoras', 'editar')
  @Get('transportadoras/:id/integracao')
  obter(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.obter(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Salvar a integração',
    description:
      'Senha ausente mantém a gravada; vazia apaga. Requer transportadoras.editar.',
  })
  @RequirePermission('transportadoras', 'editar')
  @Put('transportadoras/:id/integracao')
  salvar(
    @Param('id') id: string,
    @Body() dto: IntegracaoUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvar(user.empresaAtivaId, user.id, id, dto);
  }

  @ApiOperation({
    summary: 'Trocar o endereço de recebimento',
    description: 'O anterior para de funcionar. Requer transportadoras.editar.',
  })
  @RequirePermission('transportadoras', 'editar')
  @Post('transportadoras/:id/integracao/endereco')
  @HttpCode(200)
  trocarEndereco(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.trocarEndereco(user.empresaAtivaId, user.id, id);
  }

  @ApiOperation({
    summary: 'Dados para cotar o frete do orçamento',
    description: 'Requer orcamentos.visualizar.',
  })
  @RequirePermission('orcamentos', 'visualizar')
  @Get('orcamentos/:id/frete')
  frete(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.frete(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Cotar o frete do orçamento',
    description:
      'Consulta as transportadoras com a cotação ligada. Não grava nada. Requer orcamentos.visualizar.',
  })
  @RequirePermission('orcamentos', 'visualizar')
  @Post('orcamentos/:id/frete')
  @HttpCode(200)
  cotar(
    @Param('id') id: string,
    @Body() dto: FreteCotarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.cotar(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Coleta e envio da nota: o que a transportadora dela permite',
    description: 'Requer notas-saida.visualizar.',
  })
  @RequirePermission('notas-saida', 'visualizar')
  @Get('notas-saida/:id/transportadora')
  daNota(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.transportadoraDaNota(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Pedir a coleta da nota',
    description: 'Requer transportadoras.editar.',
  })
  @RequirePermission('transportadoras', 'editar')
  @Post('notas-saida/:id/transportadora/coleta')
  @HttpCode(200)
  coleta(
    @Param('id') id: string,
    @Body() dto: NotaColetaDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.coleta(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Enviar a nota à transportadora',
    description: 'Requer transportadoras.editar.',
  })
  @RequirePermission('transportadoras', 'editar')
  @Post('notas-saida/:id/transportadora/envio')
  @HttpCode(200)
  enviar(
    @Param('id') id: string,
    @Body() dto: NotaEnviarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.enviar(user.empresaAtivaId, user, id, dto);
  }
}
