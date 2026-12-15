import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import {
  aniversarianteImportarSchema,
  aniversarianteSalvarSchema,
} from '@plataforma/contracts';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { AniversariantesCadastroService } from './aniversariantes-cadastro.service';

export class AniversarianteSalvarDto extends createZodDto(
  aniversarianteSalvarSchema,
) {}
export class AniversarianteImportarDto extends createZodDto(
  aniversarianteImportarSchema,
) {}

@ApiTags('aniversariantes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('aniversariantes')
export class AniversariantesController {
  constructor(private readonly service: AniversariantesCadastroService) {}

  @ApiOperation({
    summary: 'Listar aniversariantes',
    description:
      'Usuários, vendedores e quem não usa o sistema, só com dia e mês. Requer aniversariantes.visualizar.',
  })
  @RequirePermission('aniversariantes', 'visualizar')
  @Get()
  listar(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listar(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Usuários e vendedores ainda sem aniversário',
    description: 'Requer aniversariantes.visualizar.',
  })
  @RequirePermission('aniversariantes', 'visualizar')
  @Get('pessoas')
  pessoas(@CurrentUser() user: AuthenticatedUser) {
    return this.service.pessoasSemData(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Cadastrar aniversariante',
    description: 'Requer aniversariantes.cadastrar.',
  })
  @RequirePermission('aniversariantes', 'cadastrar')
  @Post()
  criar(
    @Body() dto: AniversarianteSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.criar(user.empresaAtivaId, user.id, dto);
  }

  @ApiOperation({
    summary: 'Importar aniversariantes de planilha',
    description:
      'Nome igual ao de um usuário ou vendedor já nasce ligado a ele; quem já tem data não muda. ' +
      'Requer aniversariantes.importar.',
  })
  @RequirePermission('aniversariantes', 'importar')
  @Post('importar')
  importar(
    @Body() dto: AniversarianteImportarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.importar(user.empresaAtivaId, user.id, dto);
  }

  @ApiOperation({
    summary: 'Editar aniversariante',
    description: 'Requer aniversariantes.editar.',
  })
  @RequirePermission('aniversariantes', 'editar')
  @Patch(':id')
  atualizar(
    @Param('id') id: string,
    @Body() dto: AniversarianteSalvarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.atualizar(user.empresaAtivaId, user.id, id, dto);
  }

  @ApiOperation({
    summary: 'Excluir aniversariante',
    description:
      'Só de quem não é usuário do sistema. Requer aniversariantes.excluir.',
  })
  @RequirePermission('aniversariantes', 'excluir')
  @Delete(':id')
  async excluir(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.service.excluir(user.empresaAtivaId, id);
    return { ok: true };
  }
}
