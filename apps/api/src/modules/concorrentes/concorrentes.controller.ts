import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConcorrentesService } from './concorrentes.service';
import {
  ConcorrenteCreateDto,
  ConcorrenteQueryDto,
  ConcorrenteRapidoDto,
  ConcorrenteUpdateDto,
} from './dto/concorrente.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('concorrentes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('concorrentes')
export class ConcorrentesController {
  constructor(private readonly service: ConcorrentesService) {}

  @ApiOperation({
    summary: 'Listar concorrentes',
    description:
      'Cadastro do Gerencial, com o número de clientes marcados. Requer concorrentes.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('concorrentes', 'visualizar')
  @Get()
  findAll(
    @Query() query: ConcorrenteQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.findAll(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Concorrentes ativos para escolher no cliente',
    description:
      'Só id e nome. Liberado para quem vê o cliente ou a Posição de Cliente.',
  })
  @RequirePermission(
    'clientes',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ['concorrentes', 'visualizar'],
  )
  @Get('opcoes')
  opcoes(@CurrentUser() user: AuthenticatedUser) {
    return this.service.opcoes(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Cadastrar concorrente na hora, de dentro do cliente',
    description:
      'Só o nome. Nome já cadastrado devolve o existente. Requer clientes.editar, ' +
      'posicao-cliente.visualizar (decisões do usuário, 2026-12-09 e 2026-12-10) ' +
      'ou concorrentes.cadastrar.',
  })
  @RequirePermission(
    'clientes',
    'editar',
    ['posicao-cliente', 'visualizar'],
    ['concorrentes', 'cadastrar'],
  )
  @Post('rapido')
  criarRapido(
    @Body() dto: ConcorrenteRapidoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.criarRapido(user.empresaAtivaId, user, dto.nome);
  }

  @ApiOperation({
    summary: 'Detalhar concorrente',
    description: 'Requer concorrentes.visualizar.',
  })
  @RequirePermission('concorrentes', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Cadastrar concorrente',
    description: 'Requer concorrentes.cadastrar.',
  })
  @RequirePermission('concorrentes', 'cadastrar')
  @Post()
  create(
    @Body() dto: ConcorrenteCreateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.create(user.empresaAtivaId, user, dto);
  }

  @ApiOperation({
    summary: 'Editar concorrente',
    description: 'Requer concorrentes.editar.',
  })
  @RequirePermission('concorrentes', 'editar')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: ConcorrenteUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.update(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Excluir concorrente (soft delete)',
    description:
      'Só sem cliente marcado; com cliente, desative. Requer concorrentes.excluir.',
  })
  @RequirePermission('concorrentes', 'excluir')
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remove(user.empresaAtivaId, user, id);
  }
}
