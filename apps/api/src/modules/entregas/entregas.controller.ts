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
import { createZodDto } from 'nestjs-zod';
import {
  entregasQuerySchema,
  fretesQuerySchema,
  transportadoraPrazoSchema,
  transportadoraQuerySchema,
} from '@plataforma/contracts';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { EntregasService } from './entregas.service';
import { FretesService } from './fretes.service';
import { TransportadorasService } from './transportadoras.service';

class EntregasQueryDto extends createZodDto(entregasQuerySchema) {}
class FretesQueryDto extends createZodDto(fretesQuerySchema) {}
class TransportadoraQueryDto extends createZodDto(transportadoraQuerySchema) {}
class TransportadoraPrazoDto extends createZodDto(transportadoraPrazoSchema) {}

@ApiTags('entregas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('entregas')
export class EntregasController {
  constructor(private readonly service: EntregasService) {}

  @ApiOperation({
    summary: 'Entregas por transportadora no período',
    description:
      'Notas de saída que vão por transportadora, da emissão à entrega, e o resumo de cada uma. Requer entregas.visualizar.',
  })
  @RequirePermission('entregas', 'visualizar')
  @Get()
  consultar(
    @Query() query: EntregasQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.consultar(user.empresaAtivaId, user, query);
  }
}

@ApiTags('fretes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('fretes')
export class FretesController {
  constructor(private readonly service: FretesService) {}

  @ApiOperation({
    summary: 'Fretes contratados no período',
    description:
      'CT-e pagos pela empresa, das vendas (padrão), das compras ou os dois (`papel`), por transportadora, cliente ou fornecedor e mês, e as notas de venda sem CT-e. Requer fretes.visualizar.',
  })
  @RequirePermission('fretes', 'visualizar')
  @Get()
  consultar(
    @Query() query: FretesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.consultar(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Dashboard de fretes das entregas de vendas',
    description:
      'As entregas por transportadora (atraso, ocorrência, prazo) e o custo do frete no período, da empresa inteira. Requer dashboard-fretes.visualizar.',
  })
  @RequirePermission('dashboard-fretes', 'visualizar')
  @Get('dashboard')
  dashboard(
    @Query() query: FretesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.dashboard(user.empresaAtivaId, query);
  }
}

@ApiTags('transportadoras')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('transportadoras')
export class TransportadorasController {
  constructor(private readonly service: TransportadorasService) {}

  @ApiOperation({
    summary: 'Listar transportadoras',
    description: 'Requer transportadoras.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('transportadoras', 'visualizar')
  @Get()
  listar(
    @Query() query: TransportadoraQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, query);
  }

  @ApiOperation({ summary: 'Detalhar transportadora' })
  @RequirePermission('transportadoras', 'visualizar')
  @Get(':id')
  detalhar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalhar(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Definir o prazo de entrega',
    description:
      'Dias corridos da emissão à entrega; nulo volta a usar o histórico. O resto do cadastro vem do ERP. Requer transportadoras.editar.',
  })
  @RequirePermission('transportadoras', 'editar')
  @Patch(':id/prazo')
  salvarPrazo(
    @Param('id') id: string,
    @Body() dto: TransportadoraPrazoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarPrazo(
      user.empresaAtivaId,
      user.id,
      id,
      dto.prazoEntregaDias,
    );
  }
}
