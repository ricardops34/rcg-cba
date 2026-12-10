import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  cadastroFiscalQuerySchema,
  tesQuerySchema,
} from '@plataforma/contracts';
import { CadastrosFiscaisService } from './cadastros-fiscais.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

class TesQueryDto extends createZodDto(tesQuerySchema) {}
class CadastroFiscalQueryDto extends createZodDto(cadastroFiscalQuerySchema) {}

// Espelhos do ERP (consulta): os dados entram por /integracao/tes,
// /integracao/naturezas e /integracao/centros-custo.

@ApiTags('tes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('tes')
export class TesController {
  constructor(private readonly service: CadastrosFiscaisService) {}

  @ApiOperation({
    summary: 'Listar TES',
    description: 'Requer tes.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('tes', 'visualizar')
  @Get()
  findAll(@Query() query: TesQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.listarTes(user.empresaAtivaId, query);
  }

  @ApiOperation({ summary: 'Detalhar TES' })
  @RequirePermission('tes', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalharTes(user.empresaAtivaId, id);
  }
}

@ApiTags('naturezas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('naturezas')
export class NaturezasController {
  constructor(private readonly service: CadastrosFiscaisService) {}

  @ApiOperation({
    summary: 'Listar naturezas',
    description: 'Requer naturezas.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('naturezas', 'visualizar')
  @Get()
  findAll(
    @Query() query: CadastroFiscalQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listarNaturezas(user.empresaAtivaId, query);
  }

  @ApiOperation({ summary: 'Detalhar natureza' })
  @RequirePermission('naturezas', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalharNatureza(user.empresaAtivaId, id);
  }
}

@ApiTags('centros-custo')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('centros-custo')
export class CentrosCustoController {
  constructor(private readonly service: CadastrosFiscaisService) {}

  @ApiOperation({
    summary: 'Listar centros de custo',
    description: 'Requer centros-custo.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('centros-custo', 'visualizar')
  @Get()
  findAll(
    @Query() query: CadastroFiscalQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listarCentrosCusto(user.empresaAtivaId, query);
  }

  @ApiOperation({ summary: 'Detalhar centro de custo' })
  @RequirePermission('centros-custo', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalharCentroCusto(user.empresaAtivaId, id);
  }
}
