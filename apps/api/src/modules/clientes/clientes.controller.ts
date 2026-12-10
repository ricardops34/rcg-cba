import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CONSULTA_CNPJ_EXAMPLE } from '@plataforma/contracts';
import { ClientesService } from './clientes.service';
import { EnriquecimentoService } from './enriquecimento.service';
import { ClienteAlteracoesService } from './cliente-alteracoes.service';
import { ClientesReceitaLoteService } from './clientes-receita-lote.service';
import {
  ClienteComplementoDto,
  ClienteContatoCreateDto,
  ClienteCreateDto,
  ClientesReceitaLoteBodyDto,
  ClienteQueryDto,
  ClienteUpdateDto,
  CnaesEscopoQueryDto,
  MunicipiosEscopoQueryDto,
  PosicaoClienteListQueryDto,
  PosicaoClienteMapaQueryDto,
  UfsEscopoQueryDto,
  VendedoresEscopoQueryDto,
} from './dto/cliente.dto';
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

@ApiTags('clientes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('clientes')
export class ClientesController {
  constructor(
    private readonly service: ClientesService,
    private readonly enriquecimento: EnriquecimentoService,
    private readonly alteracoes: ClienteAlteracoesService,
    private readonly receitaLote: ClientesReceitaLoteService,
  ) {}

  @ApiOperation({
    summary: 'Listar clientes',
    description:
      'Carteira de clientes da empresa ativa, restrita ao escopo hierárquico do usuário logado ' +
      '(vendedor vê a própria carteira; supervisor/gerente veem o time; admin vê tudo). ' +
      'Busca por razão social, nome fantasia, código ERP ou CNPJ/CPF. Requer clientes.visualizar ' +
      'ou posicao-cliente.visualizar — mesmo par de GET /clientes/:id, pelo mesmo motivo: é esta ' +
      'rota que alimenta o combobox de cliente (vincular contato de WhatsApp, Orçamento, ' +
      'Atividade, Oportunidade), e o perfil Vendedor tem posicao-cliente sem ter clientes. Não ' +
      'amplia acesso: a Posição de Cliente já mostra os mesmos clientes, com mais informação, e ' +
      'o escopo hierárquico continua valendo aqui.',
  })
  @ApiPaginationQuery()
  @RequirePermission(
    'clientes',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ...MONTA_ORCAMENTO,
  )
  @Get()
  findAll(
    @Query() query: ClienteQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.findAll(user.empresaAtivaId, user, query);
  }

  // Declarado antes de GET :id, senão o Nest casa "vendedores-escopo" como :id.
  @ApiOperation({
    summary: 'Vendedores no escopo do usuário logado',
    description:
      'Opções de vendedor para o filtro/formulário de clientes, já restritas ao escopo ' +
      'hierárquico. restrito=false indica acesso total. meuVendedorId é o vendedor vinculado ao ' +
      'usuário logado (null se não houver vínculo). apenasComCliente=true troca pra só listar ' +
      'vendedores com pelo menos um cliente vinculado (inclui bloqueados nesse caso — usado no ' +
      'filtro rápido de vendedor da Posição de Cliente). uf/municipio (facetas irmãs já ' +
      'selecionadas no filtro) restringem a lista a vendedores com cliente batendo com elas. ' +
      'Endpoint utilitário compartilhado por várias telas com filtro de Vendedor (Posição de ' +
      'Cliente, Orçamentos, Atividades etc.) — só exige login, sem permissão de módulo ' +
      'específica, já que o resultado já vem restrito ao escopo hierárquico do usuário.',
  })
  @Get('vendedores-escopo')
  vendedoresEscopo(
    @Query() query: VendedoresEscopoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.vendedoresEscopo(
      user.empresaAtivaId,
      user,
      query.apenasComCliente ?? false,
      { uf: query.uf, municipio: query.municipio },
    );
  }

  // Declarado antes de GET :id pelo mesmo motivo de vendedores-escopo.
  @ApiOperation({
    summary: 'Municípios no escopo do usuário logado',
    description:
      'Municípios distintos presentes na carteira visível ao usuário logado, pro filtro ' +
      '"Município" da Posição de Cliente. uf/vendedorId (facetas irmãs já selecionadas no ' +
      'filtro) restringem a lista — selecionar uma UF só mostra municípios daquela UF. ' +
      'Endpoint utilitário compartilhado (ver vendedores-escopo) — só exige login.',
  })
  @Get('municipios-escopo')
  municipiosEscopo(
    @Query() query: MunicipiosEscopoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.municipiosEscopo(user.empresaAtivaId, user, query);
  }

  // Declarado antes de GET :id pelo mesmo motivo de vendedores-escopo.
  @ApiOperation({
    summary: 'UFs no escopo do usuário logado',
    description:
      'UFs distintas presentes na carteira visível ao usuário logado, pro filtro "UF" ' +
      '(Clientes e Posição de Cliente). município/vendedorId (facetas irmãs já selecionadas no ' +
      'filtro) restringem a lista, mesma regra de municipios-escopo. Endpoint utilitário ' +
      'compartilhado (ver vendedores-escopo) — só exige login.',
  })
  @Get('ufs-escopo')
  ufsEscopo(
    @Query() query: UfsEscopoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.ufsEscopo(user.empresaAtivaId, user, query);
  }

  // Declarado antes de GET :id pelo mesmo motivo de vendedores-escopo.
  @ApiOperation({
    summary: 'CNAEs em uso no escopo do usuário logado',
    description:
      'CNAEs (código + descrição), principal ou secundário, realmente vinculados a algum ' +
      'cliente na carteira visível ao usuário logado — não o catálogo inteiro de CNAEs ' +
      '(ver Cadastros > CNAEs). Pro filtro "Ramo (CNAE)" da Posição de Cliente. ' +
      'uf/município/vendedorId (facetas irmãs já selecionadas) restringem a lista, mesma ' +
      'regra de ufs-escopo/municipios-escopo. `search` casa por prefixo do código ou trecho ' +
      'da descrição. Endpoint utilitário compartilhado — só exige login.',
  })
  @Get('cnaes-escopo')
  cnaesEscopo(
    @Query() query: CnaesEscopoQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.cnaesEscopo(user.empresaAtivaId, user, query);
  }

  // Declarado antes de GET :id pelo mesmo motivo de vendedores-escopo.
  @ApiOperation({
    summary: 'Mapa da Posição de Cliente',
    description:
      'Os clientes filtrados (mesmos filtros da listagem, sem paginação) que têm latitude e ' +
      'longitude, com a situação que dá a cor do pin: bloqueado, título vencido, título em ' +
      'aberto, ativo ou inativo. Até 3.000 pins; topN/periodoMeses limitam aos que mais ' +
      'compraram. Requer posicao-cliente.visualizar, mapa-clientes.visualizar ou ' +
      'mapa-rotas.visualizar.',
  })
  @RequirePermission(
    'posicao-cliente',
    'visualizar',
    ['mapa-clientes', 'visualizar'],
    ['mapa-rotas', 'visualizar'],
  )
  @Get('posicao/mapa')
  mapaPosicao(
    @Query() query: PosicaoClienteMapaQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.mapaPosicao(user.empresaAtivaId, user, query);
  }

  // Declarado antes de GET :id pelo mesmo motivo de vendedores-escopo.
  @ApiOperation({
    summary: 'Listagem de Posição de Cliente',
    description:
      'Carteira de clientes com colunas de venda calculadas ao vivo: venda dos últimos 30 dias, ' +
      'venda média (últimos 90 dias ÷ 3), diferença entre as duas, dias desde a última compra, ' +
      'comodato em aberto e bloqueio. Aceita os filtros de clientes.visualizar (busca, ativo, uf, ' +
      'vendedorId, carteira) mais diasSemComprar (filtro rápido), produtoId (já comprou o produto em nota de venda) e bloqueado. Requer posicao-cliente.visualizar.',
  })
  @ApiPaginationQuery()
  @RequirePermission('posicao-cliente', 'visualizar')
  @Get('posicao')
  listagemPosicao(
    @Query() query: PosicaoClienteListQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listagemPosicao(user.empresaAtivaId, user, query);
  }

  // Declarado antes de GET :id pelo mesmo motivo de vendedores-escopo.
  @ApiOperation({
    summary: 'Consultar CNPJ na base pública da Receita Federal',
    description:
      'Consulta a MinhaReceita e devolve os dados cadastrais normalizados do CNPJ, incluindo os ' +
      'CNAEs (principal + secundárias) já casados com a referência local — CNAE cujo código não ' +
      'estiver na referência volta com `cnaeId: null` (sinal de que o sync do IBGE está atrasado). ' +
      '**Não grava nada**: o resultado é sugestão para o formulário. Responde 404 para CNPJ ' +
      'inexistente e 502 quando a fonte pública está fora do ar. Requer clientes.visualizar.',
  })
  @ApiResponse({ status: 200, schema: { example: CONSULTA_CNPJ_EXAMPLE } })
  @ApiResponse({ status: 404, description: 'CNPJ não encontrado na Receita' })
  @ApiResponse({ status: 502, description: 'Fonte pública indisponível' })
  @RequirePermission('clientes', 'visualizar')
  @Get('consulta-cnpj/:cnpj')
  consultarCnpj(@Param('cnpj') cnpj: string) {
    return this.enriquecimento.consultarCnpj(cnpj);
  }

  @ApiOperation({
    summary: 'Fornecedores com o mesmo CNPJ/CPF do cliente',
    description:
      'O cliente também é fornecedor? Procura no cadastro de fornecedores da empresa pelo ' +
      'documento (só os dígitos). CNPJ também traz os da mesma raiz (8 primeiros dígitos, outra ' +
      'filial), marcados com mesmoDocumento=false. Requer clientes.visualizar.',
  })
  @RequirePermission('clientes', 'visualizar')
  @Get('fornecedores-por-documento/:documento')
  fornecedoresPorDocumento(
    @Param('documento') documento: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.fornecedoresPorDocumento(
      user.empresaAtivaId,
      documento,
    );
  }

  @ApiOperation({
    summary: 'Atualizar clientes pela Receita em lote',
    description:
      'Consulta na Receita (MinhaReceita) o CNPJ de cada cliente **ativo** do escopo, a ~1/s, ' +
      'em segundo plano: responde 202 com a execução e o lote corre depois (aviso no sino ao ' +
      'terminar). Campo vazio no cadastro — inclusive o CNAE de quem não tem nenhum — é ' +
      'preenchido direto; valor diferente vira solicitação na fila de aprovação, sem tarefa ' +
      'de agenda por cliente. 409 se já houver um lote em andamento na empresa. Requer ' +
      'clientes.aprovar ou clientes.importar — este libera só o lote, sem a aprovação de ' +
      'cadastro (Gerente e Supervisor, decisão do usuário em 2026-11-20).',
  })
  @RequirePermission('clientes', 'aprovar', ['clientes', 'importar'])
  @HttpCode(202)
  @Post('receita/lote')
  atualizarPelaReceitaEmLote(
    @Body() body: ClientesReceitaLoteBodyDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.receitaLote.iniciar(user.empresaAtivaId, user, body);
  }

  @ApiOperation({
    summary: 'Última atualização em lote pela Receita',
    description:
      'Andamento e resultado do lote mais recente da empresa (null se nunca rodou). Requer clientes.visualizar.',
  })
  @RequirePermission('clientes', 'visualizar')
  @Get('receita/execucoes/ultima')
  ultimaAtualizacaoPelaReceita(@CurrentUser() user: AuthenticatedUser) {
    return this.receitaLote.ultimaExecucao(user.empresaAtivaId);
  }

  @ApiOperation({
    summary: 'Detalhar cliente',
    description:
      'Requer clientes.visualizar ou posicao-cliente.visualizar — esta segunda rota também ' +
      'busca o cliente pré-selecionado ao abrir "Incluir Orçamento" na Posição de Cliente.',
  })
  @RequirePermission(
    'clientes',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ...MONTA_ORCAMENTO,
  )
  @Get(':id')
  findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('paraOrcamento') paraOrcamento?: string,
  ) {
    return this.service.findOne(
      user.empresaAtivaId,
      user,
      id,
      paraOrcamento === 'true',
    );
  }

  @ApiOperation({
    summary: 'Posição de cliente',
    description:
      'Tela agrupada: cliente + notas de saída + remessas de comodato + títulos a receber + ' +
      'mix de produtos comprados. Notas inativas ficam de fora, e as de comodato saem separadas ' +
      'em `comodatos` (não entram em `notas` nem no resumo). Requer posicao-cliente.visualizar.',
  })
  @RequirePermission('posicao-cliente', 'visualizar', ...MONTA_ORCAMENTO)
  @Get(':id/posicao')
  posicao(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.posicao(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Mix de produtos do cliente',
    description:
      'Produtos já comprados pelo cliente (código, descrição, última compra, preço/desconto da ' +
      'compra mais recente, preço vigente na tabela de preço do cliente) — usado pela aba "Mix" ' +
      'do formulário de Orçamento. Requer clientes.visualizar ou posicao-cliente.visualizar ' +
      '(orçamento aberto a partir da Posição de Cliente). Com `?paraOrcamento=true` segue o ' +
      'escopo do orçamento (vendedor que atende outras carteiras vê o mix de qualquer cliente).',
  })
  @RequirePermission(
    'clientes',
    'visualizar',
    ['posicao-cliente', 'visualizar'],
    ...MONTA_ORCAMENTO,
  )
  @Get(':id/mix')
  mix(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('paraOrcamento') paraOrcamento?: string,
  ) {
    return this.service.mix(
      user.empresaAtivaId,
      user,
      id,
      paraOrcamento === 'true',
    );
  }

  @ApiOperation({
    summary: 'Contatos do cliente',
    description:
      'As pessoas do cliente — o mesmo cadastro que dá acesso ao Portal do Cliente e que a ' +
      'tela de atendimento vincula ao número do WhatsApp. Requer clientes.visualizar.',
  })
  @RequirePermission('clientes', 'visualizar')
  @Get(':id/contatos')
  contatos(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.listarContatos(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Cadastrar contato do cliente',
    description: 'Requer clientes.editar.',
  })
  @RequirePermission('clientes', 'editar')
  @Post(':id/contatos')
  criarContato(
    @Param('id') id: string,
    @Body() dto: ClienteContatoCreateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.criarContato(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Cadastrar cliente',
    description:
      'Com `?lead=` ("Transformar em cliente"), o lead é convertido e os ' +
      'orçamentos avulsos dele passam para o cliente. Requer clientes.cadastrar.',
  })
  @RequirePermission('clientes', 'cadastrar')
  @Post()
  create(
    @Body() dto: ClienteCreateDto,
    @CurrentUser() user: AuthenticatedUser,
    @Query('lead', new ParseUUIDPipe({ optional: true })) leadId?: string,
  ) {
    return this.service.create(user.empresaAtivaId, user, dto, leadId);
  }

  @ApiOperation({
    summary: 'Editar cliente',
    description: 'Requer clientes.editar.',
  })
  @RequirePermission('clientes', 'editar')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: ClienteUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.update(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Complementar cliente pela Posição de Cliente',
    description:
      'Concorrência (atendidoConcorrente, concorrenteId) e contatos vazios ' +
      '(telefone, e-mail e os 4 contatos). Grava na hora, sem aprovação, e ' +
      'recusa contato que já tem valor — trocar é pelo PATCH /clientes/:id. ' +
      'Requer posicao-cliente.visualizar ou clientes.editar (decisão do ' +
      'usuário, 2026-12-10: o vendedor faz isso sem poder editar o cliente).',
  })
  @RequirePermission('posicao-cliente', 'visualizar', ['clientes', 'editar'])
  @Patch(':id/complemento')
  complementar(
    @Param('id') id: string,
    @Body() dto: ClienteComplementoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.complementar(user.empresaAtivaId, user, id, dto);
  }

  @ApiOperation({
    summary: 'Atualizar o cadastro pela Receita Federal',
    description:
      'Consulta o CNPJ do cliente na base pública e propõe o que a Receita tem de ' +
      'diferente: ramo (CNAEs), razão social, endereço e contato. Não grava no cadastro — ' +
      'abre uma solicitação na fila, onde quem tem clientes.aprovar escolhe campo a campo. ' +
      'A exceção é o cliente sem nenhum CNAE: aí o ramo é preenchido na hora, porque ' +
      'preencher vazio não sobrescreve nada. Requer clientes.editar.',
  })
  @ApiResponse({
    status: 201,
    schema: {
      example: {
        atualizado: true,
        situacaoCadastral: 'ATIVA',
        cnaesAplicados: ['4639701'],
        cnaesSemReferencia: [],
        solicitacaoId: '3d4e5f60-7182-4930-a4b5-c6d7e8f90112',
        camposPendentes: ['razaoSocial', 'endereco'],
      },
    },
  })
  @RequirePermission('clientes', 'editar')
  @Post(':id/atualizar-receita')
  atualizarPelaReceita(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.atualizarPelaReceita(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Histórico de alterações do cliente',
    description:
      'O que já mudou no cadastro, campo a campo, com origem e autor — inclusive alterações ' +
      'vindas da integração do ERP. Últimos 200 registros, mais recente primeiro. ' +
      'Requer clientes.visualizar.',
  })
  @RequirePermission('clientes', 'visualizar')
  @Get(':id/historico-alteracoes')
  historicoAlteracoes(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.alteracoes.historicoDoCliente(user.empresaAtivaId, user, id);
  }

  @ApiOperation({
    summary: 'Excluir cliente (soft delete)',
    description:
      'Recusa (409) cliente que veio do ERP ou está integrado a ele (tem chave de integração ou ' +
      'código ERP): o ERP é a origem, e a próxima carga o traria de volta. Requer clientes.excluir.',
  })
  @RequirePermission('clientes', 'excluir')
  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.service.remove(user.empresaAtivaId, user, id);
  }
}
