import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConferirConteudoUploadInterceptor } from '../../common/uploads/conferir-conteudo.interceptor';
import { PRODUTO_RELACIONADO_EXAMPLE } from '@plataforma/contracts';
import { produtoFotoUploadOptions } from '../../common/uploads/uploads.config';
import { ProdutosService } from './produtos.service';
import { ProdutoRelacionadosService } from './produto-relacionados.service';
import { ProdutoFichasService } from './produto-fichas.service';
import {
  ProdutoCreateDto,
  ProdutoQueryDto,
  ProdutoFichaAtualizarDto,
  ProdutoRelacionadoCriarDto,
  ProdutoUpdateDto,
} from './dto/produto.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import {
  MONTA_ORCAMENTO,
  RequirePermission,
} from '../../common/decorators/require-permission.decorator';
import { ApiPaginationQuery } from '../../common/decorators/api-pagination-query.decorator';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

/**
 * Duas telas chegam aqui, cada uma com a sua rotina:
 *
 * - `produtos` — "Produtos" no módulo Comercial, o catálogo de consulta;
 * - `produtos-cadastro` — "Produtos" no módulo Cadastros, o CRUD.
 *
 * Por isso cada rota aceita as duas (o `RequirePermission` é um OR). Quem
 * separa consulta de manutenção é a permissão que o perfil recebeu, não o
 * caminho pelo qual a pessoa entrou — a requisição é a mesma dos dois lados,
 * e o que o cliente dissesse sobre a própria origem não seria barreira.
 *
 * O que `produtos-cadastro` deixa mudar num produto vindo do ERP é assunto do
 * service — ver `CAMPOS_DO_ERP`.
 */
@ApiTags('produtos')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('produtos')
export class ProdutosController {
  constructor(
    private readonly service: ProdutosService,
    private readonly relacionados: ProdutoRelacionadosService,
    private readonly fichas: ProdutoFichasService,
  ) {}

  @ApiOperation({
    summary: 'Listar produtos',
    description:
      'Catálogo da empresa ativa. Busca por descrição, código ERP, marca, categoria ou código de barras. Requer produtos.visualizar, produtos-cadastro.visualizar ou posicao-cliente.visualizar (busca do filtro Produto).',
  })
  @ApiPaginationQuery()
  // posicao-cliente: o filtro "Produto" da Posição de Cliente busca o
  // produto por aqui — o perfil Vendedor tem a tela sem ter o catálogo.
  @RequirePermission(
    'produtos',
    'visualizar',
    ['produtos-cadastro', 'visualizar'],
    ['posicao-cliente', 'visualizar'],
    ...MONTA_ORCAMENTO,
  )
  @Get()
  findAll(
    @Query() query: ProdutoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.findAll(user.empresaAtivaId, query);
  }

  @ApiOperation({
    summary: 'Listar opções dos filtros de produtos',
    description:
      'Categorias raiz e fabricantes vinculados a produtos da empresa ativa. ' +
      'Requer a mesma permissão da listagem de produtos.',
  })
  @RequirePermission('produtos', 'visualizar', [
    'produtos-cadastro',
    'visualizar',
  ])
  @Get('opcoes-filtro')
  opcoesFiltro(@CurrentUser() user: AuthenticatedUser) {
    return this.service.opcoesFiltro(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Detalhar produto',
    description:
      'Requer produtos.visualizar ou posicao-cliente.visualizar — a cortina de detalhe da ' +
      'Posição de Cliente abre esta rota a partir do mix de produtos que a própria tela já listou.',
  })
  @RequirePermission(
    'produtos',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ['produtos-cadastro', 'visualizar'],
    ...MONTA_ORCAMENTO,
  )
  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.findOne(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Preços do produto nas tabelas de preço ativas',
    description:
      'Preço de venda em cada tabela de preço ativa (tabela e item ativos), com a vigência da ' +
      'tabela. Alimenta a aba Preços do detalhe. Mesmas permissões do detalhe.',
  })
  @RequirePermission(
    'produtos',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ['produtos-cadastro', 'visualizar'],
  )
  @Get(':id/precos')
  precos(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.precos(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Cadastrar produto',
    description: 'Requer produtos.cadastrar.',
  })
  @RequirePermission('produtos', 'cadastrar', [
    'produtos-cadastro',
    'cadastrar',
  ])
  @Post()
  create(
    @Body() dto: ProdutoCreateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.create(user.empresaAtivaId, user, dto);
  }

  @ApiOperation({
    summary: 'Editar produto',
    description: 'Requer produtos.editar.',
  })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: ProdutoUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.update(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({ summary: 'Enviar foto do produto' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({ status: 201, description: 'Foto gravada no produto' })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Post(':id/foto')
  @UseInterceptors(FileInterceptor('file', produtoFotoUploadOptions), ConferirConteudoUploadInterceptor)
  uploadFoto(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) throw new BadRequestException('Nenhum arquivo enviado');
    return this.service.setFoto(
      user.empresaAtivaId,
      user,
      id,
      file.filename,
      file.originalname,
    );
  }

  @ApiOperation({ summary: 'Definir a foto principal do produto' })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Patch(':id/fotos/:fotoId/principal')
  definirFotoPrincipal(
    @Param('id') id: string,
    @Param('fotoId') fotoId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.definirFotoPrincipal(
      user.empresaAtivaId,
      user,
      id,
      fotoId,
    );
  }

  @ApiOperation({ summary: 'Remover uma foto do produto' })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Delete(':id/fotos/:fotoId')
  removerFoto(
    @Param('id') id: string,
    @Param('fotoId') fotoId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.removerFoto(user.empresaAtivaId, user, id, fotoId);
  }

  // ---------------- similares e aplicação ----------------

  @ApiOperation({
    summary: 'Produtos relacionados a este',
    description:
      'Similares e aplicação, **dos dois lados**: as relações cadastradas ' +
      'aqui e as que apontam para cá. Cada linha diz em `origem` de que lado ' +
      'foi cadastrada — é o que muda o rótulo de "usa" para "usado em". ' +
      'Requer produtos.visualizar.',
  })
  @ApiResponse({
    status: 200,
    schema: { example: [PRODUTO_RELACIONADO_EXAMPLE] },
  })
  @RequirePermission('produtos', 'visualizar', [
    'posicao-cliente',
    'visualizar',
  ])
  @Get(':id/relacionados')
  listarRelacionados(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.relacionados.listar(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Relacionar outro produto a este',
    description:
      'O similar é simétrico e basta cadastrar de um lado. A aplicação é ' +
      'direcional: cadastre no equipamento os produtos que ele usa. Requer ' +
      'produtos.editar.',
  })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Post(':id/relacionados')
  criarRelacionado(
    @Param('id') id: string,
    @Body() dto: ProdutoRelacionadoCriarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.relacionados.criar(user.empresaAtivaId, user.id, id, dto);
  }

  @ApiOperation({
    summary: 'Desfazer uma relação',
    description:
      'Aceita remover pela ponta que estiver aberta na tela — quem vê ' +
      '"usado em" não precisa ir até o outro produto. Requer produtos.editar.',
  })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Delete(':id/relacionados/:relacaoId')
  removerRelacionado(
    @Param('id') id: string,
    @Param('relacaoId') relacaoId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.relacionados.remover(user.empresaAtivaId, id, relacaoId);
  }

  // ---------------- fichas técnicas ----------------

  @ApiOperation({
    summary: 'Fichas técnicas do produto',
    description:
      'Cada ficha traz o PDF (para baixar e mandar ao cliente) e o Markdown ' +
      'que o assistente extraiu dele (que é o que a IA lê). Requer ' +
      'produtos.visualizar.',
  })
  @RequirePermission('produtos', 'visualizar', [
    'posicao-cliente',
    'visualizar',
  ])
  @Get(':id/fichas')
  listarFichas(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fichas.listar(user.empresaAtivaId, id);
  }

  @ApiOperation({
    summary: 'Editar uma ficha técnica',
    description:
      'O Markdown é editável de propósito: é aqui que se retira do texto o que ' +
      'não deve chegar ao modelo, como a tabela de preço do fabricante. ' +
      '`visivelAgente: false` tira a ficha do alcance da IA sem apagá-la. ' +
      'Requer produtos.editar.',
  })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Patch(':id/fichas/:fichaId')
  atualizarFicha(
    @Param('id') id: string,
    @Param('fichaId') fichaId: string,
    @Body() dto: ProdutoFichaAtualizarDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fichas.atualizar(user.empresaAtivaId, user, id, fichaId, dto);
  }

  @ApiOperation({
    summary: 'Excluir uma ficha técnica',
    description: 'O PDF sai do disco junto. Requer produtos.editar.',
  })
  @RequirePermission('produtos', 'editar', ['produtos-cadastro', 'editar'])
  @Delete(':id/fichas/:fichaId')
  removerFicha(
    @Param('id') id: string,
    @Param('fichaId') fichaId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fichas.remover(user.empresaAtivaId, user, id, fichaId);
  }

  @ApiOperation({
    summary: 'Excluir produto (soft delete)',
    description: 'Requer produtos.excluir.',
  })
  @RequirePermission('produtos', 'excluir', ['produtos-cadastro', 'excluir'])
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remove(user.empresaAtivaId, user, id);
  }
}
