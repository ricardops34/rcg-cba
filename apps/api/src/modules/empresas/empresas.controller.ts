import { EnriquecimentoService } from '../clientes/enriquecimento.service';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConferirConteudoUploadInterceptor } from '../../common/uploads/conferir-conteudo.interceptor';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { EMPRESA_CREATE_EXAMPLE, EMPRESA_EXAMPLE, EMPRESA_HORARIOS_EXAMPLE } from '@plataforma/contracts';
import { EmpresasService } from './empresas.service';
import { EmpresaCreateDto, EmpresaHorariosDto, EmpresaQueryDto, EmpresaUpdateDto } from './dto/empresa.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ApiBodyExample } from '../../common/decorators/api-body-example.decorator';
import { CurrentUser, type AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  bannerUploadOptions,
  logoDanfeUploadOptions,
  logoUploadOptions,
} from '../../common/uploads/uploads.config';

const EMPRESA_ID_EXAMPLE = EMPRESA_EXAMPLE.id;

@ApiTags('empresas')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('empresas')
export class EmpresasController {
  constructor(private readonly service: EmpresasService, private readonly enriquecimento: EnriquecimentoService) {}

  @Get('consulta-cnpj/:cnpj')
  @RequirePermission('empresas', 'visualizar')
  @ApiOperation({ summary: 'Consultar CNPJ na Minha Receita para o cadastro de empresa' })
  consultarCnpj(@Param('cnpj') cnpj: string) {
    return this.enriquecimento.consultarCnpj(cnpj);
  }

  @ApiOperation({
    summary: 'Listar empresas',
    description:
      'Lista empresas cadastradas no sistema, com paginação, busca e ordenação. ' +
      'Requer a permissão empresas.visualizar. Para administradores do tenant, lista as empresas a que ele pertence.',
  })
  @ApiResponse({
    status: 200,
    schema: { example: { data: [EMPRESA_EXAMPLE], total: 1, page: 1, pageSize: 20, totalPages: 1 } },
  })
  @ApiPaginationQuery()
  @RequirePermission('empresas', 'visualizar')
  @Get()
  findAll(@Query() query: EmpresaQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findAll(query, user);
  }

  @ApiOperation({
    summary: 'Detalhar a empresa ativa do usuário logado',
    description:
      'Cadastro completo da própria empresa ativa (razão social, CNPJ, IE, endereço, contato) — ' +
      'usado no cabeçalho da proposta de orçamento em PDF. Qualquer usuário autenticado pode ' +
      'consultar: são os dados da empresa dele, e o vendedor não tem empresas.visualizar. ' +
      'Não colocar @RequirePermission aqui. Declarada antes de GET :id para não ser capturada ' +
      'pela rota de parâmetro.',
  })
  @ApiResponse({ status: 200, schema: { example: EMPRESA_EXAMPLE } })
  @Get('ativa')
  findAtiva(@CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId);
  }

  @ApiOperation({ summary: 'Detalhar empresa' })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiResponse({ status: 200, schema: { example: EMPRESA_EXAMPLE } })
  @ApiResponse({ status: 404, description: 'Empresa não encontrada' })
  @RequirePermission('empresas', 'visualizar')
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOneDoAtor(id, user);
  }

  @ApiOperation({
    summary: 'Cadastrar empresa',
    description: 'Requer a permissão empresas.cadastrar. O CNPJ deve ser único no sistema.',
  })
  @ApiBodyExample(EMPRESA_CREATE_EXAMPLE)
  @ApiResponse({ status: 201, schema: { example: EMPRESA_EXAMPLE } })
  @ApiResponse({ status: 409, description: 'CNPJ já cadastrado' })
  @RequirePermission('empresas', 'cadastrar')
  @Post()
  create(@Body() dto: EmpresaCreateDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.createDoAtor(dto, user);
  }

  @ApiOperation({ summary: 'Editar empresa', description: 'Requer a permissão empresas.editar.' })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiBodyExample({ nomeFantasia: 'Andrade Distribuidora Ltda' })
  @ApiResponse({ status: 200, schema: { example: EMPRESA_EXAMPLE } })
  @RequirePermission('empresas', 'editar')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: EmpresaUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.update(id, dto, user);
  }

  @ApiOperation({
    summary: 'Consultar o horário de atendimento da empresa',
    description:
      'Faixas por dia da semana; sem nenhuma cadastrada, segunda a sexta, 08:00–18:00. ' +
      'Requer empresas.visualizar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiResponse({ status: 200, schema: { example: EMPRESA_HORARIOS_EXAMPLE } })
  @RequirePermission('empresas', 'visualizar')
  @Get(':id/horarios')
  horarios(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.horarios(id, user);
  }

  @ApiOperation({
    summary: 'Definir o horário de atendimento da empresa',
    description: 'Substitui todas as faixas. Requer empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiBodyExample(EMPRESA_HORARIOS_EXAMPLE)
  @ApiResponse({ status: 200, schema: { example: EMPRESA_HORARIOS_EXAMPLE } })
  @RequirePermission('empresas', 'editar')
  @Put(':id/horarios')
  salvarHorarios(
    @Param('id') id: string,
    @Body() dto: EmpresaHorariosDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.salvarHorarios(id, dto, user);
  }

  @ApiOperation({
    summary: 'Enviar logo da empresa',
    description:
      'Faz upload do logo (PNG, JPEG, WEBP ou SVG, até 2 MB) e grava o caminho em logoUrl. ' +
      'Requer a permissão empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({ status: 201, schema: { example: EMPRESA_EXAMPLE } })
  @ApiResponse({ status: 400, description: 'Arquivo ausente ou formato inválido' })
  @RequirePermission('empresas', 'editar')
  @Post(':id/logo')
  @UseInterceptors(FileInterceptor('file', logoUploadOptions), ConferirConteudoUploadInterceptor)
  uploadLogo(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado');
    return this.service.setLogo(id, file.filename, user);
  }

  @ApiOperation({
    summary: 'Remover o logo da empresa',
    description: 'Apaga o logo da empresa. Requer a permissão empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiResponse({ status: 200, schema: { example: EMPRESA_EXAMPLE } })
  @RequirePermission('empresas', 'editar')
  @Delete(':id/logo')
  removerLogo(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.setLogo(id, null, user);
  }

  @ApiOperation({
    summary: 'Enviar a imagem da faixa institucional',
    description:
      'Faz upload da imagem exibida na faixa do topo do sistema (PNG, JPEG, WEBP ou SVG, ' +
      'até 2 MB) e grava o caminho em bannerImagemUrl. Não liga a faixa — isso é o campo ' +
      'bannerAtivo, no PATCH da empresa. Requer a permissão empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({ status: 201, schema: { example: EMPRESA_EXAMPLE } })
  @ApiResponse({ status: 400, description: 'Arquivo ausente ou formato inválido' })
  @RequirePermission('empresas', 'editar')
  @Post(':id/banner')
  @UseInterceptors(FileInterceptor('file', bannerUploadOptions), ConferirConteudoUploadInterceptor)
  uploadBanner(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado');
    return this.service.setBanner(id, file.filename, user);
  }

  @ApiOperation({
    summary: 'Enviar o logo do DANFE',
    description:
      'Faz upload do logo impresso no DANFE (PNG ou JPEG, até 2 MB) e grava o caminho em ' +
      'logoDanfeUrl. Sem ele, o DANFE usa o logo da empresa. Requer a permissão empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({ status: 201, schema: { example: EMPRESA_EXAMPLE } })
  @ApiResponse({ status: 400, description: 'Arquivo ausente ou formato inválido' })
  @RequirePermission('empresas', 'editar')
  @Post(':id/logo-danfe')
  @UseInterceptors(FileInterceptor('file', logoDanfeUploadOptions), ConferirConteudoUploadInterceptor)
  uploadLogoDanfe(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado');
    return this.service.setLogoDanfe(id, file.filename, user);
  }

  @ApiOperation({
    summary: 'Remover o logo do DANFE',
    description:
      'Apaga o logo do DANFE; o DANFE volta a usar o logo da empresa. Requer a permissão empresas.editar.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiResponse({ status: 200, schema: { example: EMPRESA_EXAMPLE } })
  @RequirePermission('empresas', 'editar')
  @Delete(':id/logo-danfe')
  removerLogoDanfe(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.setLogoDanfe(id, null, user);
  }

  @ApiOperation({
    summary: 'Excluir empresa (soft delete)',
    description:
      'Marca a empresa como excluída (deletedAt) e inativa (ativo=false) sem remover o registro fisicamente. Requer a permissão empresas.excluir.',
  })
  @ApiParam({ name: 'id', example: EMPRESA_ID_EXAMPLE })
  @ApiResponse({ status: 200, schema: { example: { success: true } } })
  @RequirePermission('empresas', 'excluir')
  @UseGuards(PlatformAdminGuard)
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remove(id, user.id);
  }
}
