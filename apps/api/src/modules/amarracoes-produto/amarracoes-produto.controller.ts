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
import { createZodDto } from 'nestjs-zod';
import {
  amarracaoProdutoCreateSchema,
  amarracaoProdutoQuerySchema,
  amarracaoProdutoUpdateSchema,
} from '@plataforma/contracts';
import { AmarracoesProdutoService } from './amarracoes-produto.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

class AmarracaoProdutoQueryDto extends createZodDto(
  amarracaoProdutoQuerySchema,
) {}
class AmarracaoProdutoCreateDto extends createZodDto(
  amarracaoProdutoCreateSchema,
) {}
class AmarracaoProdutoUpdateDto extends createZodDto(
  amarracaoProdutoUpdateSchema,
) {}

@ApiTags('amarracoes-produto')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('amarracoes-produto')
export class AmarracoesProdutoController {
  constructor(private readonly service: AmarracoesProdutoService) {}

  @ApiOperation({
    summary: 'Listar amarrações produto × fornecedor/cliente',
    description: 'Requer amarracoes-produto.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('amarracoes-produto', 'visualizar')
  @Get()
  listar(
    @Query() query: AmarracaoProdutoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listar(user.empresaAtivaId, query);
  }

  @ApiOperation({ summary: 'Detalhar amarração' })
  @RequirePermission('amarracoes-produto', 'visualizar')
  @Get(':id')
  detalhar(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.detalhar(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Criar amarração',
    description:
      'Fica pendente até o ERP gravar na SA5/SA7. Requer amarracoes-produto.cadastrar ' +
      'ou central-notas.cadastrar (amarrar o item do XML pela Central de Notas).',
  })
  // Pela Central de Notas, quem pode enviar XML também amarra o item
  // (decisão do usuário, 2026-12-12).
  @RequirePermission('amarracoes-produto', 'cadastrar', [
    'central-notas',
    'cadastrar',
  ])
  @Post()
  criar(
    @Body() dto: AmarracaoProdutoCreateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.criar(user.empresaAtivaId, user.id, dto);
  }

  @ApiOperation({
    summary: 'Alterar amarração',
    description:
      'Código, descrição e unidade do parceiro; volta a ficar pendente. Requer amarracoes-produto.editar.',
  })
  @RequirePermission('amarracoes-produto', 'editar')
  @Patch(':id')
  alterar(
    @Param('id') id: string,
    @Body() dto: AmarracaoProdutoUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.alterar(user.empresaAtivaId, user.id, id, dto);
  }

  @ApiOperation({
    summary: 'Excluir amarração que ainda não foi ao ERP',
    description: 'Requer amarracoes-produto.excluir.',
  })
  @RequirePermission('amarracoes-produto', 'excluir')
  @Delete(':id')
  excluir(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.excluir(user.empresaAtivaId, user.id, id);
  }
}
