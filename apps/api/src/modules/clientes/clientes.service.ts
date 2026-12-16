import { carregarCalendarioUtil } from '../../common/horario/calendario-util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  combinarFiltroVendedor,
  resolverEscopoOrcamentos,
  resolverEscopoVendedores,
  type EscopoVendedores,
  vendedoresDoFiltro,
  vendedoresPermitidos,
} from '../../common/escopo/escopo-vendedores';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { campoClienteTravado, contatoPreenchido } from '@plataforma/contracts';
import type {
  ClienteContatoCreate,
  ClienteCreate,
  ClienteQuery,
  ClienteComplemento,
  ClienteUpdate,
  PosicaoClienteListQuery,
  PosicaoClienteMapa,
  ClienteFornecedorVinculo,
  PosicaoClienteMapaQuery as PosicaoClienteFiltro,
  PosicaoClienteListRow,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  calcularStatusTituloReceber,
  inicioDoDia,
} from '../titulos-receber/titulo-receber-status';
import { podeEmitirBoleto } from '../titulos-receber/boleto-atualizacao';
import { comFlagXml } from '../notas-saida/nota-flags';
import { ClienteCampoConfigService } from '../cliente-campo-config/cliente-campo-config.service';
import {
  CAMPOS_ENVIO_ERP,
  ClienteAlteracoesService,
} from './cliente-alteracoes.service';
import { EnriquecimentoService } from './enriquecimento.service';
import { ClientesReceitaLoteService } from './clientes-receita-lote.service';
import {
  coordenadaVazia,
  GeocodificacaoService,
} from '../geocodificacao/geocodificacao.service';
import { resolverTabelaPrecoCliente } from '../../common/precos/resolver-tabela-preco-cliente';
import {
  condicaoBuscaTermosSql,
  filtroBuscaTermos,
} from '../../common/busca/termos-busca';
import { sincronizarContatosErp } from './sincronizar-contatos-erp';
import { sessaoDoUsuarioWhere } from '../whatsapp/escopo-whatsapp';
import {
  comodatoBaixadoSql,
  comodatoEmPoderSql,
  comodatoSemConsumoSql,
  comprouAplicavelSql,
  nomesDeUsuarios,
} from './comodato-sql';
import { converterLeadsDoCliente } from '../leads/converter-leads-do-cliente';
import {
  contatoVazioNoCadastro,
  separarPreenchimentoLivre,
} from './preenchimento-livre';

/**
 * O que conta como venda na Posição de Cliente — a mesma definição das
 * Consultas: nota ativa, fora de comodato e do tipo Normal do ERP. Tipo 'D'
 * (devolução/remessa), 'B', 'C' e 'I' são outros documentos e não entram no
 * histórico de compra, no total comprado nem no mix.
 *
 * A aba Comodato é a exceção deliberada: lá o filtro é justamente
 * `comodato: true`, porque a remessa é o assunto da aba.
 */
const NOTA_DE_VENDA = {
  deletedAt: null,
  ativo: true,
  comodato: false,
  tipo: 'N',
  condicaoPagamentoId: { not: null },
} as const;

/** Mesma regra, em SQL — a listagem usa query bruta. */
const NOTA_DE_VENDA_SQL = Prisma.sql`"deletedAt" IS NULL AND "ativo" = true AND "comodato" = false AND "tipo" = 'N' AND "condicaoPagamentoId" IS NOT NULL`;

// Colunas calculadas ao vivo (agregação de notas_saida) que a listagem de
// Posição de Cliente aceita ordenar — mapeia sortBy -> expressão/alias SQL já
// presente no SELECT. Whitelist: nunca interpolar sortBy do usuário direto
// na query (ver uso com Prisma.raw abaixo).
const LISTAGEM_POSICAO_SORT_EXPR: Record<string, string> = {
  razaoSocial: 'c."razaoSocial"',
  codigoErp: 'c."codigoErp"',
  municipio: 'c."municipio"',
  ativo: 'c."ativo"',
  ultimaCompra: 'COALESCE(u."ultimaData", c."ultimaCompra")',
  vendaUltimos30Dias: '"vendaUltimos30Dias"',
  vendaMedia90Dias: '"vendaMedia90Dias"',
  difMesEMedia: '"difMesEMedia"',
  comodato: '"comodato"',
  bloqueado: '"bloqueado"',
};

interface ListagemPosicaoRawRow {
  id: string;
  codigoErp: string | null;
  razaoSocial: string;
  municipio: string | null;
  uf: string | null;
  ativo: boolean;
  vendedorNome: string | null;
  ultimaCompra: Date | null;
  vendaUltimos30Dias: number;
  vendaMedia90Dias: number;
  difMesEMedia: number;
  comodato: boolean;
  comodatoSemConsumo: boolean;
  comodatoBaixado: boolean;
  bloqueado: boolean;
  temTituloVencido: boolean;
  temTituloVencendo: boolean;
  temTituloNaoVencido: boolean;
}

// Campos que a listagem aceita ordenar por — whitelist pra não repassar
// direto pro Prisma um sortBy arbitrário vindo da query string.
const SORT_FIELDS = new Set([
  'razaoSocial',
  'nomeFantasia',
  'codigoErp',
  'cnpjCpf',
  'municipio',
  'uf',
  'ativo',
  'createdAt',
]);

// Dados do vendedor anexados às respostas (coluna "Vendedor" da listagem).
const VENDEDOR_SELECT = {
  // ativo/desligado/deletedAt: o orçamento só libera a troca do vendedor
  // quando o do cliente está inválido (ver OrcamentosService.vendedorDoOrcamento).
  select: {
    id: true,
    nome: true,
    nomeReduzido: true,
    ativo: true,
    desligado: true,
    deletedAt: true,
  },
};

// Dados da tabela de preço vinculada ao cliente (Posição de Cliente usa isso
// pra calcular a coluna "Preço de tabela" do mix).
const TABELA_PRECO_SELECT = {
  select: { id: true, codigoErp: true, descricao: true },
};

// Condição de pagamento vinculada, no mesmo formato.
const CONDICAO_PAGAMENTO_SELECT = {
  select: {
    id: true,
    codigoErp: true,
    descricao: true,
    acrescimoFinanceiro: true,
    valorMinimo: true,
  },
};

// O detalhe do cliente devolve os vínculos já resolvidos porque o formulário
// não consegue descobrir a descrição sozinho: as listas de /tabelas-preco e
// /condicoes-pagamento exigem permissão de cadastro (que o vendedor não tem)
// e trazem só os registros ativos — a maioria das tabelas de preço herdadas
// do legado está inativa. Sem isso o campo aparece em branco mesmo vinculado.
const DETALHE_INCLUDE = {
  vendedor: VENDEDOR_SELECT,
  tabelaPreco: TABELA_PRECO_SELECT,
  condicaoPagamento: CONDICAO_PAGAMENTO_SELECT,
  concorrente: { select: { id: true, nome: true } },
};

// A resolução de escopo hierárquico mora em common/escopo/escopo-vendedores
// — compartilhada com Notas de Saída, Itens e Títulos a Receber.

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Teto de pins no mapa da Posição de Cliente (ver mapaPosicao). */
const LIMITE_PINS_MAPA = 3000;

@Injectable()
export class ClientesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly campoConfig: ClienteCampoConfigService,
    private readonly alteracoes: ClienteAlteracoesService,
    private readonly enriquecimento: EnriquecimentoService,
    private readonly receita: ClientesReceitaLoteService,
    private readonly geo: GeocodificacaoService,
  ) {}

  /**
   * Atualiza o cadastro a partir do CNPJ na base pública da Receita Federal —
   * botão da tela de cliente e ferramenta do assistente.
   *
   * Regra por campo (decisões do usuário, 2026-10-07; antes tudo ia para a
   * fila): campo **vazio** no cadastro — inclusive o CNAE de quem não tem
   * nenhum — é preenchido na hora; campo **com valor diferente** vira
   * solicitação, que quem tem `clientes.aprovar` analisa campo a campo. A
   * regra mora em `ClientesReceitaLoteService.aplicarReceita`, a mesma do lote.
   *
   * Campo que a Receita devolve vazio **não** é proposto: a base dela ter um
   * telefone a menos não é motivo para apagar o telefone que o vendedor
   * conseguiu.
   *
   * O retorno é de propósito só nomes de campo e códigos, sem valores — é o
   * que o agente pode repetir ao modelo sem furar a fronteira de dados
   * (`anonimizar-agente.ts`).
   */
  async atualizarPelaReceita(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
  ) {
    // findOne aplica o escopo de carteira: fora dele, o cliente não existe.
    const cliente = await this.findOne(empresaId, user, clienteId);
    const cnpj = (cliente.cnpjCpf ?? '').replace(/\D/g, '');
    if (cnpj.length !== 14) {
      return {
        atualizado: false,
        motivo:
          'O cadastro não tem CNPJ de 14 dígitos (pessoa física ou cadastro ' +
          'incompleto). A consulta à Receita Federal só existe para CNPJ.',
      };
    }

    const consulta = await this.enriquecimento.consultarCnpj(cnpj);
    const aplicacao = await this.receita.aplicarReceita(
      empresaId,
      user.id,
      clienteId,
      consulta,
      { registrarNaAgenda: true, contexto: 'Consulta do CNPJ na Receita' },
    );

    return {
      atualizado: aplicacao.atualizou,
      situacaoCadastral: consulta.situacaoCadastral,
      camposAtualizados: aplicacao.camposAtualizados,
      cnaesAplicados: aplicacao.cnaesAplicados,
      // Código que a referência local do IBGE não conhece não vira vínculo —
      // volta como aviso em vez de sumir (na prática, sync do IBGE atrasado).
      cnaesSemReferencia: consulta.cnaes
        .filter((c) => !c.cnaeId)
        .map((c) => c.codigo),
      solicitacaoId: aplicacao.solicitacaoId,
      camposPendentes: aplicacao.camposPendentes,
    };
  }

  /**
   * "Atendido por concorrente" e qual andam juntos: desmarcar limpa o
   * concorrente, e escolher um concorrente marca o cliente como atendido. O
   * concorrente precisa existir na empresa e estar ativo (o atual continua
   * valendo, mesmo que tenha sido desativado depois).
   */
  private async normalizarConcorrencia(
    tx: TenantTx,
    empresaId: string,
    cliente: { concorrenteId: string | null },
    input: ClienteUpdate,
  ) {
    if (input.atendidoConcorrente === false) {
      input.concorrenteId = null;
      return;
    }
    if (!input.concorrenteId) return;
    if (input.concorrenteId !== cliente.concorrenteId) {
      const existe = await tx.concorrente.findFirst({
        where: {
          id: input.concorrenteId,
          empresaId,
          deletedAt: null,
          ativo: true,
        },
        select: { id: true },
      });
      if (!existe) {
        throw new BadRequestException('Concorrente não encontrado ou inativo.');
      }
    }
    input.atendidoConcorrente = true;
  }

  private limpar<T extends Record<string, unknown>>(input: T) {
    // Campos string vazios do formulário viram null no banco.
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) out[k] = v === '' ? null : v;
    return out;
  }

  /**
   * Impede atribuir um cliente a um vendedor fora do próprio time. Para
   * usuário restrito, vendedorId vazio também é rejeitado — um cliente sem
   * carteira ficaria invisível para o próprio autor.
   */
  private validarVendedorNoEscopo(
    escopo: EscopoVendedores,
    vendedorId: string | null | undefined,
  ) {
    if (escopo === null) return;
    if (vendedorId === undefined) return; // update parcial sem mexer no vendedor
    if (!vendedorId || !escopo.includes(vendedorId)) {
      throw new ForbiddenException('Vendedor fora do seu escopo de acesso');
    }
  }

  findAll(empresaId: string, user: AuthenticatedUser, query: ClienteQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `paraOrcamento`: a escolha do cliente no orçamento segue o escopo do
      // orçamento (vendedor com "atende outras carteiras" vê a empresa toda).
      const escopo = query.paraOrcamento
        ? await resolverEscopoOrcamentos(tx, empresaId, user)
        : await resolverEscopoVendedores(tx, empresaId, user);
      const where = {
        empresaId,
        deletedAt: null,
        ...combinarFiltroVendedor(escopo, vendedoresDoFiltro(query)),
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.tipoPessoa ? { tipoPessoa: query.tipoPessoa } : {}),
        ...(query.uf ? { uf: query.uf } : {}),
        ...(query.municipio
          ? {
              municipio: {
                equals: query.municipio,
                mode: 'insensitive' as const,
              },
            }
          : {}),
        ...(query.carteira !== undefined ? { carteira: query.carteira } : {}),
        // Prefixo do código: `some` porque o cliente tem N CNAEs e basta um
        // bater. O vínculo excluído não conta — um ramo removido do cadastro
        // não deve continuar trazendo o cliente na busca.
        ...(query.cnae
          ? {
              cnaes: {
                some: {
                  deletedAt: null,
                  cnae: { codigoErp: { startsWith: query.cnae } },
                },
              },
            }
          : {}),
        // Termo a termo (ver `filtroBuscaTermos`): "ricard patay" encontra
        // "RICARDO PATAY SOTOMAYOR", que o `contains` da frase inteira não
        // encontrava. Usa a chave `AND` — não acrescente outro `AND` aqui.
        ...filtroBuscaTermos(query.search, [
          'razaoSocial',
          'nomeFantasia',
          'codigoErp',
          'cnpjCpf',
        ]),
      };
      const sortField =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? query.sortBy
          : 'razaoSocial';
      const [data, total] = await Promise.all([
        tx.cliente.findMany({
          where,
          include: { vendedor: VENDEDOR_SELECT },
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: query.sortOrder },
        }),
        tx.cliente.count({ where }),
      ]);
      return buildPaginatedResult(data, total, query);
    });
  }

  /**
   * Responde **uma única pergunta**: este cliente já existe na base, e de quem
   * é a carteira?
   *
   * É a **exceção deliberada** ao escopo de carteira, e existe por um problema
   * real: sem ela, o vendedor que prospecta uma empresa que já é cliente de um
   * colega não tem como descobrir isso — a busca normal simplesmente não
   * retorna nada, e ele gasta a visita. Ver `buscar_cliente` (com escopo) para
   * o caminho normal.
   *
   * O que a torna segura é o que ela **não** devolve. Só identificação e
   * titularidade: nada de valores, limite, condição de pagamento, contato,
   * histórico ou id utilizável nas outras ferramentas. Quem está fora da
   * carteira aparece como "existe e é do fulano", e para por aí.
   *
   * Ao ampliar o retorno daqui, lembre que este método **ignora o escopo de
   * propósito** — todo campo novo vira dado de carteira alheia visível para o
   * vendedor.
   */
  async verificarTitularidade(
    empresaId: string,
    user: AuthenticatedUser,
    busca: string,
  ) {
    const termo = busca.trim();
    // Busca curta viraria varredura da base inteira, que é justamente o que
    // esta exceção não pode virar.
    if (termo.length < 3) {
      throw new BadRequestException(
        'Informe ao menos 3 caracteres do nome, CNPJ ou código do cliente.',
      );
    }

    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);

      const clientes = await tx.cliente.findMany({
        // Sem filtro de vendedor: é o ponto do método.
        where: {
          empresaId,
          deletedAt: null,
          ...filtroBuscaTermos(termo, [
            'razaoSocial',
            'nomeFantasia',
            'codigoErp',
            'cnpjCpf',
          ]),
        },
        select: {
          id: true,
          razaoSocial: true,
          nomeFantasia: true,
          codigoErp: true,
          municipio: true,
          uf: true,
          ativo: true,
          vendedorId: true,
          vendedor: { select: { nome: true, codigoErp: true } },
        },
        orderBy: { razaoSocial: 'asc' },
        // Teto baixo: serve para conferir um cliente, não para listar a base.
        take: 5,
      });

      return {
        encontrados: clientes.length,
        clientes: clientes.map((c) => {
          const meu =
            escopo === null ||
            (!!c.vendedorId && escopo.includes(c.vendedorId));
          return {
            razaoSocial: c.razaoSocial,
            nomeFantasia: c.nomeFantasia,
            codigoErp: c.codigoErp,
            municipio: c.municipio,
            uf: c.uf,
            ativo: c.ativo,
            // Objeto, não string: é o formato que a fronteira de dados do
            // agente reconhece para trocar o nome pela referência opaca
            // (ver `anonimizar-agente.ts`).
            vendedor: c.vendedor,
            naSuaCarteira: meu,
            // O id só sai quando o cliente é da carteira: ele é a chave das
            // outras ferramentas, e devolvê-lo aqui abriria por tabela o
            // acesso que este método existe para não dar.
            clienteId: meu ? c.id : null,
          };
        }),
      };
    });
  }

  /**
   * O mesmo recorte de `verificarTitularidade`, mas a partir do **CNPJ** e com
   * projeção mínima.
   *
   * Existe para a consulta de CNPJ do agente: ali a identificação já vem da
   * Receita Federal, e o que falta saber é se a casa já atende essa empresa,
   * se o cadastro está ativo e de quem ele é. Por isso **não devolve razão
   * social nem nome fantasia** — repetir o nosso cadastro seria mandar ao
   * provedor um dado que a fonte pública já respondeu.
   *
   * Como em `verificarTitularidade`, a busca não filtra por carteira (é o
   * ponto: descobrir que o cliente é de outro vendedor antes de prospectar),
   * mas o `clienteId` — a chave das outras ferramentas — só sai quando o
   * cliente está no alcance de quem perguntou.
   */
  async titularidadePorCnpj(
    empresaId: string,
    user: AuthenticatedUser,
    cnpjBruto: string,
  ) {
    const cnpj = (cnpjBruto ?? '').replace(/\D/g, '');
    if (cnpj.length !== 14) {
      throw new BadRequestException('Informe um CNPJ de 14 dígitos.');
    }

    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);

      // Comparação por dígitos, no banco: o CNPJ chega do ERP como está lá —
      // com ou sem máscara — e comparar a string crua erraria o cadastro
      // formatado, que é o caso em que a resposta "não é cliente" seria mais
      // cara (o vendedor prospecta quem já é de alguém).
      const achados = await tx.$queryRaw<{ id: string }[]>`
        SELECT c."id"
        FROM "clientes" c
        WHERE c."empresaId" = ${empresaId}
          AND c."deletedAt" IS NULL
          AND regexp_replace(COALESCE(c."cnpjCpf", ''), '[^0-9]', '', 'g') = ${cnpj}
        LIMIT 5
      `;
      if (achados.length === 0) {
        return { jaECliente: false, encontrados: 0, clientes: [] };
      }

      const clientes = await tx.cliente.findMany({
        where: { id: { in: achados.map((a) => a.id) } },
        select: {
          id: true,
          codigoErp: true,
          ativo: true,
          vendedorId: true,
          vendedor: { select: { nome: true, codigoErp: true } },
        },
        orderBy: { codigoErp: 'asc' },
      });

      return {
        jaECliente: true,
        encontrados: clientes.length,
        clientes: clientes.map((c) => {
          const meu =
            escopo === null ||
            (!!c.vendedorId && escopo.includes(c.vendedorId));
          return {
            codigoErp: c.codigoErp,
            ativo: c.ativo,
            // Objeto, e não string: é o formato que a fronteira de dados do
            // agente reconhece para trocar o nome pela referência opaca.
            vendedor: c.vendedor,
            naSuaCarteira: meu,
            clienteId: meu ? c.id : null,
          };
        }),
      };
    });
  }

  async findOne(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    paraOrcamento = false,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = paraOrcamento
        ? await resolverEscopoOrcamentos(tx, empresaId, user)
        : await resolverEscopoVendedores(tx, empresaId, user);
      const cliente = await tx.cliente.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
        include: DETALHE_INCLUDE,
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');

      return cliente;
    });
  }

  /**
   * Contatos do cliente — a pessoa, não o número nem o login. É o mesmo
   * cadastro que o Portal do Cliente usa para dar acesso e que a tela de
   * atendimento vincula ao número do WhatsApp.
   */
  /**
   * `ignorarEscopo`: só o atendimento de WhatsApp passa `true`, depois de ele
   * mesmo ter autorizado o cliente (vendedor com "atende outras carteiras").
   */
  listarContatos(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    ignorarEscopo = false,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.exigirClienteNoEscopo(
        tx,
        empresaId,
        user,
        clienteId,
        ignorarEscopo,
      );
      const contatos = await tx.clienteContato.findMany({
        where: { empresaId, clienteId },
        orderBy: [{ principal: 'desc' }, { nome: 'asc' }],
        include: { credencial: { select: { id: true } } },
      });
      return contatos.map(({ credencial, ...contato }) => ({
        ...contato,
        temAcessoPortal: Boolean(credencial),
      }));
    });
  }

  /**
   * Cadastra um contato do cliente. Os contatos são os quatro do ERP (A1_CT*01
   * a 04): o novo entra no primeiro campo livre, pela fila de alterações
   * (aplicada direto), e volta ao ERP. Com os quatro ocupados, é recusado —
   * criar um quinto só na plataforma daria um contato que o ERP desconhece.
   */
  criarContato(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    input: ClienteContatoCreate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.exigirClienteNoEscopo(tx, empresaId, user, clienteId);
      const cliente = await tx.cliente.findFirstOrThrow({
        where: { id: clienteId, empresaId },
      });
      const campos = cliente as unknown as Record<string, unknown>;
      const email = input.email.trim().toLowerCase();
      const posicao = [1, 2, 3, 4].find(
        (p) =>
          !texto(campos[`contato${p}Nome`]) &&
          !texto(campos[`contato${p}Telefone`]) &&
          !texto(campos[`contato${p}Email`]),
      );
      if (!posicao) {
        throw new ConflictException(
          'Este cliente já tem os quatro contatos do cadastro. Altere um deles na aba Contatos.',
        );
      }
      const igual = [1, 2, 3, 4].some(
        (p) => texto(campos[`contato${p}Email`]).toLowerCase() === email,
      );
      if (igual) {
        throw new BadRequestException(
          'Este cliente já tem um contato com esse e-mail',
        );
      }
      const numero = input.celular ?? input.telefone ?? null;
      await this.alteracoes.registrar(tx, {
        empresaId,
        clienteId,
        atual: campos,
        input: {
          [`contato${posicao}Nome`]: input.nome.slice(0, 50),
          [`contato${posicao}Email`]: email,
          [`contato${posicao}Telefone`]: numero ? numero.slice(0, 15) : '',
          [`contato${posicao}Whatsapp`]: Boolean(input.celular),
        },
        origem: 'manual',
        autorId: user.id,
        aplicarDireto: true,
        justificativa: 'Novo contato do cliente',
        registrarNaAgenda: false,
      });
      const contato = await tx.clienteContato.findFirstOrThrow({
        where: { empresaId, clienteId, origem: 'erp', posicaoErp: posicao },
      });
      return { ...contato, temAcessoPortal: false };
    });
  }

  /**
   * Pessoa do cadastro que o vínculo do WhatsApp usa: um dos quatro contatos do
   * ERP (A1_CT*01 a 04).
   *
   * - Contato informado: precisa ser um dos quatro. Se está sem número, o número
   *   atendido passa a constar nele (telefone e "é WhatsApp"); número já
   *   preenchido não é sobrescrito.
   * - Nenhum informado e os quatro vazios: o vínculo preenche o primeiro, com o
   *   nome e o número da conversa.
   * - Nenhum informado e algum já preenchido: o número fica sem pessoa — não se
   *   adivinha quem é.
   *
   * A gravação passa pela fila de alterações (aplicada direto), então fica no
   * histórico do cliente e volta ao ERP como qualquer outra mudança no cadastro.
   */
  async contatoErpDoVinculo(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    contatoId: string | null,
    numero: string | null,
    nomeSugerido: string | null,
  ) {
    const select = {
      id: true,
      nome: true,
      email: true,
      celular: true,
    } as const;
    const cliente = await tx.cliente.findFirst({
      where: { id: clienteId, empresaId },
    });
    if (!cliente) throw new NotFoundException('Cliente não encontrado');
    const campos = cliente as unknown as Record<string, unknown>;
    // O ERP guarda o número sem o código do país.
    const local = numero ? numero.replace(/^55(?=\d{10,11}$)/, '') : null;

    const gravar = async (posicao: number, dados: Record<string, unknown>) => {
      await this.alteracoes.registrar(tx, {
        empresaId,
        clienteId,
        atual: campos,
        input: dados,
        origem: 'manual',
        autorId: user.id,
        aplicarDireto: true,
        justificativa: 'Vínculo de WhatsApp',
        registrarNaAgenda: false,
      });
      return tx.clienteContato.findFirst({
        where: { empresaId, clienteId, origem: 'erp', posicaoErp: posicao },
        select,
      });
    };

    if (contatoId) {
      const contato = await tx.clienteContato.findFirst({
        where: { id: contatoId, empresaId, clienteId, ativo: true },
        select: { ...select, origem: true, posicaoErp: true },
      });
      if (!contato) {
        throw new NotFoundException(
          'Contato não encontrado no cadastro deste cliente.',
        );
      }
      if (contato.origem !== 'erp' || !contato.posicaoErp) {
        throw new BadRequestException(
          'Escolha um dos contatos do cadastro do cliente (contatos 1 a 4).',
        );
      }
      const p = contato.posicaoErp;
      const semNumero = !texto(campos[`contato${p}Telefone`]);
      if (semNumero && local) {
        return (
          (await gravar(p, {
            [`contato${p}Telefone`]: local,
            [`contato${p}Whatsapp`]: true,
          })) ?? contato
        );
      }
      return contato;
    }

    const vazios = [1, 2, 3, 4].every(
      (p) =>
        !texto(campos[`contato${p}Nome`]) &&
        !texto(campos[`contato${p}Telefone`]) &&
        !texto(campos[`contato${p}Email`]),
    );
    if (!vazios || !local) return null;
    return gravar(1, {
      contato1Nome:
        (nomeSugerido ?? '').trim().slice(0, 50) || 'Contato WhatsApp',
      contato1Telefone: local,
      contato1Whatsapp: true,
    });
  }

  private async exigirClienteNoEscopo(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    ignorarEscopo = false,
  ) {
    const escopo = ignorarEscopo
      ? null
      : await resolverEscopoVendedores(tx, empresaId, user);
    const cliente = await tx.cliente.findFirst({
      where: {
        id: clienteId,
        empresaId,
        deletedAt: null,
        ...(escopo ? { vendedorId: { in: escopo } } : {}),
      },
      select: { id: true },
    });
    if (!cliente) throw new NotFoundException('Cliente não encontrado');
    return cliente;
  }

  async create(
    empresaId: string,
    user: AuthenticatedUser,
    input: ClienteCreate,
    /** "Transformar em cliente": o lead de onde o cadastro saiu. */
    leadId?: string,
  ) {
    // Coordenadas pelo Google antes da transação: a consulta é HTTP e não
    // segura conexão do banco. Entram na inclusão e vão ao ERP com ela.
    const geo = await this.geo.aoSalvar(empresaId, null, input);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      this.validarVendedorNoEscopo(escopo, input.vendedorId ?? null);
      await this.normalizarConcorrencia(
        tx,
        empresaId,
        { concorrenteId: null },
        input,
      );
      const criado = await tx.cliente.create({
        data: {
          ...(this.limpar(input) as object),
          ...(geo.coordenadas ?? {}),
          ...(geo.consultou ? { coordenadasConsultadasEm: new Date() } : {}),
          empresaId,
          createdBy: user.id,
          updatedBy: user.id,
        } as never,
      });
      await sincronizarContatosErp(tx, empresaId, criado, user.id);
      await converterLeadsDoCliente(tx, {
        empresaId,
        clienteId: criado.id,
        cnpjCpf: criado.cnpjCpf,
        leadId: leadId ?? null,
        usuarioId: user.id,
        origem: 'tela',
      });
      // Cliente novo vai ao ERP: a fila leva todos os campos que a SA1 recebe e o
      // ERP devolve a chave e o codigoErp na confirmação (PATCH .../aplicada).
      await tx.clienteEnvioErp.create({
        data: {
          empresaId,
          clienteId: criado.id,
          campos: Object.keys(CAMPOS_ENVIO_ERP),
          operacao: 'incluir',
        },
      });
      return criado;
    });
  }

  /**
   * Editar cliente não grava direto: passa pela fila de aprovação
   * (ClienteAlteracoesService). Quem tem `clientes.aprovar` aplica na hora, mas
   * ainda deixa a solicitação registrada como autoaprovada — assim o histórico
   * cobre toda alteração, sem exceção silenciosa.
   *
   * Por isso a resposta é discriminada: `{ aplicado: true, cliente }` ou
   * `{ aplicado: false, solicitacao }`.
   */
  async update(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: ClienteUpdate,
  ) {
    // Reforço server-side da config de campos editáveis (apps/api/src/modules/
    // cliente-campo-config/) — mesmo que alguém tente forçar via API direto,
    // não só via UI, um campo travado é ignorado aqui ("se vazio" só passa
    // enquanto o cadastro não tem valor — ver abaixo, depois de ler o cliente).
    const config = await this.campoConfig.obterConfig(empresaId);

    const aplicarDireto = this.alteracoes.usuarioAprova(user);

    // Coordenadas pelo Google (decisão de 16/11/2026), antes da transação: a
    // consulta é HTTP. Lê o cadastro só para saber se o endereço mudou; o
    // escopo é conferido de novo lá dentro, como sempre.
    const antes = await this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      return tx.cliente.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
        select: {
          endereco: true,
          bairro: true,
          municipio: true,
          uf: true,
          cep: true,
          latitude: true,
          longitude: true,
          coordenadasConsultadasEm: true,
        },
      });
    });
    const geo = antes
      ? await this.geo.aoSalvar(empresaId, antes, input)
      : { consultou: false, coordenadas: null };

    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const cliente = await tx.cliente.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');
      const atualCampos = cliente as Record<string, unknown>;
      // Contato vazio se preenche mesmo que a configuração bloqueie o campo
      // (decisão do usuário, 2026-12-09 — ver preenchimento-livre.ts).
      const inputPermitido = Object.fromEntries(
        Object.entries(input).filter(
          ([campo]) =>
            contatoVazioNoCadastro(atualCampos, campo) ||
            !campoClienteTravado(config, campo, atualCampos[campo]),
        ),
      ) as ClienteUpdate;
      this.validarVendedorNoEscopo(escopo, inputPermitido.vendedorId);
      await this.normalizarConcorrencia(tx, empresaId, cliente, inputPermitido);

      // Coordenada do Google (decisão de 16/11/2026):
      // - estava vazia → preenchimento, aplicado direto (sem aprovação), em
      //   registro próprio com origem `geocodificacao`;
      // - substitui uma existente (o endereço mudou) → vai junto do endereço,
      //   na mesma solicitação, e é aprovada ou recusada com ele.
      // Nos dois casos vai ao ERP pela fila, e entra depois do filtro de
      // campos travados — não foi a pessoa que digitou.
      const vazia = coordenadaVazia(cliente.latitude, cliente.longitude);
      const limpo = this.limpar(inputPermitido);
      // Coordenada posta pela pessoa (pin no mapa, "usar minha localização",
      // digitada) que preenche uma vazia ou 0/0 entra direto, mesmo para quem
      // não aprova; trocar uma existente segue na solicitação (decisão de
      // 20/11/2026, docs/planos/2026-11-20-mapas-clientes-rotas.md).
      const lat = limpo.latitude as number | null | undefined;
      const lng = limpo.longitude as number | null | undefined;
      const coordenadaPreenchida =
        vazia && !aplicarDireto && !coordenadaVazia(lat, lng)
          ? { latitude: lat!, longitude: lng! }
          : null;
      if (coordenadaPreenchida) {
        delete limpo.latitude;
        delete limpo.longitude;
      }
      // Contato vazio e concorrência gravam direto, em registro próprio, para
      // quem não aprova; o resto segue para a aprovação (2026-12-09).
      const { livres, resto } = aplicarDireto
        ? { livres: {}, resto: limpo }
        : separarPreenchimentoLivre(atualCampos, limpo);
      if (Object.keys(livres).length > 0) {
        await this.alteracoes.registrar(tx, {
          empresaId,
          clienteId: id,
          atual: cliente,
          input: livres,
          origem: 'manual',
          autorId: user.id,
          aplicarDireto: true,
          justificativa:
            'Contato vazio preenchido ou concorrência (sem aprovação)',
          registrarNaAgenda: false,
        });
      }
      const registro = await this.alteracoes.registrar(tx, {
        empresaId,
        clienteId: id,
        atual: cliente,
        input: {
          ...resto,
          ...(vazia ? {} : (geo.coordenadas ?? {})),
        },
        origem: 'manual',
        autorId: user.id,
        aplicarDireto,
      });
      if (coordenadaPreenchida) {
        await this.alteracoes.registrar(tx, {
          empresaId,
          clienteId: id,
          atual: cliente,
          input: coordenadaPreenchida,
          origem: 'manual',
          autorId: user.id,
          aplicarDireto: true,
          justificativa: 'Coordenada preenchida pelo usuário (estava vazia)',
          registrarNaAgenda: false,
        });
      }
      if (geo.coordenadas && vazia) {
        await this.alteracoes.registrar(tx, {
          empresaId,
          clienteId: id,
          atual: cliente,
          input: geo.coordenadas,
          origem: 'geocodificacao',
          autorId: user.id,
          aplicarDireto: true,
          justificativa: 'Coordenadas pelo Google ao salvar (estavam vazias)',
          registrarNaAgenda: false,
        });
      }
      if (geo.consultou) {
        await tx.cliente.update({
          where: { id },
          data: { coordenadasConsultadasEm: new Date() },
        });
      }

      if (registro.resultado === 'pendente') {
        const solicitacao = await tx.clienteAlteracao.findUniqueOrThrow({
          where: { id: registro.solicitacaoId },
          include: {
            cliente: { select: { razaoSocial: true, codigoErp: true } },
          },
        });
        return {
          aplicado: false as const,
          solicitacao,
          // Gravados na hora, fora da aprovação (contato vazio, concorrência).
          preenchidosDireto: Object.keys(livres),
        };
      }

      // 'aplicado' e 'sem-mudanca' devolvem o cliente — no segundo caso, o
      // payload não mudava nada e nada foi gravado.
      const atualizado = await tx.cliente.findUniqueOrThrow({
        where: { id },
        include: DETALHE_INCLUDE,
      });
      return { aplicado: true as const, cliente: atualizado };
    });
  }

  /**
   * Complemento pela Posição de Cliente (decisão do usuário, 2026-12-10):
   * quem vê a Posição grava a concorrência e preenche contato vazio, sem
   * `clientes.editar` e sem aprovação. Só esses campos (o contrato recusa o
   * resto) e só no que está vazio: contato que já tem valor é recusado aqui —
   * trocar continua no cadastro, pela aprovação. Mesma carteira da Posição.
   */
  async complementar(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: ClienteComplemento,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const cliente = await tx.cliente.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');
      const atualCampos = cliente as Record<string, unknown>;
      const entrada = { ...input } as ClienteUpdate;
      await this.normalizarConcorrencia(tx, empresaId, cliente, entrada);
      const limpo = this.limpar(entrada);
      const { livres, resto } = separarPreenchimentoLivre(atualCampos, limpo);
      // Em `resto` sobra contato vazio→vazio (nada a fazer) ou contato que já
      // tem valor no cadastro (não é complemento).
      const jaPreenchidos = Object.keys(resto).filter(
        (campo) =>
          !contatoVazioNoCadastro(atualCampos, campo) &&
          contatoPreenchido(campo, resto[campo]),
      );
      if (jaPreenchidos.length > 0) {
        throw new BadRequestException(
          `Campo já preenchido no cadastro: ${jaPreenchidos.join(', ')}. ` +
            'Para trocar, peça a alteração pelo cadastro do cliente.',
        );
      }
      if (Object.keys(livres).length > 0) {
        await this.alteracoes.registrar(tx, {
          empresaId,
          clienteId: id,
          atual: cliente,
          input: livres,
          origem: 'manual',
          autorId: user.id,
          aplicarDireto: true,
          justificativa:
            'Contato vazio preenchido ou concorrência (Posição de Cliente)',
          registrarNaAgenda: false,
        });
      }
      return tx.cliente.findUniqueOrThrow({
        where: { id },
        include: DETALHE_INCLUDE,
      });
    });
  }

  async remove(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const cliente = await tx.cliente.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');
      // Cliente que veio do ERP ou está integrado a ele não se exclui aqui
      // (decisão de 30/09/2026): o ERP é a origem, e a próxima carga o traria
      // de volta — ou, pior, o orçamento/título dele perderia o cadastro. A
      // marca da integração é a `chave` (FILIAL-COD) ou o código ERP.
      if (cliente.chave || cliente.codigoErp) {
        throw new ConflictException(
          'Este cliente vem do ERP (ou está integrado a ele) e não pode ser excluído aqui. Inative-o, ou exclua no ERP.',
        );
      }
      return tx.cliente.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: user.id, ativo: false },
      });
    });
  }

  /**
   * Mix de produtos comprados pelo cliente (código, descrição, última
   * compra, preço/desconto praticados na compra mais recente, preço vigente
   * na tabela de preço do cliente). Compartilhado entre Posição de Cliente
   * (aba Mix, read-only) e Orçamento (aba Mix, com "adicionar ao orçamento"
   * usando esses mesmos valores/%).
   */
  private async mixProdutos(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
    tabelaPrecoId: string | null,
  ) {
    const mixGrupos = await tx.notaSaidaItem.groupBy({
      by: ['produtoId'],
      where: {
        clienteId,
        empresaId,
        deletedAt: null,
        produtoId: { not: null },
        notaSaida: NOTA_DE_VENDA,
      },
      _max: { dtEmissao: true },
    });

    const produtoIds = mixGrupos
      .map((g) => g.produtoId)
      .filter((id): id is string => id !== null);
    const [produtos, itensTabelaPreco, ultimosItens] = await Promise.all([
      tx.produto.findMany({
        where: { id: { in: produtoIds } },
        select: {
          id: true,
          codigoErp: true,
          descricao: true,
          unidade: true,
          ativo: true,
        },
      }),
      tabelaPrecoId
        ? tx.tabelaPrecoItem.findMany({
            where: {
              tabelaPrecoId,
              produtoId: { in: produtoIds },
              deletedAt: null,
            },
            select: { produtoId: true, preco: true },
          })
        : Promise.resolve([] as { produtoId: string; preco: number }[]),
      // Preço/desconto praticados na última compra de cada produto — casa
      // (produtoId, dtEmissao) com o máximo já apurado no groupBy acima
      // (não dá pra pedir "o vlrUnitario da linha mais recente" direto num
      // groupBy).
      produtoIds.length
        ? tx.notaSaidaItem.findMany({
            where: {
              clienteId,
              empresaId,
              deletedAt: null,
              notaSaida: NOTA_DE_VENDA,
              OR: mixGrupos
                .filter((g) => g.produtoId && g._max.dtEmissao)
                .map((g) => ({
                  produtoId: g.produtoId,
                  dtEmissao: g._max.dtEmissao,
                })),
            },
            select: {
              produtoId: true,
              vlrUnitario: true,
              percDesconto: true,
            },
          })
        : Promise.resolve(
            [] as {
              produtoId: string | null;
              vlrUnitario: number;
              percDesconto: number | null;
            }[],
          ),
    ]);
    const produtoPorId = new Map(produtos.map((p) => [p.id, p]));
    const precoPorProduto = new Map(
      itensTabelaPreco.map((i) => [i.produtoId, i.preco]),
    );
    const ultimoPorProduto = new Map<
      string,
      { vlrUnitario: number; percDesconto: number | null }
    >();
    for (const item of ultimosItens) {
      if (item.produtoId && !ultimoPorProduto.has(item.produtoId)) {
        ultimoPorProduto.set(item.produtoId, {
          vlrUnitario: item.vlrUnitario,
          percDesconto: item.percDesconto,
        });
      }
    }

    return mixGrupos
      .map((g) => {
        const produto = g.produtoId ? produtoPorId.get(g.produtoId) : undefined;
        const ultimo = g.produtoId
          ? ultimoPorProduto.get(g.produtoId)
          : undefined;
        return {
          produtoId: g.produtoId as string,
          codigoErp: produto?.codigoErp ?? '—',
          descricao: produto?.descricao ?? '—',
          unidade: produto?.unidade ?? null,
          ultimaCompra: g._max.dtEmissao,
          ultimoPrecoUnitario: ultimo?.vlrUnitario ?? null,
          ultimoDesconto: ultimo?.percDesconto ?? null,
          precoTabela: g.produtoId
            ? (precoPorProduto.get(g.produtoId) ?? null)
            : null,
          ativo: produto?.ativo ?? true,
        };
      })
      .sort((a, b) => {
        const dataA = a.ultimaCompra ? a.ultimaCompra.getTime() : 0;
        const dataB = b.ultimaCompra ? b.ultimaCompra.getTime() : 0;
        return dataB - dataA;
      });
  }

  /**
   * Mix de produtos do cliente, isolado da Posição de Cliente completa —
   * usado pela aba "Mix" do formulário de Orçamento (adicionar item usando
   * valores/% da última venda).
   */
  async mix(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
    paraOrcamento = false,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `paraOrcamento`: dentro do orçamento vale o escopo do orçamento — quem
      // "atende outras carteiras" pode orçar o cliente, então vê o mix dele.
      const escopo = paraOrcamento
        ? await resolverEscopoOrcamentos(tx, empresaId, user)
        : await resolverEscopoVendedores(tx, empresaId, user);
      const filtroEscopo = escopo ? { vendedorId: { in: escopo } } : {};
      const cliente = await tx.cliente.findFirst({
        where: { id: clienteId, empresaId, deletedAt: null, ...filtroEscopo },
        select: { tabelaPrecoId: true },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');
      return this.mixProdutos(
        tx,
        empresaId,
        clienteId,
        await resolverTabelaPrecoCliente(tx, empresaId, clienteId),
      );
    });
  }

  /**
   * Posição de Cliente: tela agrupada (cliente + notas de saída + títulos a
   * receber + mix de produtos comprados), cada bloco ligado ao registro
   * detalhado correspondente (nota, produto). Read-only — os dados entram
   * pelo import do ERP.
   */
  async posicao(empresaId: string, user: AuthenticatedUser, clienteId: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const filtroEscopo = escopo ? { vendedorId: { in: escopo } } : {};

      const cliente = await tx.cliente.findFirst({
        where: { id: clienteId, empresaId, deletedAt: null, ...filtroEscopo },
        include: {
          vendedor: VENDEDOR_SELECT,
          tabelaPreco: TABELA_PRECO_SELECT,
          concorrente: { select: { id: true, nome: true } },
        },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');

      // A posição informa o vínculo com o WhatsApp somente quando o usuário
      // pode abrir a conversa. É o mesmo recorte da Central de Atendimento:
      // a instância do próprio usuário (`sessaoDoUsuarioWhere`).
      const podeVerWhatsapp =
        user.isAdmin ||
        user.permissoes.includes('whatsapp-conversas.visualizar');
      const sessaoWa = podeVerWhatsapp
        ? await sessaoDoUsuarioWhere(tx, empresaId, user)
        : null;
      const conversasWhatsapp = sessaoWa
        ? await tx.whatsappConversa.findMany({
            where: { clienteId, empresaId, sessao: sessaoWa },
            orderBy: [{ arquivada: 'asc' }, { ultimaMensagemEm: 'desc' }],
            select: {
              id: true,
              contato: {
                select: {
                  id: true,
                  nomeExibicao: true,
                  tipo: true,
                  telefoneNormalizado: true,
                  email: true,
                  fotoUrl: true,
                },
              },
            },
          })
        : [];

      // Escopo já foi verificado acima via cliente.vendedorId — não reaplicar
      // filtroEscopo nas notas/títulos, pois o vendedorId de cada um deles é
      // "quem executou aquele registro" (pode divergir do vendedor titular
      // do cliente) e não deve restringir a visibilidade de dados de um
      // cliente que o usuário já está autorizado a ver.
      const [notas, comodatos, devolucoes, titulos, mix] = await Promise.all([
        // Só o histórico de venda efetiva (ver NOTA_DE_VENDA): nota inativa
        // (cancelada no ERP), devolução/remessa e comodato não entram nem na
        // lista nem no resumo — o legado tem muita nota inativa zerada, que
        // só polui a consulta.
        tx.notaSaida.findMany({
          where: { clienteId, empresaId, ...NOTA_DE_VENDA },
          include: { vendedor: VENDEDOR_SELECT },
          orderBy: { dtEmissao: 'desc' },
        }),
        // Comodato tem aba própria: é remessa, não venda. Aqui não se filtra
        // por tipo — o que interessa é a movimentação de comodato do cliente,
        // inclusive uma eventual devolução.
        tx.notaSaida.findMany({
          where: {
            clienteId,
            empresaId,
            deletedAt: null,
            ativo: true,
            comodato: true,
          },
          include: { vendedor: VENDEDOR_SELECT },
          orderBy: { dtEmissao: 'desc' },
        }),
        // Devoluções: a nota que o cliente emitiu de volta, que no ERP entra
        // pela SF1 com `tipo = 'D'` (ver NotaEntrada). Aba própria, como o
        // comodato, e pelo mesmo motivo — não é venda, e somar no total da
        // aba de notas distorceria o "total comprado".
        //
        // Aqui não se filtra por permissão de `notas-entrada`: quem já
        // enxerga o histórico deste cliente enxerga o que ele devolveu. A
        // devolução não carrega custo de compra — carrega o preço de venda
        // que voltou, que quem atende o cliente já conhece.
        tx.notaEntrada.findMany({
          where: {
            clienteId,
            empresaId,
            deletedAt: null,
            ativo: true,
            tipo: 'D',
          },
          include: {
            itens: {
              where: { deletedAt: null },
              orderBy: { item: 'asc' },
              include: {
                produto: {
                  select: {
                    id: true,
                    codigoErp: true,
                    descricao: true,
                    unidade: true,
                  },
                },
              },
            },
          },
          orderBy: { dtEmissao: 'desc' },
        }),
        tx.tituloReceber.findMany({
          // Título inativo no ERP é cancelado/estornado e não representa
          // cobrança. Não pode aparecer na aba nem compor saldo em aberto.
          where: { clienteId, empresaId, deletedAt: null, ativo: true },
          orderBy: { vencimento: 'desc' },
        }),
        // Preço de tabela do mix segue a mesma regra do orçamento: tabela do
        // cadastro quando válida, senão a padrão de capital/interior.
        resolverTabelaPrecoCliente(tx, empresaId, clienteId).then((tabelaId) =>
          this.mixProdutos(tx, empresaId, clienteId, tabelaId),
        ),
      ]);
      const equipamentos = await this.equipamentosEmComodato(
        tx,
        empresaId,
        clienteId,
      );

      // Conta de cobrança padrão: decide se o título sem conta própria pode
      // oferecer 2ª via de boleto. Uma consulta para a página toda, não uma
      // por título (ver `podeEmitirBoleto`).
      const temContaPadrao = !!(await tx.contaBancaria.findFirst({
        where: { empresaId, deletedAt: null, ativo: true, padrao: true },
        select: { id: true },
      }));

      // Corte na meia-noite: "Títulos vencidos" soma só quem venceu antes de
      // hoje — quem vence hoje ainda conta como em aberto.
      const hoje = inicioDoDia();
      const calendario = await carregarCalendarioUtil(tx, empresaId);
      const titulosComStatus = titulos.map((titulo) => ({
        ...titulo,
        vencimentoEfetivo: calendario.vencimento(titulo.vencimento),
        status: calcularStatusTituloReceber(
          { ...titulo, vencimento: calendario.vencimento(titulo.vencimento) },
          hoje,
        ),
        temBoleto: podeEmitirBoleto(
          { ...titulo, vencimento: calendario.vencimento(titulo.vencimento) },
          temContaPadrao,
          hoje,
        ),
      }));
      const titulosAbertos = titulosComStatus.filter(
        (t) => t.status !== 'baixado',
      );
      const resumo = {
        totalNotas: notas.length,
        totalComprado: notas.reduce((acc, n) => acc + n.vlrBruto, 0),
        totalTitulosAberto: titulosAbertos.reduce((acc, t) => acc + t.saldo, 0),
        totalTitulosVencido: titulosAbertos
          .filter((t) => t.status === 'vencido')
          .reduce((acc, t) => acc + t.saldo, 0),
        // Contadores da aba de devoluções. **Não** abatem `totalComprado`: o
        // que responde por devolução nas apurações continua sendo o `vlrDev`
        // da própria nota de venda, e descontar aqui também contaria a mesma
        // devolução duas vezes.
        totalDevolucoes: devolucoes.length,
        totalDevolvido: devolucoes.reduce((acc, n) => acc + n.vlrBruto, 0),
      };

      return {
        cliente,
        whatsapp: Array.from(
          new Map(
            conversasWhatsapp.map((conversa) => [
              conversa.contato.id,
              {
                conversaId: conversa.id,
                nome: conversa.contato.nomeExibicao,
                tipo: conversa.contato.tipo,
                telefone: conversa.contato.telefoneNormalizado,
                email: conversa.contato.email,
                fotoUrl: conversa.contato.fotoUrl,
              },
            ]),
          ).values(),
        ),
        resumo,
        // A flag de XML vem do mesmo helper das rotinas de Notas de Saída — a
        // tela de posição oferece o mesmo botão de 2ª via e não pode divergir.
        notas: notas.map(comFlagXml),
        comodatos: comodatos.map(comFlagXml),
        devolucoes,
        titulos: titulosComStatus,
        mix,
        equipamentos,
      };
    });
  }

  /**
   * Aba Equipamentos: os itens de comodato do cliente, somados por produto.
   *
   * Entra o **item** marcado, e não a nota: o dispenser que foi junto numa
   * nota de venda também está com o cliente.
   *
   * - enviada: itens de remessa (saída, CFOP 5908/6908);
   * - devolvida: itens das notas de retorno do cliente (entrada, CFOP
   *   1909/2909), **pelo produto**. A nota de retorno não diz qual remessa
   *   devolve, e não precisa: o saldo é do produto (decisão do usuário,
   *   2026-10-07). Conferido contra o D2_QTDEDEV das remessas: bate em 93%
   *   dos pares cliente × produto, e a diferença é retorno sem baixa na
   *   remessa.
   *
   * Produto que voltou sem remessa nas notas (envio anterior à base, ou
   * produto trocado no retorno) aparece com saldo negativo — esconder seria
   * pior: é justamente a inconsistência que alguém precisa olhar.
   *
   * As baixas vigentes saem do saldo (ver ComodatoBaixa), e `semConsumo` é o
   * aviso da lista, pela mesma expressão (`comprouAplicavelSql`).
   */
  private async equipamentosEmComodato(
    tx: TenantTx,
    empresaId: string,
    clienteId: string,
  ) {
    const linhas = await tx.$queryRaw<
      {
        produtoId: string | null;
        codigoErp: string | null;
        descricao: string | null;
        unidade: string | null;
        categoria: string | null;
        enviada: number;
        devolvida: number;
        baixada: number;
        ultimaRemessa: Date | null;
        totalNotas: number;
        totalAplicaveis: number;
        ultimaCompraAplicavel: Date | null;
        comprouAplicavel: boolean;
      }[]
    >`
      WITH enviado AS (
        SELECT i."produtoId",
               SUM(i."quantidade") AS "qtd",
               MAX(i."dtEmissao") AS "ultimaRemessa",
               COUNT(DISTINCT i."notaSaidaId") AS "totalNotas"
          FROM "notas_saida_itens" i
          JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
         WHERE i."empresaId" = ${empresaId}
           AND i."clienteId" = ${clienteId}
           AND i."comodato" = true
           AND i."deletedAt" IS NULL AND i."ativo" = true
           AND n."deletedAt" IS NULL AND n."ativo" = true
         GROUP BY i."produtoId"
      ), devolvido AS (
        SELECT i."produtoId", SUM(i."quantidade") AS "qtd"
          FROM "notas_entrada_itens" i
          JOIN "notas_entrada" n ON n."id" = i."notaEntradaId"
         WHERE i."empresaId" = ${empresaId}
           AND i."clienteId" = ${clienteId}
           AND i."comodato" = true
           AND i."deletedAt" IS NULL AND i."ativo" = true
           AND n."deletedAt" IS NULL AND n."ativo" = true
         GROUP BY i."produtoId"
      ), baixado AS (
        SELECT b."produtoId", SUM(b."quantidade") AS "qtd"
          FROM "comodato_baixas" b
         WHERE b."empresaId" = ${empresaId} AND b."clienteId" = ${clienteId}
           AND b."desfeitaEm" IS NULL
         GROUP BY b."produtoId"
      ), aplicavel AS (
        SELECT r."produtoId", COUNT(*) AS "total", MAX(u."dt") AS "ultima"
          FROM "produto_relacionados" r
          LEFT JOIN LATERAL (
            SELECT MAX(i."dtEmissao") AS "dt"
              FROM "notas_saida_itens" i
              JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
             WHERE i."empresaId" = ${empresaId} AND i."clienteId" = ${clienteId}
               AND i."produtoId" = r."relacionadoId"
               AND n."tipo" = 'N' AND n."ativo" = true AND n."deletedAt" IS NULL
               AND i."comodato" = false AND i."ativo" = true AND i."deletedAt" IS NULL
          ) u ON true
         WHERE r."empresaId" = ${empresaId} AND r."tipo" = 'aplicacao'
         GROUP BY r."produtoId"
      )
      SELECT p."id" AS "produtoId", p."codigoErp", p."descricao", p."unidade",
             cat."descricao" AS "categoria",
             COALESCE(e."qtd", 0)::float8 AS "enviada",
             COALESCE(d."qtd", 0)::float8 AS "devolvida",
             COALESCE(bx."qtd", 0)::float8 AS "baixada",
             e."ultimaRemessa",
             COALESCE(e."totalNotas", 0)::int AS "totalNotas",
             COALESCE(ap."total", 0)::int AS "totalAplicaveis",
             ap."ultima" AS "ultimaCompraAplicavel",
             ${comprouAplicavelSql(Prisma.sql`p."id"`)} AS "comprouAplicavel"
        FROM enviado e
        FULL JOIN devolvido d
          ON COALESCE(d."produtoId", '') = COALESCE(e."produtoId", '')
        LEFT JOIN "produtos" p ON p."id" = COALESCE(e."produtoId", d."produtoId")
        LEFT JOIN "categorias" cat ON cat."id" = p."categoriaId"
        LEFT JOIN baixado bx ON bx."produtoId" = p."id"
        LEFT JOIN aplicavel ap ON ap."produtoId" = p."id"
        -- O cliente como \`c\`, para a expressão compartilhada do aviso.
        CROSS JOIN (SELECT "id", "empresaId" FROM "clientes" WHERE "id" = ${clienteId}) c`;

    const baixas = await tx.comodatoBaixa.findMany({
      where: { empresaId, clienteId, desfeitaEm: null },
      orderBy: { createdAt: 'desc' },
    });
    const autores = await nomesDeUsuarios(
      tx,
      baixas.map((b) => b.createdBy),
    );

    return linhas.map((l) => {
      const saldo = l.enviada - l.devolvida - l.baixada;
      return {
        produtoId: l.produtoId,
        codigoErp: l.codigoErp,
        descricao: l.descricao ?? 'Produto não identificado',
        unidade: l.unidade,
        categoria: l.categoria,
        quantidadeEnviada: l.enviada,
        quantidadeDevolvida: l.devolvida,
        quantidadeBaixada: l.baixada,
        saldo,
        ultimaRemessa: l.ultimaRemessa,
        totalNotas: l.totalNotas,
        totalAplicaveis: l.totalAplicaveis,
        ultimaCompraAplicavel: l.ultimaCompraAplicavel,
        semConsumo: saldo > 0 && l.totalAplicaveis > 0 && !l.comprouAplicavel,
        baixas: baixas
          .filter((b) => b.produtoId === l.produtoId)
          .map((b) => ({
            id: b.id,
            quantidade: b.quantidade,
            motivo: b.motivo,
            createdAt: b.createdAt,
            autor: b.createdBy ? (autores.get(b.createdBy) ?? null) : null,
          })),
      };
    });
  }

  /**
   * "Quais clientes têm comodato e estão sem compra?" — as duas leituras que
   * a pergunta admite, para o assistente (ferramenta `comodato_sem_consumo`):
   *
   * - `semConsumoAplicaveis`: o aviso da tela (ver comodato-sql.ts);
   * - `semCompra30Dias`: com equipamento em poder e **nenhuma** compra em 30
   *   dias — responde mesmo antes de haver aplicáveis cadastrados.
   *
   * `equipamentosComAplicaveis` existe para o assistente não dizer "nenhum
   * cliente" quando o que falta é cadastro: com zero, o aviso não tem como
   * acusar ninguém.
   *
   * As duas listas passam pela `listagemPosicao`, que aplica a carteira de
   * quem pergunta.
   */
  async comodatoSemCompra(
    empresaId: string,
    user: AuthenticatedUser,
    limite = 10,
  ) {
    const base = {
      page: 1,
      pageSize: limite,
      ativo: true,
      sortBy: 'ultimaCompra',
      sortOrder: 'desc',
    } as const;
    const [aplicaveis, semCompra, equipamentosComAplicaveis] =
      await Promise.all([
        this.listagemPosicao(empresaId, user, {
          ...base,
          comodatoSemConsumo: true,
        }),
        this.listagemPosicao(empresaId, user, {
          ...base,
          comodatoEmPoder: true,
          diasSemComprar: 30,
        }),
        this.prisma.withTenant(empresaId, (tx) =>
          tx.equipamentoComodato.count({
            where: {
              empresaId,
              deletedAt: null,
              ativo: true,
              produto: { relacionados: { some: { tipo: 'aplicacao' } } },
            },
          }),
        ),
      ]);
    const resumir = (r: typeof aplicaveis) => ({
      total: r.total,
      clientes: r.data.map((c) => ({
        id: c.id,
        codigoErp: c.codigoErp,
        razaoSocial: c.razaoSocial,
        municipio: c.municipio,
        uf: c.uf,
        ultimaCompra: c.ultimaCompra,
        dias: c.dias,
      })),
    });
    return {
      equipamentosComAplicaveis,
      semConsumoAplicaveis: resumir(aplicaveis),
      semCompra30Dias: resumir(semCompra),
    };
  }

  /**
   * O cliente também é fornecedor? (pedido do usuário, 20/11/2026). Compara só
   * os dígitos do documento, porque cada cadastro pode guardar com ou sem
   * máscara. CNPJ traz também a mesma raiz (8 primeiros dígitos): outra filial
   * do mesmo grupo, marcada como `mesmoDocumento: false`.
   */
  fornecedoresPorDocumento(
    empresaId: string,
    documento: string,
  ): Promise<ClienteFornecedorVinculo[]> {
    const digitos = documento.replace(/\D/g, '');
    if (digitos.length !== 11 && digitos.length !== 14) {
      return Promise.resolve([]);
    }
    const raiz = digitos.length === 14 ? digitos.slice(0, 8) : null;
    return this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.$queryRaw<
        Array<{
          id: string;
          codigoErp: string | null;
          razaoSocial: string;
          nomeFantasia: string | null;
          cnpjCpf: string;
          municipio: string | null;
          uf: string | null;
          ativo: boolean;
          mesmoDocumento: boolean;
        }>
      >(Prisma.sql`
        SELECT f.id, f."codigoErp", f."razaoSocial", f."nomeFantasia", f."cnpjCpf",
               f."municipio", f."uf", f."ativo",
               regexp_replace(f."cnpjCpf", '[^0-9]', '', 'g') = ${digitos} AS "mesmoDocumento"
        FROM fornecedores f
        WHERE f."empresaId" = ${empresaId} AND f."deletedAt" IS NULL
          AND f."cnpjCpf" IS NOT NULL
          AND (
            regexp_replace(f."cnpjCpf", '[^0-9]', '', 'g') = ${digitos}
            ${
              raiz
                ? Prisma.sql`OR (length(regexp_replace(f."cnpjCpf", '[^0-9]', '', 'g')) = 14
                     AND left(regexp_replace(f."cnpjCpf", '[^0-9]', '', 'g'), 8) = ${raiz})`
                : Prisma.empty
            }
          )
        ORDER BY 9 DESC, f."razaoSocial"
        LIMIT 20
      `);
      return linhas;
    });
  }

  /**
   * Mapa da Posição de Cliente: os clientes filtrados na tela que têm
   * coordenadas, com a situação que dá a cor do pin. Sem paginação, mas com
   * teto: acima dele o navegador sofre e o mapa vira mancha — a tela avisa
   * para filtrar mais.
   */
  async mapaPosicao(
    empresaId: string,
    user: AuthenticatedUser,
    query: PosicaoClienteFiltro,
  ): Promise<PosicaoClienteMapa> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { where, corteVencidos } = await this.filtroPosicao(
        tx,
        empresaId,
        user,
        query,
      );
      const desde = Prisma.sql`
        FROM clientes c
        LEFT JOIN (
          SELECT "clienteId", MAX("dtEmissao") AS "ultimaData"
          FROM notas_saida
          WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
          GROUP BY "clienteId"
        ) u ON u."clienteId" = c.id
        WHERE ${where}`;
      // 0/0 é campo vazio vindo do ERP (ver `coordenadaVazia`), não um lugar.
      const comCoordenadas = Prisma.sql`c."latitude" IS NOT NULL AND c."longitude" IS NOT NULL AND NOT (c."latitude" = 0 AND c."longitude" = 0)`;
      // Faturamento do pin e base do Top N (telas de Mapa, 20/11/2026).
      const periodoMeses = query.periodoMeses ?? 12;
      const [rows, contagem, semCoordenadas] = await Promise.all([
        tx.$queryRaw<
          Array<{
            id: string;
            codigoErp: string | null;
            razaoSocial: string;
            nomeFantasia: string | null;
            municipio: string | null;
            uf: string | null;
            latitude: number;
            longitude: number;
            ativo: boolean;
            ultimaCompra: Date | null;
            bloqueado: boolean;
            temTituloVencido: boolean;
            temTituloAberto: boolean;
            tipoPessoa: 'fisica' | 'juridica';
            vendedorId: string | null;
            vendedorNome: string | null;
            vendaPeriodo: number | null;
            cnaeCodigo: string | null;
            cnaeDescricao: string | null;
          }>
        >(Prisma.sql`
          SELECT
            c.id, c."codigoErp", c."razaoSocial", c."nomeFantasia",
            c."municipio", c."uf", c."latitude", c."longitude", c."ativo",
            c."tipoPessoa", c."vendedorId",
            COALESCE(NULLIF(vd."nomeReduzido", ''), vd."nome") AS "vendedorNome",
            v12.total::float8 AS "vendaPeriodo",
            cn."codigoErp" AS "cnaeCodigo", cn."descricao" AS "cnaeDescricao",
            COALESCE(u."ultimaData", c."ultimaCompra") AS "ultimaCompra",
            (c."dataBloqueio" IS NOT NULL AND (c."dataReativacao" IS NULL OR c."dataReativacao" < c."dataBloqueio")) AS "bloqueado",
            EXISTS (
              SELECT 1 FROM titulos_receber tv
              WHERE tv."clienteId" = c.id AND tv."empresaId" = c."empresaId"
                AND tv."deletedAt" IS NULL AND tv."dtBaixa" IS NULL AND tv."vencimento" < ${corteVencidos}
            ) AS "temTituloVencido",
            EXISTS (
              SELECT 1 FROM titulos_receber ta
              WHERE ta."clienteId" = c.id AND ta."empresaId" = c."empresaId"
                AND ta."deletedAt" IS NULL AND ta."dtBaixa" IS NULL
            ) AS "temTituloAberto"
          FROM clientes c
          LEFT JOIN (
            SELECT "clienteId", MAX("dtEmissao") AS "ultimaData"
            FROM notas_saida
            WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
            GROUP BY "clienteId"
          ) u ON u."clienteId" = c.id
          LEFT JOIN vendedores vd ON vd.id = c."vendedorId"
          LEFT JOIN (
            SELECT "clienteId", SUM("vlrBruto") AS total
            FROM notas_saida
            WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
              AND "dtEmissao" >= now() - (${periodoMeses} * interval '1 month')
            GROUP BY "clienteId"
          ) v12 ON v12."clienteId" = c.id
          LEFT JOIN LATERAL (
            SELECT k."codigoErp", k."descricao"
            FROM cliente_cnaes cc JOIN cnaes k ON k.id = cc."cnaeId"
            WHERE cc."clienteId" = c.id AND cc."empresaId" = ${empresaId}
              AND cc."deletedAt" IS NULL AND cc."principal" = true
            LIMIT 1
          ) cn ON true
          WHERE ${where} AND ${comCoordenadas}
            ${query.topN ? Prisma.sql`AND v12.total > 0` : Prisma.empty}
          ${
            query.topN
              ? Prisma.sql`ORDER BY v12.total DESC LIMIT ${query.topN}`
              : Prisma.sql`ORDER BY c."razaoSocial" LIMIT ${LIMITE_PINS_MAPA + 1}`
          }
        `),
        tx.$queryRaw<{ total: number }[]>(
          Prisma.sql`SELECT COUNT(*)::int AS total ${desde}`,
        ),
        tx.$queryRaw<
          Array<{
            id: string;
            codigoErp: string | null;
            razaoSocial: string;
            endereco: string | null;
            municipio: string | null;
            uf: string | null;
          }>
        >(Prisma.sql`
          SELECT c.id, c."codigoErp", c."razaoSocial", c."endereco", c."municipio", c."uf"
          ${desde} AND NOT (${comCoordenadas})
          ORDER BY c."razaoSocial"
          LIMIT 500
        `),
      ]);
      const limitado = rows.length > LIMITE_PINS_MAPA;
      const leads = await this.leadsDoMapa(tx, empresaId, user, query);
      return {
        leads,
        pins: rows.slice(0, LIMITE_PINS_MAPA).map((r) => ({
          id: r.id,
          codigoErp: r.codigoErp,
          razaoSocial: r.razaoSocial,
          nomeFantasia: r.nomeFantasia,
          municipio: r.municipio,
          uf: r.uf,
          latitude: r.latitude,
          longitude: r.longitude,
          ultimaCompra: r.ultimaCompra ? r.ultimaCompra.toISOString() : null,
          situacao: r.bloqueado
            ? 'bloqueado'
            : r.temTituloVencido
              ? 'titulo_vencido'
              : r.temTituloAberto
                ? 'titulo_aberto'
                : r.ativo
                  ? 'ativo'
                  : 'inativo',
          ativo: r.ativo,
          bloqueado: r.bloqueado,
          tipoPessoa: r.tipoPessoa,
          vendedorId: r.vendedorId,
          vendedorNome: r.vendedorNome,
          vendaPeriodo: Number(r.vendaPeriodo ?? 0),
          cnaeCodigo: r.cnaeCodigo,
          cnaeDescricao: r.cnaeDescricao,
        })),
        totalFiltrados: contagem[0]?.total ?? 0,
        limitado,
        semCoordenadas,
      };
    });
  }

  /**
   * Leads abertos (novo ou em atendimento) com coordenadas, para o mapa. Lead
   * não tem os dados de venda dos filtros de cliente, então valem só a
   * carteira (escopo do usuário e vendedor do filtro) e UF/município. Lead sem
   * vendedor aparece para quem não tem restrição de carteira — é a fila da
   * supervisão. Sem leads.visualizar, nenhum.
   */
  private async leadsDoMapa(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    query: PosicaoClienteFiltro,
  ): Promise<PosicaoClienteMapa['leads']> {
    if (!user.isAdmin && !user.permissoes.includes('leads.visualizar'))
      return [];
    const escopo = await resolverEscopoVendedores(tx, empresaId, user);
    const pedidos = vendedoresDoFiltro(query);
    const vendedores = pedidos ? vendedoresPermitidos(escopo, pedidos) : escopo;
    const linhas = await tx.lead.findMany({
      where: {
        empresaId,
        situacao: { in: ['novo', 'em_atendimento'] },
        latitude: { not: null },
        longitude: { not: null },
        NOT: { latitude: 0, longitude: 0 },
        ...(vendedores ? { vendedorId: { in: vendedores } } : {}),
        ...(query.uf ? { uf: query.uf } : {}),
        ...(query.municipio
          ? { municipio: { equals: query.municipio, mode: 'insensitive' } }
          : {}),
      },
      take: LIMITE_PINS_MAPA,
      orderBy: { createdAt: 'desc' },
    });
    const ids = [
      ...new Set(
        linhas.map((l) => l.vendedorId).filter((v): v is string => !!v),
      ),
    ];
    const nomes = new Map(
      (ids.length
        ? await tx.vendedor.findMany({
            where: { empresaId, id: { in: ids } },
            select: { id: true, nome: true, nomeReduzido: true },
          })
        : []
      ).map((v) => [v.id, v.nomeReduzido || v.nome]),
    );
    return linhas.map((l) => ({
      id: l.id,
      nome: l.nome,
      // Lead da Receita não "informou" empresa: vale o nome do cadastro dela.
      empresaInformada: l.empresaInformada ?? l.nomeFantasia ?? l.razaoSocial,
      telefone: l.telefone,
      interesse: l.interesse,
      temperatura: l.temperatura,
      situacao: l.situacao as 'novo' | 'em_atendimento',
      vendedorNome: l.vendedorId ? (nomes.get(l.vendedorId) ?? null) : null,
      municipio: l.municipio,
      uf: l.uf,
      latitude: l.latitude!,
      longitude: l.longitude!,
      aproximada: l.coordenadaAproximada,
    }));
  }

  /**
   * Os filtros da Posição de Cliente, em SQL: a listagem e o mapa usam os
   * mesmos, para o mapa mostrar exatamente a carteira filtrada na tela. A
   * consulta precisa do alias `c` (clientes) e `u` (última compra).
   */
  private async filtroPosicao(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    query: PosicaoClienteFiltro,
  ) {
    const escopo = await resolverEscopoVendedores(tx, empresaId, user);
    const calendario = await carregarCalendarioUtil(tx, empresaId);
    const corteVencidos = calendario.corteVencidos(inicioDoDia());

    const condicoes: Prisma.Sql[] = [
      Prisma.sql`c."empresaId" = ${empresaId}`,
      Prisma.sql`c."deletedAt" IS NULL`,
    ];

    if (escopo !== null) {
      condicoes.push(
        escopo.length > 0
          ? Prisma.sql`c."vendedorId" IN (${Prisma.join(escopo)})`
          : Prisma.sql`false`,
      );
    }
    const pedidos = vendedoresDoFiltro(query);
    if (pedidos) {
      const ok = vendedoresPermitidos(escopo, pedidos);
      condicoes.push(
        ok.length
          ? Prisma.sql`c."vendedorId" IN (${Prisma.join(ok)})`
          : Prisma.sql`false`,
      );
    }
    if (query.ativo !== undefined)
      condicoes.push(Prisma.sql`c."ativo" = ${query.ativo}`);
    if (query.uf) condicoes.push(Prisma.sql`c."uf" = ${query.uf}`);
    if (query.tipoPessoa)
      condicoes.push(
        Prisma.sql`c."tipoPessoa" = ${query.tipoPessoa}::"TipoPessoa"`,
      );
    if (query.municipio)
      condicoes.push(Prisma.sql`c."municipio" = ${query.municipio}`);
    if (query.carteira !== undefined)
      condicoes.push(Prisma.sql`c."carteira" = ${query.carteira}`);
    const buscaSql = condicaoBuscaTermosSql(query.search, [
      Prisma.sql`c."razaoSocial"`,
      Prisma.sql`c."nomeFantasia"`,
      Prisma.sql`c."codigoErp"`,
      Prisma.sql`c."cnpjCpf"`,
    ]);
    if (buscaSql) condicoes.push(buscaSql);
    if (query.diasSemComprar !== undefined) {
      condicoes.push(
        Prisma.sql`(COALESCE(u."ultimaData", c."ultimaCompra") IS NULL OR COALESCE(u."ultimaData", c."ultimaCompra") <= now() - (${query.diasSemComprar} * interval '1 day'))`,
      );
    }
    // "Quem compra este produto?": já comprou em alguma nota de venda — a
    // mesma regra de NOTA_DE_VENDA_SQL das colunas de venda, lida pelo item.
    // Conjunto sem correlação com a linha (como comodatoSemConsumoSql): o
    // Postgres monta a lista de clientes uma vez pelo índice
    // (empresaId, produtoId) dos itens e só confere a pertença.
    if (query.produtoId) {
      condicoes.push(Prisma.sql`c."id" IN (
        SELECT i."clienteId"
          FROM "notas_saida_itens" i
          JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
         WHERE i."empresaId" = ${empresaId} AND i."produtoId" = ${query.produtoId}
           AND i."clienteId" IS NOT NULL
           AND i."deletedAt" IS NULL AND i."ativo" = true AND i."comodato" = false
           AND n."deletedAt" IS NULL AND n."ativo" = true AND n."comodato" = false
           AND n."tipo" = 'N' AND n."condicaoPagamentoId" IS NOT NULL
      )`);
    }
    // Ramo por prefixo do código CNAE, principal ou secundário (basta um
    // bater) — mesma regra do filtro da listagem de Clientes. Vínculo
    // excluído não conta.
    if (query.cnae) {
      condicoes.push(Prisma.sql`c."id" IN (
        SELECT cc."clienteId"
          FROM "cliente_cnaes" cc
          JOIN "cnaes" k ON k."id" = cc."cnaeId"
         WHERE cc."empresaId" = ${empresaId} AND cc."deletedAt" IS NULL
           AND k."codigoErp" LIKE ${`${query.cnae}%`}
      )`);
    }
    if (query.bloqueado !== undefined) {
      const bloqueadoExpr = Prisma.sql`(c."dataBloqueio" IS NOT NULL AND (c."dataReativacao" IS NULL OR c."dataReativacao" < c."dataBloqueio"))`;
      condicoes.push(
        query.bloqueado ? bloqueadoExpr : Prisma.sql`NOT ${bloqueadoExpr}`,
      );
    }
    // Aviso de comodato sem consumo e baixas: a mesma expressão da coluna
    // (ver comodato-sql.ts), para o filtro e o ícone dizerem a mesma coisa.
    if (query.comodatoSemConsumo !== undefined) {
      condicoes.push(
        query.comodatoSemConsumo
          ? comodatoSemConsumoSql(empresaId)
          : Prisma.sql`NOT ${comodatoSemConsumoSql(empresaId)}`,
      );
    }
    if (query.comodatoBaixado !== undefined) {
      condicoes.push(
        query.comodatoBaixado
          ? comodatoBaixadoSql
          : Prisma.sql`NOT ${comodatoBaixadoSql}`,
      );
    }
    if (query.comodatoEmPoder !== undefined) {
      condicoes.push(
        query.comodatoEmPoder
          ? comodatoEmPoderSql(empresaId)
          : Prisma.sql`NOT ${comodatoEmPoderSql(empresaId)}`,
      );
    }
    if (query.temTituloVencido !== undefined) {
      const temVencidoExpr = Prisma.sql`EXISTS (
        SELECT 1 FROM titulos_receber tv
        WHERE tv."clienteId" = c.id AND tv."empresaId" = c."empresaId"
          AND tv."deletedAt" IS NULL AND tv."dtBaixa" IS NULL AND tv."vencimento" < ${corteVencidos}
      )`;
      condicoes.push(
        query.temTituloVencido
          ? temVencidoExpr
          : Prisma.sql`NOT ${temVencidoExpr}`,
      );
    }

    return { where: Prisma.join(condicoes, ' AND '), corteVencidos };
  }

  /**
   * Listagem de Posição de Cliente: mesma carteira de Clientes, mas com
   * colunas de venda calculadas ao vivo por agregação de notas_saida (venda
   * dos últimos 30 dias, média mensal dos últimos 90 dias, diferença entre
   * as duas, comodato em aberto, bloqueio). Paginação/ordenação acontecem no
   * banco via SQL bruto — não dá pra ordenar por coluna agregada com o
   * query builder do Prisma, e ORDER BY teria que rodar antes do LIMIT.
   */
  async listagemPosicao(
    empresaId: string,
    user: AuthenticatedUser,
    query: PosicaoClienteListQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { where, corteVencidos } = await this.filtroPosicao(
        tx,
        empresaId,
        user,
        query,
      );

      const sortField =
        query.sortBy && Object.hasOwn(LISTAGEM_POSICAO_SORT_EXPR, query.sortBy)
          ? query.sortBy
          : 'ultimaCompra';
      const sortDir = query.sortOrder === 'desc' ? 'DESC' : 'ASC';
      // "dias" (dias sem comprar) é o inverso de ultimaCompra: menos dias =
      // compra mais recente = ultimaCompra maior. NULLS explícito porque o
      // cliente sem nenhuma compra deve valer "infinitos dias".
      const orderBy =
        query.sortBy === 'dias'
          ? sortDir === 'ASC'
            ? Prisma.raw(
                'COALESCE(u."ultimaData", c."ultimaCompra") DESC NULLS LAST',
              )
            : Prisma.raw(
                'COALESCE(u."ultimaData", c."ultimaCompra") ASC NULLS FIRST',
              )
          : Prisma.raw(`${LISTAGEM_POSICAO_SORT_EXPR[sortField]} ${sortDir}`);

      const { skip, take } = paginationToSkipTake(query);

      const select = Prisma.sql`
        SELECT
          c.id,
          c."codigoErp",
          c."razaoSocial",
          c."municipio",
          c."uf",
          c."ativo",
          COALESCE(NULLIF(v."nomeReduzido", ''), v."nome") AS "vendedorNome",
          COALESCE(u."ultimaData", c."ultimaCompra") AS "ultimaCompra",
          COALESCE(v30.total, 0) AS "vendaUltimos30Dias",
          COALESCE(v90.total, 0) / 3.0 AS "vendaMedia90Dias",
          COALESCE(v30.total, 0) - (COALESCE(v90.total, 0) / 3.0) AS "difMesEMedia",
          -- "Sim" só com saldo: equipamento ainda no cliente (remessa −
          -- retorno − baixas), não "já teve remessa um dia".
          ${comodatoEmPoderSql(empresaId)} AS "comodato",
          ${comodatoSemConsumoSql(empresaId)} AS "comodatoSemConsumo",
          ${comodatoBaixadoSql} AS "comodatoBaixado",
          (c."dataBloqueio" IS NOT NULL AND (c."dataReativacao" IS NULL OR c."dataReativacao" < c."dataBloqueio")) AS "bloqueado",
          -- Vencimento é data pura: o corte é CURRENT_DATE, não now(), senão
          -- quem vence hoje já apareceria como vencido depois da meia-noite
          -- (mesma regra de calcularStatusTituloReceber).
          EXISTS (
            SELECT 1 FROM titulos_receber tv
            WHERE tv."clienteId" = c.id AND tv."empresaId" = c."empresaId"
              AND tv."deletedAt" IS NULL AND tv."dtBaixa" IS NULL AND tv."vencimento" < ${corteVencidos}
          ) AS "temTituloVencido",
          EXISTS (
            SELECT 1 FROM titulos_receber tz
            WHERE tz."clienteId" = c.id AND tz."empresaId" = c."empresaId"
              AND tz."deletedAt" IS NULL AND tz."dtBaixa" IS NULL
              AND tz."vencimento" >= ${corteVencidos} AND tz."vencimento" < CURRENT_DATE + interval '7 days'
          ) AS "temTituloVencendo",
          EXISTS (
            SELECT 1 FROM titulos_receber ta
            WHERE ta."clienteId" = c.id AND ta."empresaId" = c."empresaId"
              AND ta."deletedAt" IS NULL AND ta."dtBaixa" IS NULL
              AND (ta."vencimento" IS NULL OR ta."vencimento" >= CURRENT_DATE + interval '7 days')
          ) AS "temTituloNaoVencido"
        FROM clientes c
        LEFT JOIN vendedores v ON v.id = c."vendedorId"
        -- Última compra considerando apenas notas de saída com financeiro (ver NOTA_DE_VENDA_SQL).
        LEFT JOIN (
          SELECT "clienteId", MAX("dtEmissao") AS "ultimaData"
          FROM notas_saida
          WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
          GROUP BY "clienteId"
        ) u ON u."clienteId" = c.id
        -- Venda dos últimos 30/90 dias conta só nota de venda, igual à aba de
        -- notas do detalhe e às Consultas (ver NOTA_DE_VENDA_SQL).
        LEFT JOIN (
          SELECT "clienteId", SUM("vlrBruto") AS total
          FROM notas_saida
          WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
            AND "dtEmissao" >= now() - interval '30 days'
          GROUP BY "clienteId"
        ) v30 ON v30."clienteId" = c.id
        LEFT JOIN (
          SELECT "clienteId", SUM("vlrBruto") AS total
          FROM notas_saida
          WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
            AND "dtEmissao" >= now() - interval '90 days'
          GROUP BY "clienteId"
        ) v90 ON v90."clienteId" = c.id
        WHERE ${where}
        ORDER BY ${orderBy}
        LIMIT ${take} OFFSET ${skip}
      `;
      const countSelect = Prisma.sql`
        SELECT COUNT(*)::int AS count
        FROM clientes c
        LEFT JOIN (
          SELECT "clienteId", MAX("dtEmissao") AS "ultimaData"
          FROM notas_saida
          WHERE "empresaId" = ${empresaId} AND ${NOTA_DE_VENDA_SQL}
          GROUP BY "clienteId"
        ) u ON u."clienteId" = c.id
        WHERE ${where}
      `;

      const [rows, countRows] = await Promise.all([
        tx.$queryRaw<ListagemPosicaoRawRow[]>(select),
        tx.$queryRaw<{ count: number }[]>(countSelect),
      ]);

      const agora = new Date().getTime();
      const data: PosicaoClienteListRow[] = rows.map((r) => ({
        id: r.id,
        codigoErp: r.codigoErp,
        razaoSocial: r.razaoSocial,
        municipio: r.municipio,
        uf: r.uf,
        ativo: r.ativo,
        vendedorNome: r.vendedorNome,
        ultimaCompra: r.ultimaCompra ? r.ultimaCompra.toISOString() : null,
        dias: r.ultimaCompra
          ? Math.floor((agora - r.ultimaCompra.getTime()) / 86_400_000)
          : null,
        vendaUltimos30Dias: Number(r.vendaUltimos30Dias),
        vendaMedia90Dias: Number(r.vendaMedia90Dias),
        difMesEMedia: Number(r.difMesEMedia),
        comodato: r.comodato,
        comodatoSemConsumo: r.comodatoSemConsumo,
        comodatoBaixado: r.comodatoBaixado,
        bloqueado: r.bloqueado,
        temTituloVencido: r.temTituloVencido,
        temTituloVencendo: r.temTituloVencendo,
        temTituloNaoVencido: r.temTituloNaoVencido,
      }));

      return buildPaginatedResult(data, countRows[0]?.count ?? 0, query);
    });
  }

  /**
   * Vendedores dentro do escopo do usuário logado — alimenta o filtro
   * "Vendedor" da listagem e o Select do formulário sem expor o
   * VendedoresController (que não tem restrição de carteira).
   *
   * ehVendedorPuro: true só quando o próprio usuário é um vendedor "de
   * carteira" (nem supervisor nem gerente) — a tela usa isso pra esconder o
   * filtro Vendedor por completo (filtrar pela própria carteira não faz
   * sentido). Supervisor/gerente continuam vendo o filtro, já restrito ao
   * próprio time pelo escopo acima.
   *
   * meuVendedorId: id do Vendedor vinculado ao usuário logado (null se não
   * houver vínculo) — usado por telas com filtro de Vendedor (ex.: Dashboard
   * Comercial) pra pré-selecionar a própria carteira em vez de "Todos".
   */
  vendedoresEscopo(
    empresaId: string,
    user: AuthenticatedUser,
    apenasComCliente = false,
    filtros: { uf?: string; municipio?: string } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const [escopo, vendedorProprio] = await Promise.all([
        resolverEscopoVendedores(tx, empresaId, user),
        tx.vendedor.findFirst({
          where: { usuarioId: user.id, empresaId, deletedAt: null },
          select: { id: true, tipo: true, atendeOutrasCarteiras: true },
        }),
      ]);
      // uf/municipio (facetas irmãs já selecionadas no filtro) sempre
      // restringem a "tem cliente que bate com isso", mesmo sem
      // apenasComCliente — é o mesmo cliente-relation-filter, só que também
      // casado com uf/municipio quando informados.
      const clientesFiltro = {
        deletedAt: null,
        ...(filtros.uf ? { uf: filtros.uf } : {}),
        ...(filtros.municipio ? { municipio: filtros.municipio } : {}),
      };
      const exigeCliente =
        apenasComCliente || !!filtros.uf || !!filtros.municipio;
      const vendedores = await tx.vendedor.findMany({
        where: {
          empresaId,
          deletedAt: null,
          // Só quem é do tipo `vendedor`: os selects de Vendedor do sistema
          // (orçamento, atividade, filtros) escolhem quem atende o cliente, e
          // supervisor/gerente estão na hierarquia para enxergar o time, não
          // para receber carteira.
          tipo: 'vendedor',
          // apenasComCliente inclui vendedor bloqueado (ativo:false) de
          // propósito — é útil justamente pra localizar/filtrar carteira de
          // um vendedor que foi bloqueado mas ainda tem clientes vinculados.
          ...(apenasComCliente ? {} : { ativo: true }),
          ...(exigeCliente ? { clientes: { some: clientesFiltro } } : {}),
          ...(escopo ? { id: { in: escopo } } : {}),
        },
        orderBy: { nome: 'asc' },
      });

      // Quantidade de clientes por vendedor — exibida nos selects de filtro
      // de vendedor do sistema (já considerando uf/municipio selecionados).
      // Só conta cliente ativo: cliente inativo não deveria "inflar" o
      // número mostrado ao lado do vendedor no filtro.
      const contagens = await tx.cliente.groupBy({
        by: ['vendedorId'],
        where: {
          empresaId,
          deletedAt: null,
          ativo: true,
          vendedorId: { in: vendedores.map((v) => v.id) },
          ...(filtros.uf ? { uf: filtros.uf } : {}),
          ...(filtros.municipio ? { municipio: filtros.municipio } : {}),
        },
        _count: { _all: true },
      });
      const totalPorVendedor = new Map(
        contagens.map((c) => [c.vendedorId, c._count._all]),
      );
      const data = vendedores.map((v) => ({
        ...v,
        totalClientes: totalPorVendedor.get(v.id) ?? 0,
      }));

      const ehVendedorPuro =
        escopo !== null && vendedorProprio?.tipo === 'vendedor';
      return {
        data,
        restrito: escopo !== null,
        ehVendedorPuro,
        meuVendedorId: vendedorProprio?.id ?? null,
        // Filtro rápido de carteira da listagem de orçamentos: "Minha equipe"
        // para quem tem gente abaixo; "Outras carteiras" para quem vê além da
        // própria árvore (Administrador/carteira completa, ou a marca
        // "atende outras carteiras").
        temEquipe: vendedorProprio
          ? (await tx.vendedor.count({
              where: {
                empresaId,
                superiorId: vendedorProprio.id,
                deletedAt: null,
              },
            })) > 0
          : false,
        veOutrasCarteiras:
          escopo === null || (vendedorProprio?.atendeOutrasCarteiras ?? false),
      };
    });
  }

  /**
   * Municípios distintos presentes na carteira visível ao usuário logado —
   * alimenta o filtro "Município" da listagem de Posição de Cliente. Mesmo
   * racional de vendedoresEscopo: nunca expõe municípios de clientes fora do
   * escopo hierárquico do usuário. uf/vendedorId (facetas irmãs já
   * selecionadas) restringem a contagem — selecionar uma UF só mostra os
   * municípios daquela UF.
   */
  municipiosEscopo(
    empresaId: string,
    user: AuthenticatedUser,
    filtros: { uf?: string; vendedorId?: string; vendedorIds?: string[] } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const grupos = await tx.cliente.groupBy({
        by: ['municipio'],
        where: {
          empresaId,
          deletedAt: null,
          municipio: { not: null },
          ...(filtros.uf ? { uf: filtros.uf } : {}),
          ...combinarFiltroVendedor(escopo, vendedoresDoFiltro(filtros)),
        },
        _count: { _all: true },
        orderBy: { municipio: 'asc' },
      });
      return {
        data: grupos.map((g) => ({
          municipio: g.municipio as string,
          total: g._count._all,
        })),
      };
    });
  }

  /**
   * UFs distintas presentes na carteira visível ao usuário logado — alimenta
   * o filtro "UF" (Clientes e Posição de Cliente). Mesmo racional de
   * municipiosEscopo: só lista o que realmente existe no cadastro, e nunca
   * expõe UFs de clientes fora do escopo hierárquico do usuário.
   * município/vendedorId (facetas irmãs já selecionadas) restringem a
   * contagem, mesma regra de municipiosEscopo.
   */
  ufsEscopo(
    empresaId: string,
    user: AuthenticatedUser,
    filtros: {
      municipio?: string;
      vendedorId?: string;
      vendedorIds?: string[];
    } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const grupos = await tx.cliente.groupBy({
        by: ['uf'],
        where: {
          empresaId,
          deletedAt: null,
          uf: { not: null },
          ...(filtros.municipio ? { municipio: filtros.municipio } : {}),
          ...combinarFiltroVendedor(escopo, vendedoresDoFiltro(filtros)),
        },
        _count: { _all: true },
        orderBy: { uf: 'asc' },
      });
      return {
        data: grupos.map((g) => ({ uf: g.uf as string, total: g._count._all })),
      };
    });
  }

  /**
   * CNAEs (código + descrição) realmente vinculados a algum cliente na
   * carteira visível ao usuário logado — pro filtro "Ramo (CNAE)" da Posição
   * de Cliente buscar só entre o que existe na base, não o catálogo inteiro
   * sincronizado do IBGE (ver Cadastros > CNAEs). Mesmo racional de
   * ufsEscopo/municipiosEscopo: nunca expõe CNAE de cliente fora do escopo
   * hierárquico do usuário. uf/município/vendedorId (facetas irmãs já
   * selecionadas) restringem a contagem. `search` casa por prefixo do código
   * ou trecho da descrição — sem ele, lista tudo que está em uso (até 50,
   * pra não devolver o catálogo inteiro de uma vez).
   */
  cnaesEscopo(
    empresaId: string,
    user: AuthenticatedUser,
    filtros: {
      uf?: string;
      municipio?: string;
      vendedorId?: string;
      vendedorIds?: string[];
      search?: string;
    } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const grupos = await tx.clienteCnae.groupBy({
        by: ['cnaeId'],
        where: {
          empresaId,
          deletedAt: null,
          cliente: {
            deletedAt: null,
            ...(filtros.uf ? { uf: filtros.uf } : {}),
            ...(filtros.municipio
              ? {
                  municipio: {
                    equals: filtros.municipio,
                    mode: 'insensitive' as const,
                  },
                }
              : {}),
            ...combinarFiltroVendedor(escopo, vendedoresDoFiltro(filtros)),
          },
          cnae: {
            deletedAt: null,
            ...(filtros.search
              ? {
                  OR: [
                    { codigoErp: { startsWith: filtros.search } },
                    {
                      descricao: {
                        contains: filtros.search,
                        mode: 'insensitive' as const,
                      },
                    },
                  ],
                }
              : {}),
          },
        },
        _count: { _all: true },
      });
      if (!grupos.length) return { data: [] };
      const cnaes = await tx.cnae.findMany({
        where: { id: { in: grupos.map((g) => g.cnaeId) } },
        select: { id: true, codigoErp: true, descricao: true },
      });
      const porId = new Map(cnaes.map((c) => [c.id, c]));
      const linhas = grupos
        .map((g) => {
          const c = porId.get(g.cnaeId);
          return c
            ? {
                id: c.id,
                codigoErp: c.codigoErp,
                descricao: c.descricao,
                total: g._count._all,
              }
            : null;
        })
        .filter((v): v is NonNullable<typeof v> => v !== null)
        .sort((a, b) => (a.codigoErp ?? '').localeCompare(b.codigoErp ?? ''));
      return { data: linhas.slice(0, 50) };
    });
  }
}
