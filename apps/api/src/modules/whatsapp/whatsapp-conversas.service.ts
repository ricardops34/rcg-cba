import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { basename, join } from 'node:path';
import { armazenamento } from '../../common/armazenamento/armazenamento';
import {
  extensaoPorMime,
  whatsappPublicPath,
  WHATSAPP_DIR,
} from '../../common/uploads/uploads.config';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { ClientesService } from '../clientes/clientes.service';
import { filtroBuscaTermos } from '../../common/busca/termos-busca';
import { WhatsappConfigService } from './whatsapp-config.service';
import { WhatsappSessaoService } from './whatsapp-sessao.service';
import { WhatsappProviderService } from './providers/whatsapp-provider.service';
import { AgenteConfigService } from '../agente/agente-config.service';
import { ProvedorFactory } from '../agente/provedor.factory';
import { marcarNotificacoesDaOrigem } from '../notificacoes/registrar-notificacao';
import {
  combinarFiltroVendedor,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
  vendedoresPermitidos,
} from '../../common/escopo/escopo-vendedores';
import {
  escopoHistoricoWhatsapp,
  sessaoDoUsuarioWhere,
} from './escopo-whatsapp';
import { inicioDoDia } from '../titulos-receber/titulo-receber-status';
import type {
  WhatsappConversaQuery,
  WhatsappHistoricoConversaQuery,
  WhatsappHistoricoFiltros,
  WhatsappSituacaoTitulos,
  WhatsappStatusEntrega,
  WhatsappEditarMensagem,
  WhatsappEnviar,
  WhatsappEnviarInterativo,
  WhatsappEnviarTemplate,
  WhatsappIniciarConversa,
  WhatsappMensagemQuery,
  WhatsappPresenca,
  WhatsappVincular,
} from '@plataforma/contracts';
import {
  WHATSAPP_EDICAO_LIMITE_MS,
  WHATSAPP_INTERATIVOS_SO_COMERCIAL,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { mensagemComAutor, nomeDeAssinatura } from './mensagem-com-autor';
import {
  assinarInterativo,
  prepararInterativo,
  resumoInterativo,
  tipoDoInterativo,
} from './mensagem-interativa';
import { registrarAtendimentoWhatsapp } from '../../common/atividades/registrar-atendimento-whatsapp';
import { podeAtenderOutraCarteira } from '../../common/escopo/escopo-vendedores';
import { registrarAtendimentoLead } from '../leads/registrar-evento-lead';

const PREVIA_TAMANHO = 120;

/** Tipos cuja mensagem carrega arquivo a baixar. */
const MIDIA = ['imagem', 'video', 'audio', 'documento'];

/**
 * Contato que não é atendimento — grupo, lista de transmissão, status e canal.
 * Não há um cliente do outro lado; a tela e o sino deixam de fora o que tenha
 * sido gravado antes de a entrada passar a barrar (ver `receber`).
 */
const CONTATO_DE_ATENDIMENTO = {
  NOT: [
    { jid: { endsWith: '@broadcast' } },
    { jid: { endsWith: '@newsletter' } },
    { jid: { endsWith: '@g.us' } },
  ],
};

/**
 * Conversas e mensagens do atendimento.
 *
 * O corte de acesso é sempre pela **sessão**: uma conversa pertence à sessão de
 * um vendedor, e quem pode lê-la é quem `WhatsappSessaoService.escopoLeitura`
 * autoriza. Nenhuma consulta aqui parte do `clienteId` — se partisse, um
 * vendedor com o cliente na carteira leria a conversa que **outro** vendedor
 * teve com esse mesmo cliente.
 */
/** Conversas que cada conexão pode manter fixadas no topo da lista. */
export const LIMITE_CONVERSAS_FIXADAS = 4;

@Injectable()
export class WhatsappConversasService {
  private readonly logger = new Logger(WhatsappConversasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: WhatsappConfigService,
    private readonly sessoes: WhatsappSessaoService,
    private readonly provedores: WhatsappProviderService,
    private readonly agenteConfig: AgenteConfigService,
    private readonly provedorIaFactory: ProvedorFactory,
    private readonly clientes: ClientesService,
  ) {}

  /**
   * Quem pode vincular o contato a quais clientes: só o dono da conversa, e a
   * carteira que vale é a do vendedor da sessão — toda a empresa quando ele
   * tem `atendeOutrasCarteiras`. É a mesma regra do `vincular`, que continua
   * sendo a barreira final; isto só alimenta a tela de escolha.
   */
  private async autorizarVinculo(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    const conversa = await this.conversaNoEscopo(tx, empresaId, user, conversaId);
    if (!(await this.ehDono(tx, empresaId, user, conversa))) {
      throw new ForbiddenException(
        'Só o vendedor dono da conversa pode vincular o contato a um cliente.',
      );
    }
    const todaEmpresa = await podeAtenderOutraCarteira(
      tx,
      empresaId,
      conversa.sessao.vendedorId,
    );
    return { todaEmpresa, vendedorId: conversa.sessao.vendedorId };
  }

  /** Clientes que esta conversa pode vincular (ver `autorizarVinculo`). */
  async clientesParaVinculo(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    busca: { search?: string; id?: string },
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { todaEmpresa, vendedorId } = await this.autorizarVinculo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      return this.buscarClientes(
        tx,
        { empresaId, deletedAt: null, ...(todaEmpresa ? {} : { vendedorId }) },
        busca,
      );
    });
  }

  /**
   * Clientes que o usuário pode escolher ao começar uma conversa: a empresa
   * toda quando o vendedor dele tem `atendeOutrasCarteiras`; senão, o escopo
   * de carteira de sempre.
   */
  async clientesParaNovaConversa(
    empresaId: string,
    user: AuthenticatedUser,
    busca: { search?: string; id?: string },
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const vendedor = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true },
      });
      const todaEmpresa = await podeAtenderOutraCarteira(
        tx,
        empresaId,
        vendedor?.id ?? null,
      );
      const escopo = todaEmpresa
        ? null
        : await resolverEscopoVendedores(tx, empresaId, user);
      return this.buscarClientes(
        tx,
        { empresaId, deletedAt: null, ...combinarFiltroVendedor(escopo) },
        busca,
      );
    });
  }

  private async buscarClientes(
    tx: TenantTx,
    base: Prisma.ClienteWhereInput,
    busca: { search?: string; id?: string },
  ) {
    const select = {
      id: true,
      razaoSocial: true,
      nomeFantasia: true,
      codigoErp: true,
    };
    // O cliente já escolhido, para a tela mostrar o nome mesmo fora da página.
    if (busca.id) {
      const cliente = await tx.cliente.findFirst({
        where: { ...base, id: busca.id },
        select,
      });
      return { data: cliente ? [cliente] : [] };
    }
    const data = await tx.cliente.findMany({
      where: {
        ...base,
        ativo: true,
        ...filtroBuscaTermos(busca.search, [
          'razaoSocial',
          'nomeFantasia',
          'codigoErp',
          'cnpjCpf',
        ]),
      },
      select,
      orderBy: { razaoSocial: 'asc' },
      take: 50,
    });
    return { data };
  }

  private async exigirClienteVinculavel(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    clienteId: string,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const { todaEmpresa, vendedorId } = await this.autorizarVinculo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      const cliente = await tx.cliente.findFirst({
        where: {
          id: clienteId,
          empresaId,
          deletedAt: null,
          ...(todaEmpresa ? {} : { vendedorId }),
        },
        select: { id: true },
      });
      if (!cliente) throw new NotFoundException('Cliente não encontrado');
    });
  }

  /** Contatos de um cliente que esta conversa pode vincular. */
  async contatosParaVinculo(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    clienteId: string,
  ) {
    await this.exigirClienteVinculavel(empresaId, user, conversaId, clienteId);
    // O vínculo é com um dos quatro contatos do ERP (ver contatoErpDoVinculo).
    const contatos = await this.clientes.listarContatos(
      empresaId,
      user,
      clienteId,
      true,
    );
    return contatos.filter((c) => c.origem === 'erp' && c.ativo);
  }

  /**
   * O que este usuário enxerga no Atendimento: **só a instância ligada ao
   * vendedor dele, na empresa ativa** (decisão do usuário, 06/10/2026).
   *
   * Nem administrador, nem supervisor, nem gerente alcançam a conversa de
   * outro vendedor por aqui — a equipe é acompanhada em Gerencial → Histórico
   * do WhatsApp, que é só leitura. Abrir a equipe nesta tela foi o que fez as
   * conversas aparecerem "misturadas entre instâncias/vendedores".
   *
   * Vale para tudo que passa por `conversaNoEscopo`: lista, leitura, envio,
   * ações e o sino. O recorte é `sessaoDoUsuarioWhere` (empresa + usuário +
   * vendedor); sem cadastro de vendedor, não vê nada.
   */
  private async filtroSessao(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<Prisma.WhatsappConversaWhereInput> {
    const sessao = await sessaoDoUsuarioWhere(tx, empresaId, user);
    if (!sessao) return { id: { in: [] } };
    return { empresaId, sessao };
  }

  /**
   * Escopo antigo, de equipe — hoje só para os indicadores do número
   * institucional, que ficaram fora da revisão de 06/10/2026.
   *
   * São duas origens, e elas não se somam por acaso:
   *
   * - **Aparelho de vendedor**: a conversa é de quem é dono da sessão, como
   *   sempre foi. O escopo de leitura decide se é só a própria ou a do time.
   * - **Número institucional**: a sessão não tem dono, então o corte é a quem
   *   a IA direcionou. Enquanto a triagem está em curso (`bot`) a conversa não
   *   aparece para ninguém — é o que impede o número geral de encher a caixa
   *   de todo mundo com "oi" de desconhecido.
   *
   * A fila **sem dono** (direcionada, mas sem vendedor escolhido: o cliente
   * não soube dizer com quem fala, ou o assunto é administrativo) aparece para
   * todos que atendem. É o desenho pedido — "direcionar a um vendedor ativo,
   * para que atenda e associe" —, e o primeiro que assumir leva.
   */
  private async filtroSessaoEquipe(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    vendedorIdQuery?: string,
    sessaoIdQuery?: string,
  ) {
    const escopo = await this.sessoes.escopoLeitura(tx, empresaId, user);

    // Conversa do institucional ainda em triagem não é de ninguém.
    const institucional = {
      sessao: { tipo: 'empresa' as const },
      atendimento: { not: 'bot' as const },
      ...(vendedorIdQuery ? { atendenteVendedorId: vendedorIdQuery } : {}),
    };

    if (escopo === null) {
      // Sem restrição (admin/diretor):
      // Quando um filtro operacional específico for pedido (sessão ou vendedor),
      // restringe estritamente a ele sem vazar outras conexões nem institucional.
      if (sessaoIdQuery) {
        return { sessaoId: sessaoIdQuery };
      }
      if (vendedorIdQuery) {
        return { sessao: { vendedorId: vendedorIdQuery } };
      }
      return {};
    }

    const permitidos = vendedorIdQuery
      ? escopo.includes(vendedorIdQuery)
        ? [vendedorIdQuery]
        : []
      : escopo;

    if (sessaoIdQuery) {
      return {
        sessaoId: sessaoIdQuery,
        OR: [
          { sessao: { vendedorId: { in: permitidos } } },
          institucional,
        ],
      };
    }

    return {
      OR: [
        { sessao: { vendedorId: { in: permitidos } } },
        ...(vendedorIdQuery
          ? []
          : [
              {
                ...institucional,
                OR: [
                  // Direcionada a mim (ou a alguém do meu time).
                  { atendenteVendedorId: { in: permitidos } },
                  // Fila sem dono: quem atende enxerga, e o primeiro assume.
                  ...(permitidos.length > 0
                    ? [{ atendenteVendedorId: null }]
                    : []),
                ],
              },
            ]),
      ],
    };
  }

  async listar(
    empresaId: string,
    user: AuthenticatedUser,
    query: WhatsappConversaQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `vendedorId`/`sessaoId` da query não ampliam nada: o filtro já é a
      // instância do próprio usuário, e o `sessaoId` abaixo só pode restringir.
      const filtro = await this.filtroSessao(tx, empresaId, user);

      // Usamos AND explícito para garantir que filtro de escopo/sessão NUNCA
      // seja sobrescrito pelo OR da busca de texto.
      const andConditions: any[] = [
        filtro,
        { arquivada: query.arquivadas },
        { contato: CONTATO_DE_ATENDIMENTO },
      ];

      if (query.sessaoId) {
        andConditions.push({ sessaoId: query.sessaoId });
      }

      if (query.clienteId) {
        andConditions.push({ clienteId: query.clienteId });
      }

      if (query.semVinculo) {
        andConditions.push({ clienteId: null });
      }

      if (query.importantes) {
        andConditions.push({ importante: true });
      }

      // A etiqueta é pessoal: só casa a do próprio usuário, mesmo que o
      // identificador de outra pessoa seja informado.
      if (query.etiquetaId) {
        andConditions.push({
          contato: {
            etiquetas: {
              some: {
                etiquetaId: query.etiquetaId,
                etiqueta: { usuarioId: user.id },
              },
            },
          },
        });
      }

      if (query.cidade) {
        andConditions.push({
          cliente: {
            municipio: { equals: query.cidade, mode: 'insensitive' as const },
          },
        });
      }

      if (query.cnaeId) {
        andConditions.push({
          cliente: {
            cnaes: { some: { cnaeId: query.cnaeId, deletedAt: null } },
          },
        });
      }

      if (query.busca) {
        andConditions.push({
          OR: [
            {
              contato: {
                nomeExibicao: {
                  contains: query.busca,
                  mode: 'insensitive' as const,
                },
              },
            },
            { contato: { telefoneNormalizado: { contains: query.busca } } },
            {
              cliente: {
                razaoSocial: {
                  contains: query.busca,
                  mode: 'insensitive' as const,
                },
              },
            },
          ],
        });
      }

      const where = {
        AND: andConditions,
      };

      const [total, linhas] = await Promise.all([
        tx.whatsappConversa.count({ where }),
        tx.whatsappConversa.findMany({
          where,
          include: {
            contato: { include: this.etiquetasDoUsuario(user.id) },
            cliente: {
              select: {
                razaoSocial: true,
                codigoErp: true,
                telefone: true,
                celular: true,
                // Dono da carteira do cliente — pode ser outro vendedor que
                // não o da sessão/atendente desta conversa (etiqueta na tela).
                vendedor: { select: { nome: true } },
              },
            },
            sessao: {
              select: {
                vendedorId: true,
                // Por qual número a conversa entrou — a lista da equipe mistura
                // conexões, e a resposta sai pela mesma conexão que recebeu.
                numero: true,
                vendedor: { select: { nome: true } },
              },
            },
            // Só a última mensagem, para a prévia da lista — trazer o rolo
            // inteiro de cada conversa aqui derrubaria a tela.
            mensagens: {
              orderBy: { criadaEm: 'desc' },
              take: 1,
              select: { conteudo: true, tipo: true },
            },
          },
          // Fixadas primeiro (a mais antiga fixada no alto), depois por atividade.
          orderBy: [
            { fixadaEm: { sort: 'asc', nulls: 'last' } },
            { ultimaMensagemEm: 'desc' },
            { updatedAt: 'desc' },
          ],
          skip: (query.pagina - 1) * query.tamanho,
          take: query.tamanho,
        }),
      ]);

      const sinais = await this.sinaisDoCliente(
        tx,
        user,
        linhas.map((c) => c.clienteId).filter((id): id is string => !!id),
      );
      const outrosAtendentes = await this.outrosAtendentes(tx, linhas);

      return {
        total,
        pagina: query.pagina,
        tamanho: query.tamanho,
        itens: linhas.map((c) => ({
          id: c.id,
          empresaId: c.empresaId,
          sessaoId: c.sessaoId,
          contato: {
            id: c.contato.id,
            jid: c.contato.jid,
            nomeExibicao: c.contato.nomeExibicao,
            telefoneNormalizado: c.contato.telefoneNormalizado,
            tipo: c.contato.tipo,
            email: c.contato.email,
            fotoUrl: c.contato.fotoUrl,
            clienteId: c.contato.clienteId,
            clienteContatoId: c.contato.clienteContatoId,
            clienteRazaoSocial: c.cliente?.razaoSocial ?? null,
            clienteCodigoErp: c.cliente?.codigoErp ?? null,
            clienteTelefones: [
              ...new Set(
                [
                  c.cliente?.telefone,
                  c.cliente?.celular,
                ].filter((telefone): telefone is string => !!telefone),
              ),
            ],
            ignorado: c.contato.ignorado,
          },
          clienteId: c.clienteId,
          ultimaMensagemEm: c.ultimaMensagemEm,
          ultimaMensagemPrevia: this.previa(c.mensagens[0]),
          naoLidas: c.naoLidas,
          arquivada: c.arquivada,
          importante: c.importante,
          fixadaEm: c.fixadaEm,
          etiquetas: c.contato.etiquetas.map((e) => e.etiqueta),
          vendedorId: c.sessao.vendedorId,
          vendedorNome: c.sessao.vendedor?.nome ?? "Empresa",
          clienteVendedorNome: c.cliente?.vendedor?.nome ?? null,
          sessaoNumero: c.sessao.numero,
          diasSemComprar: c.clienteId
            ? (sinais.diasSemComprar.get(c.clienteId) ?? null)
            : null,
          situacaoTitulos: c.clienteId
            ? (sinais.situacaoTitulos.get(c.clienteId) ?? null)
            : null,
          proximoRetornoEm: c.clienteId
            ? (sinais.proximoRetornoEm.get(c.clienteId) ?? null)
            : null,
          orcamentoAguardandoAprovacao: c.clienteId
            ? sinais.aprovacaoPendente.has(c.clienteId)
            : false,
          outrosAtendentes: outrosAtendentes.get(c.id) ?? [],
        })),
      };
    });
  }

  async obter(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conversaNoEscopo(tx, empresaId, user, id);
      const c = await tx.whatsappConversa.findUnique({
        where: { id },
        include: {
          contato: { include: this.etiquetasDoUsuario(user.id) },
          cliente: {
            select: {
              razaoSocial: true,
              codigoErp: true,
              telefone: true,
              celular: true,
              vendedor: { select: { nome: true } },
            },
          },
          sessao: {
            select: {
              vendedorId: true,
              numero: true,
              vendedor: { select: { nome: true } },
            },
          },
          mensagens: {
            orderBy: { criadaEm: 'desc' },
            take: 1,
            select: { conteudo: true, tipo: true },
          },
        },
      });
      if (!c) throw new NotFoundException('Conversa não encontrada');

      const sinais = await this.sinaisDoCliente(
        tx,
        user,
        c.clienteId ? [c.clienteId] : [],
      );

      return {
        id: c.id,
        empresaId: c.empresaId,
        sessaoId: c.sessaoId,
        contatoId: c.contatoId,
        contato: {
          id: c.contato.id,
          nomeExibicao: c.contato.nomeExibicao,
          telefoneNormalizado: c.contato.telefoneNormalizado,
          fotoUrl: c.contato.fotoUrl,
          clienteId: c.contato.clienteId,
          clienteContatoId: c.contato.clienteContatoId,
          clienteRazaoSocial: c.cliente?.razaoSocial ?? null,
          clienteCodigoErp: c.cliente?.codigoErp ?? null,
          clienteTelefones: [
            ...new Set(
              [
                c.cliente?.telefone,
                c.cliente?.celular,
              ].filter((telefone): telefone is string => !!telefone),
            ),
          ],
          ignorado: c.contato.ignorado,
        },
        clienteId: c.clienteId,
        ultimaMensagemEm: c.ultimaMensagemEm,
        ultimaMensagemPrevia: this.previa(c.mensagens[0]),
        naoLidas: c.naoLidas,
        arquivada: c.arquivada,
        importante: c.importante,
        fixadaEm: c.fixadaEm,
        etiquetas: c.contato.etiquetas.map((e) => e.etiqueta),
        vendedorId: c.sessao.vendedorId,
        vendedorNome: c.sessao.vendedor?.nome ?? 'Empresa',
        clienteVendedorNome: c.cliente?.vendedor?.nome ?? null,
        sessaoNumero: c.sessao.numero,
        diasSemComprar: c.clienteId
          ? (sinais.diasSemComprar.get(c.clienteId) ?? null)
          : null,
        situacaoTitulos: c.clienteId
          ? (sinais.situacaoTitulos.get(c.clienteId) ?? null)
          : null,
        proximoRetornoEm: c.clienteId
          ? (sinais.proximoRetornoEm.get(c.clienteId) ?? null)
          : null,
        orcamentoAguardandoAprovacao: c.clienteId
          ? sinais.aprovacaoPendente.has(c.clienteId)
          : false,
        outrosAtendentes: [],
      };
    });
  }

  /**
   * Onde parou o atendimento por WhatsApp com um cliente, **na conexão de
   * quem pergunta**.
   *
   * Parte do `clienteId`, o que o resto deste serviço evita — e por isso o
   * corte de sessão vem **antes**, no `where`: sem ele, um vendedor com o
   * cliente na carteira leria a conversa que outro teve com a mesma pessoa,
   * que é exatamente o que a regra do módulo proíbe.
   *
   * O corte aqui é o da **própria** sessão, e não o `filtroSessao` da tela.
   * Quem lê por aqui é o agente de IA, e vale a mesma decisão de
   * `mensagensDaPropriaConexao`: monitorar o time é olhar a tela; perguntar ao
   * assistente manda o texto para o provedor de IA. Com `filtroSessao`, um
   * supervisor recebia no chat a prévia da conversa e o nome do atendente do
   * subordinado.
   *
   * Devolve o suficiente para decidir se liga ou espera: quantas conversas,
   * quando foi o último contato e a prévia da última mensagem — a mesma que a
   * lista de atendimento já mostra. O rolo inteiro fica na tela.
   */
  async historicoDoClienteNaPropriaConexao(
    empresaId: string,
    user: AuthenticatedUser,
    clienteId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const vendedor = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true },
      });
      // Sem cadastro de vendedor não há conexão — e, portanto, nenhum
      // atendimento próprio a relatar. Zero conversas, não "todas".
      if (!vendedor) {
        return { conversas: 0, ultimoContato: null, itens: [] };
      }
      const conversas = await tx.whatsappConversa.findMany({
        where: { sessao: { vendedorId: vendedor.id }, empresaId, clienteId },
        include: {
          mensagens: {
            orderBy: { criadaEm: 'desc' },
            take: 1,
            select: { conteudo: true, tipo: true, direcao: true },
          },
        },
        orderBy: { ultimaMensagemEm: 'desc' },
        take: 5,
      });

      return {
        conversas: conversas.length,
        ultimoContato: conversas[0]?.ultimaMensagemEm ?? null,
        itens: conversas.map((c) => ({
          ultimaMensagemEm: c.ultimaMensagemEm,
          // `saida` = fomos nós que falamos por último — quem está devendo
          // resposta é a informação que decide o próximo passo.
          ultimaDe: c.mensagens[0]?.direcao ?? null,
          previa: this.previa(c.mensagens[0]),
          naoLidas: c.naoLidas,
          arquivada: c.arquivada,
          importante: c.importante,
        })),
      };
    });
  }

  /**
   * Quem mais está falando com estes mesmos contatos.
   *
   * O telefone do cliente não pertence a um atendimento: a mesma pessoa pode
   * estar em conversa com dois vendedores ao mesmo tempo, e nenhum dos dois
   * enxerga o outro — cada um só vê a própria sessão. Sem este aviso, dois
   * orçamentos concorrentes para o mesmo cliente saem sem ninguém perceber.
   *
   * Deliberadamente **fora** do escopo de leitura: a consulta atravessa as
   * sessões de outros vendedores de propósito. O que sai daqui é só o **nome
   * de quem atende** — nunca a conversa dele, que continua invisível para
   * quem não tem escopo sobre ela.
   */
  private async outrosAtendentes(
    tx: TenantTx,
    conversas: { id: string; contatoId: string; sessaoId: string }[],
  ) {
    const porConversa = new Map<string, string[]>();
    const contatoIds = [...new Set(conversas.map((c) => c.contatoId))];
    if (contatoIds.length === 0) return porConversa;

    const todas = await tx.whatsappConversa.findMany({
      where: { contatoId: { in: contatoIds } },
      select: {
        contatoId: true,
        sessaoId: true,
        sessao: { select: { vendedor: { select: { nome: true } } } },
      },
    });

    for (const conversa of conversas) {
      const nomes = todas
        .filter(
          (outra) =>
            outra.contatoId === conversa.contatoId &&
            outra.sessaoId !== conversa.sessaoId,
        )
        .map((outra) => outra.sessao.vendedor?.nome ?? "Empresa");
      if (nomes.length) porConversa.set(conversa.id, [...new Set(nomes)]);
    }
    return porConversa;
  }

  /**
   * Positivação e cobrança dos clientes da página, para os ícones da lista.
   *
   * **Duas consultas agregadas para a página inteira**, não uma por conversa:
   * com 30 linhas e dois indicadores, o N+1 seriam 60 idas ao banco a cada
   * atualização da lista — que roda a cada 15 s.
   *
   * Cada indicador respeita a permissão da rotina dona do dado: quem não pode
   * ver título no sistema não descobre a situação da cobrança por um ícone
   * colorido. Sem permissão, o campo vem nulo e a tela não mostra nada.
   */
  private async sinaisDoCliente(
    tx: TenantTx,
    user: AuthenticatedUser,
    clienteIds: string[],
  ) {
    const diasSemComprar = new Map<string, number | null>();
    const situacaoTitulos = new Map<string, WhatsappSituacaoTitulos>();
    const proximoRetornoEm = new Map<string, Date>();
    const aprovacaoPendente = new Set<string>();
    const ids = [...new Set(clienteIds)];
    if (ids.length === 0) {
      return {
        diasSemComprar,
        situacaoTitulos,
        proximoRetornoEm,
        aprovacaoPendente,
      };
    }

    const pode = (permissao: string) =>
      user.isAdmin || user.permissoes.includes(permissao);
    const hoje = inicioDoDia();

    if (pode('notas-saida.visualizar')) {
      // Comodato não é venda: contar a remessa como compra faria um cliente
      // que só recebeu equipamento aparecer como positivado.
      const compras = await tx.notaSaida.groupBy({
        by: ['clienteId'],
        where: {
          clienteId: { in: ids },
          deletedAt: null,
          ativo: true,
          comodato: false,
        },
        _max: { dtEmissao: true },
      });
      for (const linha of compras) {
        if (!linha.clienteId) continue;
        const ultima = linha._max.dtEmissao;
        diasSemComprar.set(
          linha.clienteId,
          ultima
            ? Math.max(
                0,
                Math.floor(
                  (hoje.getTime() - inicioDoDia(ultima).getTime()) / 86_400_000,
                ),
              )
            : null,
        );
      }
    }

    if (pode('titulos-receber.visualizar')) {
      // O vencimento mais antigo entre os títulos em aberto decide a cor: é o
      // pior caso, que é o que o vendedor precisa ver antes de abrir a
      // conversa. `_min` ignora nulos, então título sem vencimento não
      // inventa atraso.
      const cobranca = await tx.tituloReceber.groupBy({
        by: ['clienteId'],
        where: {
          clienteId: { in: ids },
          deletedAt: null,
          ativo: true,
          dtBaixa: null,
        },
        _min: { vencimento: true },
      });
      const emSeteDias = new Date(hoje.getTime() + 7 * 86_400_000);
      for (const linha of cobranca) {
        if (!linha.clienteId) continue;
        const vence = linha._min.vencimento;
        situacaoTitulos.set(
          linha.clienteId,
          !vence
            ? 'em_dia'
            : vence.getTime() < hoje.getTime()
              ? 'vencido'
              : vence.getTime() <= emSeteDias.getTime()
                ? 'vencendo'
                : 'em_dia',
        );
      }
    }

    if (pode('atividades.visualizar')) {
      const retornos = await tx.atividade.findMany({
        where: {
          clienteId: { in: ids },
          concluida: false,
          ativo: true,
          deletedAt: null,
          dataVencimento: { not: null },
        },
        select: { clienteId: true, dataVencimento: true },
        orderBy: { dataVencimento: 'asc' },
      });
      for (const retorno of retornos) {
        if (
          retorno.clienteId &&
          retorno.dataVencimento &&
          !proximoRetornoEm.has(retorno.clienteId)
        ) {
          proximoRetornoEm.set(retorno.clienteId, retorno.dataVencimento);
        }
      }
    }

    if (pode('orcamentos.visualizar')) {
      const pendentes = await tx.orcamento.findMany({
        where: {
          clienteId: { in: ids },
          ativo: true,
          deletedAt: null,
          descontoSolicitadoEm: { not: null },
          descontoAutorizadoEm: null,
        },
        select: { clienteId: true },
        distinct: ['clienteId'],
      });
      pendentes.forEach((orcamento) =>
        orcamento.clienteId && aprovacaoPendente.add(orcamento.clienteId),
      );
    }

    return {
      diasSemComprar,
      situacaoTitulos,
      proximoRetornoEm,
      aprovacaoPendente,
    };
  }

  private previa(ultima?: { conteudo: string | null; tipo: string }) {
    if (!ultima) return null;
    if (ultima.tipo !== 'texto') return `[${ultima.tipo}]`;
    const texto = (ultima.conteudo ?? '').replace(/\s+/g, ' ').trim();
    return texto.length > PREVIA_TAMANHO
      ? `${texto.slice(0, PREVIA_TAMANHO)}…`
      : texto;
  }

  /** Carrega a conversa garantindo que o usuário pode lê-la. 404 fora do escopo. */
  private async conversaNoEscopo(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    const filtro = await this.filtroSessao(tx, empresaId, user);
    const conversa = await tx.whatsappConversa.findFirst({
      where: { id: conversaId, ...filtro },
      include: {
        contato: true,
        sessao: {
          select: {
            id: true,
            vendedorId: true,
            usuarioId: true,
            status: true,
            tipo: true,
            numero: true,
            vendedor: { select: { nome: true } },
          },
        },
      },
    });
    // 404 e não 403: fora do escopo, a conversa não deve nem revelar que existe.
    if (!conversa) throw new NotFoundException('Conversa não encontrada');
    return conversa;
  }

  /** Carrega a conversa garantindo que está no escopo gerencial (incluindo vendedores inativos). */
  private async conversaNoEscopoGerencial(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    const escopo = await escopoHistoricoWhatsapp(tx, empresaId, user);
    if (escopo !== null && escopo.length === 0) {
      throw new NotFoundException('Conversa não encontrada');
    }

    const conversa = await tx.whatsappConversa.findFirst({
      where: {
        id: conversaId,
        empresaId,
        ...(escopo !== null ? { sessao: { vendedorId: { in: escopo } } } : {}),
      },
      include: {
        contato: true,
        cliente: {
          select: {
            razaoSocial: true,
            codigoErp: true,
            telefone: true,
            celular: true,
          },
        },
        sessao: {
          select: {
            id: true,
            vendedorId: true,
            usuarioId: true,
            status: true,
            tipo: true,
            numero: true,
            vendedor: { select: { id: true, nome: true, deletedAt: true } },
          },
        },
      },
    });

    if (!conversa) throw new NotFoundException('Conversa não encontrada');
    return conversa;
  }

  /**
   * Assume uma conversa do número institucional.
   *
   * É o passo que a IA não dá: ela direciona, mas quem vira dono é quem clica.
   * Sem isso, "direcionado para o time" ficaria sem responsável, e a conversa
   * seria de todos e de ninguém.
   *
   * Assumir o que já é de outro é recusado — não porque a leitura seja
   * proibida (supervisor lê o time), mas porque tomar o atendimento de alguém
   * que está no meio de uma conversa é diferente de pegar o que está na fila.
   */
  async assumirAtendimento(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(tx, empresaId, user, conversaId);

      if (conversa.sessao.tipo !== 'empresa') {
        throw new BadRequestException(
          'Só conversa do número da empresa é assumida — a do aparelho já é do vendedor dono.',
        );
      }
      if (conversa.atendimento === 'bot') {
        throw new BadRequestException(
          'O atendimento automático ainda está com esta conversa.',
        );
      }

      const vendedor = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null, ativo: true },
        select: { id: true },
      });
      if (!vendedor) {
        throw new BadRequestException(
          'Seu usuário não tem cadastro de vendedor ativo para assumir atendimentos.',
        );
      }

      if (
        conversa.atendenteVendedorId &&
        conversa.atendenteVendedorId !== vendedor.id &&
        conversa.atendimento === 'humano'
      ) {
        throw new ConflictException(
          'Esta conversa já está sendo atendida por outra pessoa.',
        );
      }

      return tx.whatsappConversa.update({
        where: { id: conversaId },
        data: {
          atendimento: 'humano',
          atendenteVendedorId: vendedor.id,
          // Só na primeira vez: reassumir depois de devolver ao bot nao pode
          // reescrever o marco e apagar a espera que houve.
          ...(conversa.assumidaEm ? {} : { assumidaEm: new Date() }),
        },
        select: { id: true, atendimento: true, atendenteVendedorId: true },
      });
    });
  }

  /**
   * Indicadores de espera do número institucional.
   *
   * Responde três perguntas, e cada uma pede um recorte diferente:
   *
   * - **quantos estão esperando agora**, e há quanto tempo o mais antigo —
   *   é o número que pede ação, e sai do estado atual, não de média;
   * - **quanto se espera até ser atendido** — de `direcionadaEm` a
   *   `assumidaEm`, nas que já foram assumidas;
   * - **quanto se leva até associar o cliente** — da primeira mensagem
   *   (`createdAt`) a `clienteVinculadoEm`.
   *
   * Conversa sem os dois marcos fica de fora de cada média, em vez de entrar
   * como zero: as que já estavam em andamento antes desta medição existir têm
   * o marco nulo, e contá-las como espera zero puxaria a média para baixo
   * exatamente onde o indicador precisa ser confiável.
   */
  async indicadoresAtendimento(
    empresaId: string,
    user: AuthenticatedUser,
    dias = 30,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const filtro = await this.filtroSessaoEquipe(tx, empresaId, user);
      const desde = new Date();
      desde.setDate(desde.getDate() - dias);

      const [aguardando, concluidas] = await Promise.all([
        tx.whatsappConversa.findMany({
          where: {
            ...filtro,
            sessao: { tipo: 'empresa' },
            atendimento: 'aguardando',
          },
          select: {
            id: true,
            assunto: true,
            direcionadaEm: true,
            clienteId: true,
            atendenteVendedorId: true,
          },
          orderBy: { direcionadaEm: 'asc' },
        }),
        tx.whatsappConversa.findMany({
          where: {
            ...filtro,
            sessao: { tipo: 'empresa' },
            createdAt: { gte: desde },
          },
          select: {
            createdAt: true,
            direcionadaEm: true,
            assumidaEm: true,
            clienteVinculadoEm: true,
          },
        }),
      ]);

      const agora = Date.now();
      const minutos = (de: Date, ate: Date) =>
        Math.max(0, Math.round((ate.getTime() - de.getTime()) / 60_000));

      const esperasAteAtender = concluidas
        .filter((c) => c.direcionadaEm && c.assumidaEm)
        .map((c) => minutos(c.direcionadaEm!, c.assumidaEm!));
      const esperasAteAssociar = concluidas
        .filter((c) => c.clienteVinculadoEm)
        .map((c) => minutos(c.createdAt, c.clienteVinculadoEm!));

      const media = (xs: number[]) =>
        xs.length === 0
          ? null
          : Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);

      return {
        aguardando: {
          total: aguardando.length,
          semDono: aguardando.filter((c) => !c.atendenteVendedorId).length,
          semCliente: aguardando.filter((c) => !c.clienteId).length,
          esperaMaiorMin: aguardando[0]?.direcionadaEm
            ? Math.round(
                (agora - aguardando[0].direcionadaEm.getTime()) / 60_000,
              )
            : null,
          conversas: aguardando.slice(0, 20).map((c) => ({
            conversaId: c.id,
            assunto: c.assunto,
            esperandoHaMin: c.direcionadaEm
              ? Math.round((agora - c.direcionadaEm.getTime()) / 60_000)
              : null,
            semDono: !c.atendenteVendedorId,
            semCliente: !c.clienteId,
          })),
        },
        periodoDias: dias,
        tempoAteAtenderMin: media(esperasAteAtender),
        tempoAteAssociarMin: media(esperasAteAssociar),
        amostraAtendimentos: esperasAteAtender.length,
        amostraAssociacoes: esperasAteAssociar.length,
      };
    });
  }

  /**
   * Encerra o atendimento humano e devolve a conversa ao atendimento
   * automático.
   *
   * Não apaga nada nem arquiva: a próxima mensagem do cliente é um assunto
   * novo, e a triagem recomeça — que é o que faz o número institucional
   * funcionar sem alguém de plantão.
   */
  async encerrarAtendimento(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(tx, empresaId, user, conversaId);

      if (conversa.sessao.tipo !== 'empresa') {
        throw new BadRequestException(
          'Só conversa do número da empresa passa pelo atendimento automático.',
        );
      }

      return tx.whatsappConversa.update({
        where: { id: conversaId },
        data: {
          atendimento: 'bot',
          atendenteVendedorId: null,
          assunto: null,
          direcionadaEm: null,
          // Assunto novo começa do começo: a saudação da empresa volta a
          // valer para a próxima mensagem.
          saudadoEm: null,
        },
        select: { id: true, atendimento: true },
      });
    });
  }

  /**
   * A conversa, se o usuário puder lê-la. Exposto para o agendamento aplicar
   * o mesmo corte de escopo sem reimplementá-lo.
   */
  conversaNoEscopoPublica(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    return this.conversaNoEscopo(tx, empresaId, user, conversaId);
  }

  /**
   * A conversa, se o usuário puder **falar** nela — leitura mais a regra de
   * que só o dono da sessão envia. É a porta única de quem manda mensagem,
   * agendada ou não: agendar não pode ser um contorno da permissão.
   */
  async conversaParaEnvio(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    const conversa = await this.conversaNoEscopo(
      tx,
      empresaId,
      user,
      conversaId,
    );
    await this.garantirDono(tx, empresaId, user, conversa);
    return conversa;
  }

  async mensagens(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    query: WhatsappMensagemQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(tx, empresaId, user, conversaId);

      const linhas = await tx.whatsappMensagem.findMany({
        where: {
          conversaId,
          ...(query.antesDe
            ? { criadaEm: { lt: new Date(query.antesDe) } }
            : {}),
        },
        // No máximo duas por mensagem (uma de cada lado), então vêm juntas em
        // vez de numa segunda consulta.
        include: {
          reacoes: { select: { emoji: true, deQuem: true } },
        },
        orderBy: { criadaEm: 'desc' },
        take: query.tamanho,
      });
      // Devolve em ordem cronológica: a paginação é para trás, a leitura é para
      // frente.
      const usuarioIds = [
        ...new Set(
          linhas
            .map((mensagem) => mensagem.enviadaPor)
            .filter((id): id is string => !!id),
        ),
      ];
      const usuarios = usuarioIds.length
        ? await tx.usuario.findMany({
            where: { id: { in: usuarioIds } },
            select: { id: true, nome: true, nomeWhatsapp: true, usarNomeWhatsapp: true },
          })
        : [];
      const nomeUsuario = new Map(
        // O mesmo nome que assinou no aparelho do cliente (ver nomeDeAssinatura).
        usuarios.map((usuario) => [
          usuario.id,
          (usuario.usarNomeWhatsapp && usuario.nomeWhatsapp?.trim()) || usuario.nome,
        ]),
      );
      const nomeContato =
        conversa.contato.nomeExibicao ??
        conversa.contato.telefoneNormalizado ??
        'Contato';

      return linhas.reverse().map((mensagem) => ({
        ...mensagem,
        numeroSessao: mensagem.numeroSessao ?? conversa.sessao.numero,
        enviadaPorNome: mensagem.enviadaPor
          ? nomeUsuario.get(mensagem.enviadaPor) ?? null
          : null,
        autorNome:
          mensagem.direcao === 'entrada'
            ? nomeContato
            : mensagem.enviadaPor
              ? nomeUsuario.get(mensagem.enviadaPor) ?? 'Atendente'
              : 'Atendente',
      }));
    });
  }

  /**
   * Leitura de mensagens no Histórico Gerencial (somente leitura, com escopo estendido para inativos).
   */
  async mensagensGerencial(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    query: WhatsappMensagemQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopoGerencial(
        tx,
        empresaId,
        user,
        conversaId,
      );

      const linhas = await tx.whatsappMensagem.findMany({
        where: {
          conversaId,
          ...(query.antesDe
            ? { criadaEm: { lt: new Date(query.antesDe) } }
            : {}),
        },
        include: {
          reacoes: { select: { emoji: true, deQuem: true } },
        },
        orderBy: { criadaEm: 'desc' },
        take: query.tamanho,
      });

      const usuarioIds = [
        ...new Set(
          linhas
            .map((mensagem) => mensagem.enviadaPor)
            .filter((id): id is string => !!id),
        ),
      ];
      const usuarios = usuarioIds.length
        ? await tx.usuario.findMany({
            where: { id: { in: usuarioIds } },
            select: { id: true, nome: true, nomeWhatsapp: true, usarNomeWhatsapp: true },
          })
        : [];
      const nomeUsuario = new Map(
        // O mesmo nome que assinou no aparelho do cliente (ver nomeDeAssinatura).
        usuarios.map((usuario) => [
          usuario.id,
          (usuario.usarNomeWhatsapp && usuario.nomeWhatsapp?.trim()) || usuario.nome,
        ]),
      );
      const nomeContato =
        conversa.contato.nomeExibicao ??
        conversa.contato.telefoneNormalizado ??
        'Contato';

      return linhas.reverse().map((mensagem) => ({
        ...mensagem,
        numeroSessao: mensagem.numeroSessao ?? conversa.sessao.numero,
        enviadaPorNome: mensagem.enviadaPor
          ? nomeUsuario.get(mensagem.enviadaPor) ?? null
          : null,
        autorNome:
          mensagem.direcao === 'entrada'
            ? nomeContato
            : mensagem.enviadaPor
              ? nomeUsuario.get(mensagem.enviadaPor) ??
                conversa.sessao.vendedor?.nome ??
                'Atendente'
              : conversa.sessao.vendedor?.nome ?? 'Atendente',
      }));
    });
  }

  /**
   * Opções de filtros para a rotina Gerencial de Histórico do WhatsApp.
   * Lista vendedores sob a responsabilidade do usuário (ativos e inativos)
   * e números de telefone registrados na empresa.
   */
  async listarGerencialFiltros(
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<WhatsappHistoricoFiltros> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await escopoHistoricoWhatsapp(tx, empresaId, user);
      if (escopo !== null && escopo.length === 0) {
        return { vendedores: [], numeros: [] };
      }

      // Vendedores do escopo (ativos e inativos) que têm ou tiveram instância
      // de WhatsApp. Sem esse corte, o seletor de um gerente listava a equipe
      // inteira (dezenas), quase toda sem WhatsApp — escolher um deles só
      // devolvia lista vazia.
      const vendedoresDb = await tx.vendedor.findMany({
        where: {
          empresaId,
          ...(escopo !== null ? { id: { in: escopo } } : {}),
          OR: [
            { whatsappSessoes: { some: {} } },
            { whatsappSessaoPeriodos: { some: {} } },
          ],
        },
        select: {
          id: true,
          nome: true,
          deletedAt: true,
        },
        orderBy: { nome: 'asc' },
      });

      // Períodos e sessões para obter números utilizados
      const [periodos, sessoes] = await Promise.all([
        tx.whatsappSessaoPeriodo.findMany({
          where: {
            empresaId,
            ...(escopo !== null ? { vendedorId: { in: escopo } } : {}),
          },
          select: {
            numero: true,
            vendedorId: true,
            vendedor: { select: { nome: true } },
          },
          orderBy: { conectadoEm: 'desc' },
        }),
        tx.whatsappSessao.findMany({
          where: {
            empresaId,
            numero: { not: null },
            ...(escopo !== null ? { vendedorId: { in: escopo } } : {}),
          },
          select: {
            numero: true,
            status: true,
            vendedorId: true,
            vendedor: { select: { nome: true } },
          },
        }),
      ]);

      const mapaNumeros = new Map<
        string,
        { vendedorId: string | null; vendedorNome: string | null }
      >();
      for (const p of periodos) {
        if (!mapaNumeros.has(p.numero)) {
          mapaNumeros.set(p.numero, {
            vendedorId: p.vendedorId,
            vendedorNome: p.vendedor?.nome ?? null,
          });
        }
      }
      for (const s of sessoes) {
        if (s.numero && !mapaNumeros.has(s.numero)) {
          mapaNumeros.set(s.numero, {
            vendedorId: s.vendedorId,
            vendedorNome: s.vendedor?.nome ?? null,
          });
        }
      }

      // O que está conectado **hoje** — o mesmo critério do painel "Instâncias
      // dos vendedores". Os demais são números que algum vendedor já usou
      // (`whatsappSessaoPeriodo`, mantido mesmo depois de a instância ser
      // excluída pelo Admin): continuam no filtro, para achar conversa antiga,
      // mas marcados como desconectados — sem isso pareciam instâncias vivas.
      const numerosConectados = new Set(
        sessoes.filter((s) => s.status === 'conectada').map((s) => s.numero),
      );

      const numeros = Array.from(mapaNumeros.entries())
        .map(([numero, dono]) => ({
          numero,
          vendedorId: dono.vendedorId,
          vendedorNome: dono.vendedorNome,
          conectado: numerosConectados.has(numero),
        }))
        .sort((a, b) => a.numero.localeCompare(b.numero));

      return {
        vendedores: vendedoresDb.map((v) => ({
          id: v.id,
          nome: v.nome,
          ativo: v.deletedAt === null,
        })),
        numeros,
      };
    });
  }

  /**
   * Lista conversas para a auditoria gerencial do histórico do WhatsApp.
   * Suporta filtros por vendedor (inclusive inativo), número, cliente, data e busca de texto.
   */
  async listarGerencialConversas(
    empresaId: string,
    user: AuthenticatedUser,
    query: WhatsappHistoricoConversaQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await escopoHistoricoWhatsapp(tx, empresaId, user);
      if (escopo !== null && escopo.length === 0) {
        return {
          total: 0,
          pagina: query.pagina,
          tamanho: query.tamanho,
          itens: [],
        };
      }

      const andConditions: Prisma.WhatsappConversaWhereInput[] = [
        { empresaId },
      ];

      // Escopo hierárquico + filtro específico de vendedor
      const pedidos = vendedoresDoFiltro(query);
      if (pedidos) {
        const ok = vendedoresPermitidos(escopo, pedidos);
        if (!ok.length) {
          return {
            total: 0,
            pagina: query.pagina,
            tamanho: query.tamanho,
            itens: [],
          };
        }
        andConditions.push({
          sessao: { vendedorId: { in: ok } },
        });
      } else if (escopo !== null) {
        andConditions.push({
          sessao: { vendedorId: { in: escopo } },
        });
      }

      // Filtro por cliente
      if (query.clienteId) {
        andConditions.push({ clienteId: query.clienteId });
      }

      // Filtro por número
      if (query.numero) {
        const num = query.numero.trim();
        andConditions.push({
          OR: [
            { sessao: { numero: num } },
            { mensagens: { some: { numeroSessao: num } } },
            { sessao: { periodos: { some: { numero: num } } } },
          ],
        });
      }

      // Filtro por período de datas (de / ate)
      if (query.de || query.ate) {
        const dataCond: Prisma.DateTimeNullableFilter = {};
        if (query.de) {
          const deDate = new Date(query.de);
          if (!isNaN(deDate.getTime())) {
            dataCond.gte = deDate;
          }
        }
        if (query.ate) {
          const ateDate = new Date(query.ate);
          if (!isNaN(ateDate.getTime())) {
            if (query.ate.length === 10) {
              ateDate.setHours(23, 59, 59, 999);
            }
            dataCond.lte = ateDate;
          }
        }
        andConditions.push({
          ultimaMensagemEm: dataCond,
        });
      }

      // Busca por texto
      if (query.busca) {
        const b = query.busca.trim();
        const digitos = b.replace(/\D/g, '');
        andConditions.push({
          OR: [
            { contato: { nomeExibicao: { contains: b, mode: 'insensitive' } } },
            ...(digitos ? [{ contato: { telefoneNormalizado: { contains: digitos } } }] : []),
            { cliente: { razaoSocial: { contains: b, mode: 'insensitive' } } },
            { cliente: { nomeFantasia: { contains: b, mode: 'insensitive' } } },
            ...(digitos ? [{ cliente: { cnpjCpf: { contains: digitos } } }] : []),
            { sessao: { vendedor: { nome: { contains: b, mode: 'insensitive' } } } },
            { mensagens: { some: { conteudo: { contains: b, mode: 'insensitive' } } } },
          ],
        });
      }

      const where: Prisma.WhatsappConversaWhereInput = {
        AND: andConditions,
      };

      const [total, linhas] = await Promise.all([
        tx.whatsappConversa.count({ where }),
        tx.whatsappConversa.findMany({
          where,
          include: {
            contato: true,
            cliente: {
              select: {
                razaoSocial: true,
                codigoErp: true,
                telefone: true,
                celular: true,
                vendedor: { select: { nome: true } },
              },
            },
            sessao: {
              select: {
                vendedorId: true,
                numero: true,
                vendedor: { select: { id: true, nome: true, deletedAt: true } },
              },
            },
            mensagens: {
              orderBy: { criadaEm: 'desc' },
              take: 1,
              select: { conteudo: true, tipo: true, criadaEm: true, numeroSessao: true },
            },
          },
          orderBy: [{ ultimaMensagemEm: 'desc' }, { updatedAt: 'desc' }],
          skip: (query.pagina - 1) * query.tamanho,
          take: query.tamanho,
        }),
      ]);

      const sinais = await this.sinaisDoCliente(
        tx,
        user,
        linhas.map((c) => c.clienteId).filter((id): id is string => !!id),
      );

      return {
        total,
        pagina: query.pagina,
        tamanho: query.tamanho,
        itens: linhas.map((c) => ({
          id: c.id,
          empresaId: c.empresaId,
          sessaoId: c.sessaoId,
          contato: {
            id: c.contato.id,
            jid: c.contato.jid,
            nomeExibicao: c.contato.nomeExibicao,
            telefoneNormalizado: c.contato.telefoneNormalizado,
            tipo: c.contato.tipo,
            email: c.contato.email,
            fotoUrl: c.contato.fotoUrl,
            clienteId: c.contato.clienteId,
            clienteContatoId: c.contato.clienteContatoId,
            clienteRazaoSocial: c.cliente?.razaoSocial ?? null,
            clienteCodigoErp: c.cliente?.codigoErp ?? null,
            clienteTelefones: [
              ...new Set(
                [
                  c.cliente?.telefone,
                  c.cliente?.celular,
                ].filter((tel): tel is string => !!tel),
              ),
            ],
            ignorado: c.contato.ignorado,
          },
          clienteId: c.clienteId,
          ultimaMensagemEm: c.ultimaMensagemEm,
          ultimaMensagemPrevia: this.previa(c.mensagens[0]),
          naoLidas: c.naoLidas,
          arquivada: c.arquivada,
          importante: c.importante,
          vendedorId: c.sessao.vendedorId,
          vendedorNome: c.sessao.vendedor?.nome ?? 'Empresa',
          clienteVendedorNome: c.cliente?.vendedor?.nome ?? null,
          vendedorAtivo: c.sessao.vendedor ? c.sessao.vendedor.deletedAt === null : true,
          sessaoNumero: c.mensagens[0]?.numeroSessao ?? c.sessao.numero,
          diasSemComprar: c.clienteId
            ? (sinais.diasSemComprar.get(c.clienteId) ?? null)
            : null,
          situacaoTitulos: c.clienteId
            ? (sinais.situacaoTitulos.get(c.clienteId) ?? null)
            : null,
          proximoRetornoEm: c.clienteId
            ? (sinais.proximoRetornoEm.get(c.clienteId) ?? null)
            : null,
          orcamentoAguardandoAprovacao: c.clienteId
            ? sinais.aprovacaoPendente.has(c.clienteId)
            : false,
          outrosAtendentes: [],
        })),
      };
    });
  }

  /** Eventos comerciais internos, separados das mensagens enviadas ao cliente. */
  async eventos(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conversaNoEscopo(tx, empresaId, user, conversaId);
      return this.eventosDaConversa(tx, conversaId);
    });
  }

  /**
   * Os mesmos eventos, no Histórico do WhatsApp (gerencial, só leitura).
   *
   * É onde a anotação interna "fica no histórico": o supervisor lê a
   * conversa da equipe com as anotações de quem atendeu, no mesmo recorte de
   * escopo das mensagens dessa tela.
   */
  async eventosGerencial(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conversaNoEscopoGerencial(tx, empresaId, user, conversaId);
      return this.eventosDaConversa(tx, conversaId);
    });
  }

  /**
   * Anotação interna na conversa: aparece na linha do tempo e no histórico,
   * e **não vai ao cliente** — não passa pelo provedor em ponto nenhum.
   *
   * Mora em `whatsapp_acoes` (acao `anotacao`), a linha de eventos internos
   * da conversa, e por isso também não entra no histórico que a sugestão de
   * resposta manda ao provedor de IA, que lê só as mensagens. É registro: não
   * se edita nem se apaga, como o resto dessa tabela.
   *
   * Vale para a instância do próprio usuário (mesmo recorte do Atendimento) e
   * não exige aparelho conectado — anotar não envia nada.
   */
  async anotar(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    texto: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conversaNoEscopo(tx, empresaId, user, conversaId);
      await tx.whatsappAcaoRegistro.create({
        data: {
          empresaId,
          conversaId,
          acao: 'anotacao',
          detalhe: { texto },
          executadaPor: user.id,
        },
      });
      return this.eventosDaConversa(tx, conversaId);
    });
  }

  /** O que se inclui do contato para trazer **só as etiquetas do próprio usuário**. */
  private etiquetasDoUsuario(usuarioId: string) {
    return {
      etiquetas: {
        where: { etiqueta: { usuarioId } },
        include: { etiqueta: { select: { id: true, nome: true, cor: true } } },
      },
    } as const;
  }

  /**
   * Fixa ou solta a conversa no topo da lista.
   *
   * Só quem pode **falar** na conversa (o dono da conexão) fixa: é a lista dele
   * que se organiza, e o supervisor não reordena a lista do vendedor. O teto é
   * de 4 por conexão — mais do que isso deixa de ser "fixado" e vira uma
   * segunda lista.
   */
  async marcarFixada(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    fixada: boolean,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaParaEnvio(
        tx,
        empresaId,
        user,
        conversaId,
      );
      if (fixada && !conversa.fixadaEm) {
        const fixadas = await tx.whatsappConversa.count({
          where: { sessaoId: conversa.sessaoId, fixadaEm: { not: null } },
        });
        if (fixadas >= LIMITE_CONVERSAS_FIXADAS) {
          throw new BadRequestException(
            `Você já tem ${LIMITE_CONVERSAS_FIXADAS} conversas fixadas. Solte uma para fixar outra.`,
          );
        }
      }
      const fixadaEm = fixada ? (conversa.fixadaEm ?? new Date()) : null;
      await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { fixadaEm },
      });
      return { fixadaEm };
    });
  }

  /** Cidades e CNAEs que existem nas conversas do usuário — as opções dos filtros. */
  async filtros(empresaId: string, user: AuthenticatedUser) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const filtro = await this.filtroSessao(tx, empresaId, user);
      const linhas = await tx.whatsappConversa.findMany({
        where: { AND: [filtro, { arquivada: false }, { clienteId: { not: null } }] },
        select: {
          cliente: {
            select: {
              municipio: true,
              cnaes: {
                where: { deletedAt: null },
                select: {
                  cnae: { select: { id: true, codigoErp: true, descricao: true } },
                },
              },
            },
          },
        },
        take: 3000,
      });
      const cidades = new Map<string, string>();
      const cnaes = new Map<string, { id: string; codigo: string | null; descricao: string }>();
      for (const { cliente } of linhas) {
        const cidade = cliente?.municipio?.trim();
        if (cidade && !cidades.has(cidade.toLowerCase())) {
          cidades.set(cidade.toLowerCase(), cidade);
        }
        for (const { cnae } of cliente?.cnaes ?? []) {
          cnaes.set(cnae.id, {
            id: cnae.id,
            codigo: cnae.codigoErp,
            descricao: cnae.descricao,
          });
        }
      }
      return {
        cidades: [...cidades.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')),
        cnaes: [...cnaes.values()].sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR')),
      };
    });
  }

  /** Marca ou desmarca a conversa como importante (vale o escopo da conversa). */
  async marcarImportante(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    importante: boolean,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conversaNoEscopo(tx, empresaId, user, conversaId);
      await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { importante },
      });
      return { importante };
    });
  }

  private async eventosDaConversa(tx: TenantTx, conversaId: string) {
    const eventos = await tx.whatsappAcaoRegistro.findMany({
      where: { conversaId },
      orderBy: { criadaEm: 'asc' },
    });
    const usuarioIds = [
      ...new Set(
        eventos
          .map((evento) => evento.executadaPor)
          .filter((id): id is string => !!id),
      ),
    ];
    const usuarios = usuarioIds.length
      ? await tx.usuario.findMany({
          where: { id: { in: usuarioIds } },
          select: { id: true, nome: true },
        })
      : [];
    const nomePorId = new Map(
      usuarios.map((usuario) => [usuario.id, usuario.nome]),
    );

    return eventos.map((evento) => ({
      id: evento.id,
      acao: evento.acao,
      orcamentoId: evento.orcamentoId,
      atividadeId: evento.atividadeId,
      tituloReceberId: evento.tituloReceberId,
      detalhe:
        evento.detalhe &&
        typeof evento.detalhe === 'object' &&
        !Array.isArray(evento.detalhe)
          ? evento.detalhe
          : null,
      executadaPorNome: evento.executadaPor
        ? (nomePorId.get(evento.executadaPor) ?? null)
        : null,
      criadaEm: evento.criadaEm,
    }));
  }

  /**
   * Envia mensagem pela sessão da conversa.
   *
   * A mensagem só é gravada depois que o worker confirma o envio — gravar antes
   * deixaria no histórico do vendedor uma mensagem que o cliente nunca recebeu.
   */
  async enviar(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    input: WhatsappEnviar,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );

      // Supervisor lê, mas não fala pelo aparelho do subordinado: quem envia é
      // o dono da sessão.
      await this.garantirDono(tx, empresaId, user, conversa);
      await this.garantirJanelaAberta(empresaId, conversa, tx);

      // Resposta a botão sai sem assinatura — mas só se for mesmo isso:
      // mensagem citada recebida, com botões, e o texto igual a um deles.
      // Fora disso, assina quem ligou "Usar" no perfil (ver nomeDeAssinatura).
      let semAssinatura = false;
      if (input.respostaBotao) {
        const citada = input.respondeuA
          ? await tx.whatsappMensagem.findFirst({
              where: { conversaId, externoId: input.respondeuA },
              select: { direcao: true, tipo: true, interativo: true },
            })
          : null;
        const botoes =
          citada?.direcao === 'entrada' && citada.tipo === 'botoes'
            ? ((citada.interativo as { botoes?: { texto?: unknown }[] } | null)
                ?.botoes ?? [])
            : [];
        if (!botoes.some((b) => b.texto === input.texto)) {
          throw new BadRequestException(
            'Resposta de botão só vale para uma opção da mensagem citada.',
          );
        }
        semAssinatura = true;
      }

      const assinatura = await nomeDeAssinatura(tx, user);
      const enviada = await this.provedores.enviarTexto(
        empresaId,
        conversa.sessaoId,
        {
          jid: conversa.contato.jid,
          texto: semAssinatura
            ? input.texto
            : mensagemComAutor(assinatura, input.texto),
          respondeuA: input.respondeuA ?? null,
        },
        tx,
      );

      const mensagem = await tx.whatsappMensagem.create({
        data: {
          empresaId,
          conversaId,
          externoId: enviada.externoId,
          direcao: 'saida',
          tipo: 'texto',
          conteudo: input.texto,
          respondeuA: input.respondeuA ?? null,
          enviadaPor: user.id,
          statusEntrega: 'enviada',
          numeroSessao: conversa.sessao.numero,
        },
      });

      await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { ultimaMensagemEm: mensagem.criadaEm },
      });

      // O atendimento entra no histórico do cliente — um registro por dia,
      // atualizado a cada mensagem (ver `registrarAtendimentoWhatsapp`).
      await registrarAtendimentoWhatsapp(tx, {
        empresaId,
        autor: user.id,
        clienteId: conversa.clienteId,
        vendedorId: conversa.sessao.vendedorId,
        quando: mensagem.criadaEm,
      });

      return mensagem;
    });
  }

  /**
   * Envia mensagem interativa da Evolution GO: botões, lista, enquete,
   * localização, contato ou link com prévia. Mesmo molde do `enviar` —
   * escopo, dono da instância, gravação só depois da confirmação do gateway.
   *
   * O conteúdo estruturado vai em `interativo` (é o que a bolha desenha) **com
   * os ids gerados**, para o clique do cliente (`ButtonClick`) achar a opção.
   */
  async enviarInterativo(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    input: WhatsappEnviarInterativo,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      await this.garantirDono(tx, empresaId, user, conversa);
      await this.garantirJanelaAberta(empresaId, conversa, tx);

      // Recurso que o WhatsApp só entrega vindo de conta comercial: barrado
      // aqui, em código — de conta comum o gateway aceita e a mensagem nunca
      // chega (visto no teste real com a lista). Sessão ainda não verificada
      // é verificada na hora.
      if (WHATSAPP_INTERATIVOS_SO_COMERCIAL.includes(input.mensagem.tipo)) {
        const sessao = await tx.whatsappSessao.findFirst({
          where: { id: conversa.sessaoId },
          select: { contaComercial: true, numero: true },
        });
        const comercial =
          sessao?.contaComercial ??
          (sessao?.numero
            ? (
                await this.sessoes.verificarContaComercial(
                  empresaId,
                  conversa.sessaoId,
                  sessao.numero,
                )
              )?.comercial
            : null);
        if (comercial !== true) {
          throw new BadRequestException(
            'A lista de opções só é entregue quando o número conectado é WhatsApp Business. ' +
              'Use botões de resposta (até 3 opções).',
          );
        }
      }

      const mensagemPronta = prepararInterativo(input.mensagem);
      const assinatura = await nomeDeAssinatura(tx, user);
      const enviada = await this.provedores.enviarInterativo(
        empresaId,
        conversa.sessaoId,
        {
          jid: conversa.contato.jid,
          mensagem: assinarInterativo(assinatura, mensagemPronta),
          respondeuA: input.respondeuA ?? null,
        },
        tx,
      );

      const mensagem = await tx.whatsappMensagem.create({
        data: {
          empresaId,
          conversaId,
          externoId: enviada.externoId,
          direcao: 'saida',
          tipo: tipoDoInterativo(mensagemPronta),
          conteudo: resumoInterativo(mensagemPronta),
          interativo: mensagemPronta as Prisma.InputJsonValue,
          respondeuA: input.respondeuA ?? null,
          enviadaPor: user.id,
          statusEntrega: 'enviada',
          numeroSessao: conversa.sessao.numero,
        },
      });

      await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { ultimaMensagemEm: mensagem.criadaEm },
      });

      await registrarAtendimentoWhatsapp(tx, {
        empresaId,
        autor: user.id,
        clienteId: conversa.clienteId,
        vendedorId: conversa.sessao.vendedorId,
        quando: mensagem.criadaEm,
      });

      return mensagem;
    });
  }

  /**
   * Envia um template pré-aprovado — o caminho que a Cloud API oferece
   * quando `enviar()` recusa por janela fechada. Não passa por
   * `garantirJanelaAberta`: a Meta aceita template a qualquer momento, é
   * exatamente para isso que ele existe.
   */
  async enviarTemplate(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    input: WhatsappEnviarTemplate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      await this.garantirDono(tx, empresaId, user, conversa);

      const template = await tx.whatsappTemplate.findFirst({
        where: { id: input.templateId, empresaId },
      });
      if (!template) {
        throw new NotFoundException('Template não encontrado');
      }
      if (template.status !== 'APPROVED') {
        throw new BadRequestException(
          'Só um template aprovado pela Meta pode ser enviado.',
        );
      }

      const enviada = await this.provedores.enviarTemplate(
        empresaId,
        conversa.sessaoId,
        {
          jid: conversa.contato.jid,
          nome: template.nome,
          idioma: template.idioma,
          parametros: input.parametros,
        },
        tx,
      );

      // Não há tipo "template" em `WhatsappTipoMensagem` — criar um só para
      // isso não mudaria o que a tela precisa mostrar. O marcador no
      // conteúdo é o que distingue esta linha de um texto livre no histórico.
      const conteudo =
        `[template: ${template.nome}]` +
        (input.parametros.length ? ` ${input.parametros.join(' · ')}` : '');

      const mensagem = await tx.whatsappMensagem.create({
        data: {
          empresaId,
          conversaId,
          externoId: enviada.externoId,
          direcao: 'saida',
          tipo: 'texto',
          conteudo,
          enviadaPor: user.id,
          statusEntrega: 'enviada',
          numeroSessao: conversa.sessao.numero,
        },
      });

      await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { ultimaMensagemEm: mensagem.criadaEm },
      });

      await registrarAtendimentoWhatsapp(tx, {
        empresaId,
        autor: user.id,
        clienteId: conversa.clienteId,
        vendedorId: conversa.sessao.vendedorId,
        quando: mensagem.criadaEm,
      });

      return mensagem;
    });
  }

  /**
   * Envia um arquivo já salvo em disco pelo upload.
   *
   * A gravação da mensagem acontece **depois** da confirmação do provedor,
   * como no texto: um anexo que o cliente nunca recebeu não pode aparecer no
   * histórico como enviado.
   */
  async enviarArquivo(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    arquivo: {
      caminhoDisco: string;
      nome: string;
      mime: string;
      tamanho: number;
    },
    input: { legenda?: string; ptt?: boolean },
  ) {
    const conteudo = await readFile(arquivo.caminhoDisco);
    return this.enviarConteudo(
      empresaId,
      user,
      conversaId,
      {
        conteudo,
        nome: arquivo.nome,
        mime: arquivo.mime,
        // O multer já gravou o arquivo em WHATSAPP_DIR; não há o que gravar
        // de novo, só apontar a mensagem para ele.
        arquivoEmDisco: basename(arquivo.caminhoDisco),
      },
      input,
    );
  }

  /**
   * Envia conteúdo que a própria plataforma produziu — hoje a proposta de
   * orçamento em PDF (ver `WhatsappAcoesService.enviarOrcamento`).
   *
   * Sem `arquivoEmDisco`, o arquivo é gravado no armazenamento (disco ou S3) **depois** da
   * confirmação do provedor, com nome opaco: se o envio falhar não fica lixo
   * no disco, e a conversa não exibe anexo que o cliente nunca recebeu.
   */
  async enviarConteudo(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    arquivo: {
      conteudo: Buffer;
      nome: string;
      mime: string;
      arquivoEmDisco?: string;
    },
    input: { legenda?: string; ptt?: boolean },
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      await this.garantirDono(tx, empresaId, user, conversa);
      await this.garantirJanelaAberta(empresaId, conversa, tx);

      const tipo = this.tipoPorMime(arquivo.mime);
      const assinatura = await nomeDeAssinatura(tx, user);
      const enviada = await this.provedores.enviarArquivo(
        empresaId,
        conversa.sessaoId,
        {
          jid: conversa.contato.jid,
          arquivo: {
            tipo,
            nome: arquivo.nome,
            mime: arquivo.mime,
            legenda: input.legenda
              ? mensagemComAutor(assinatura, input.legenda)
              : mensagemComAutor(assinatura, ''),
            ptt: input.ptt ?? false,
            conteudoBase64: arquivo.conteudo.toString('base64'),
          },
        },
        tx,
      );

      // Pasta da empresa (`whatsapp/<empresaId>/`): espaço, limite, exclusão e
      // exportação por empresa no armazenamento (decisão de 2026-10-13). O
      // anexo que o multer gravou solto em WHATSAPP_DIR é só o temporário:
      // vai para a pasta da empresa e sai de lá.
      const nome =
        arquivo.arquivoEmDisco ??
        `${randomUUID()}${extensaoPorMime(arquivo.mime)}`;
      const emDisco = `${empresaId}/${nome}`;
      await armazenamento().gravar(
        `whatsapp/${emDisco}`,
        arquivo.conteudo,
        arquivo.mime,
      );
      if (arquivo.arquivoEmDisco) {
        await unlink(join(WHATSAPP_DIR, arquivo.arquivoEmDisco)).catch(
          () => undefined,
        );
      }

      const mensagem = await tx.whatsappMensagem.create({
        data: {
          empresaId,
          conversaId,
          externoId: enviada.externoId,
          direcao: 'saida',
          tipo,
          conteudo: input.legenda ?? null,
          arquivoUrl: whatsappPublicPath(emDisco),
          arquivoNome: arquivo.nome,
          enviadaPor: user.id,
          statusEntrega: 'enviada',
          numeroSessao: conversa.sessao.numero,
        },
      });

      await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { ultimaMensagemEm: mensagem.criadaEm },
      });

      // O atendimento entra no histórico do cliente — um registro por dia,
      // atualizado a cada mensagem (ver `registrarAtendimentoWhatsapp`).
      await registrarAtendimentoWhatsapp(tx, {
        empresaId,
        autor: user.id,
        clienteId: conversa.clienteId,
        vendedorId: conversa.sessao.vendedorId,
        quando: mensagem.criadaEm,
      });

      return mensagem;
    });
  }

  /**
   * Reage a uma mensagem da conversa (emoji vazio remove).
   *
   * A reação vai ao provedor **antes** de ser gravada, como o envio de
   * mensagem: emoji que o cliente não viu não pode aparecer na tela do
   * vendedor como se tivesse ido.
   *
   * Só o dono da sessão reage — supervisor lê a conversa, mas não fala pelo
   * aparelho de quem ele supervisiona, nem com emoji.
   */
  /**
   * Edita texto enviado daqui. Regras do WhatsApp aplicadas antes do gateway,
   * porque fora delas a edição é ignorada **sem erro** no aparelho do
   * cliente: só texto, só de saída e até 15 minutos.
   *
   * Histórico permanente: o texto de antes fica em `conteudoOriginal`.
   */
  async editarMensagem(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    mensagemId: string,
    input: WhatsappEditarMensagem,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaParaEnvio(
        tx,
        empresaId,
        user,
        conversaId,
      );
      const mensagem = await tx.whatsappMensagem.findFirst({
        where: { id: mensagemId, conversaId },
        select: {
          id: true,
          externoId: true,
          direcao: true,
          tipo: true,
          conteudo: true,
          conteudoOriginal: true,
          apagadaEm: true,
          criadaEm: true,
        },
      });
      if (!mensagem) throw new NotFoundException('Mensagem não encontrada');
      if (mensagem.direcao !== 'saida' || mensagem.tipo !== 'texto') {
        throw new BadRequestException(
          'Só dá para editar mensagem de texto enviada por aqui.',
        );
      }
      if (mensagem.apagadaEm) {
        throw new BadRequestException('A mensagem foi apagada.');
      }
      if (Date.now() - mensagem.criadaEm.getTime() > WHATSAPP_EDICAO_LIMITE_MS) {
        throw new BadRequestException(
          'O WhatsApp só permite editar até 15 minutos depois do envio.',
        );
      }

      const assinatura = await nomeDeAssinatura(tx, user);
      await this.provedores.editarMensagem(
        empresaId,
        conversa.sessaoId,
        {
          jid: conversa.contato.jid,
          externoId: mensagem.externoId,
          // Mesma assinatura do envio: o cliente vê quem escreveu.
          texto: mensagemComAutor(assinatura, input.texto),
        },
        tx,
      );

      return tx.whatsappMensagem.update({
        where: { id: mensagem.id },
        data: {
          conteudo: input.texto,
          conteudoOriginal: mensagem.conteudoOriginal ?? mensagem.conteudo,
          editadaEm: new Date(),
        },
      });
    });
  }

  /**
   * Apaga para todos uma mensagem enviada daqui. O prazo é do WhatsApp — se
   * passou, o gateway recusa e o erro chega à tela.
   *
   * Na plataforma só marca `apagadaEm`: o conteúdo continua gravado para a
   * auditoria (histórico permanente, 02/10/2026).
   */
  async apagarMensagem(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    mensagemId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaParaEnvio(
        tx,
        empresaId,
        user,
        conversaId,
      );
      const mensagem = await tx.whatsappMensagem.findFirst({
        where: { id: mensagemId, conversaId },
        select: { id: true, externoId: true, direcao: true, apagadaEm: true },
      });
      if (!mensagem) throw new NotFoundException('Mensagem não encontrada');
      if (mensagem.direcao !== 'saida') {
        throw new BadRequestException(
          'Só dá para apagar para todos mensagem enviada por aqui.',
        );
      }
      if (mensagem.apagadaEm) return mensagem;

      await this.provedores.apagarMensagem(
        empresaId,
        conversa.sessaoId,
        { jid: conversa.contato.jid, externoId: mensagem.externoId },
        tx,
      );

      return tx.whatsappMensagem.update({
        where: { id: mensagem.id },
        data: { apagadaEm: new Date() },
      });
    });
  }

  /**
   * "Digitando…" no aparelho do cliente. Melhor-esforço: é sinal visual, e
   * falhar aqui não pode virar erro na tela de quem só está digitando.
   */
  async presenca(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    input: WhatsappPresenca,
  ) {
    const alvo = await this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaParaEnvio(
        tx,
        empresaId,
        user,
        conversaId,
      );
      return { sessaoId: conversa.sessaoId, jid: conversa.contato.jid };
    });
    await this.provedores
      .presenca(empresaId, alvo.sessaoId, { jid: alvo.jid, estado: input.estado })
      .catch(() => undefined);
    return { ok: true };
  }

  async reagir(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    mensagemId: string,
    emoji: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      await this.garantirDono(tx, empresaId, user, conversa);

      const mensagem = await tx.whatsappMensagem.findFirst({
        where: { id: mensagemId, conversaId },
        select: { id: true, externoId: true, direcao: true },
      });
      if (!mensagem) throw new NotFoundException('Mensagem não encontrada');

      await this.provedores.reagir(
        empresaId,
        conversa.sessaoId,
        {
          jid: conversa.contato.jid,
          alvoExternoId: mensagem.externoId,
          // O provedor precisa saber se a mensagem reagida saiu daqui para
          // localizá-la — é o `fromMe` da chave dela.
          alvoNosso: mensagem.direcao === 'saida',
          emoji,
        },
        tx,
      );

      if (!emoji) {
        await tx.whatsappReacao.deleteMany({
          where: { mensagemId: mensagem.id, deQuem: 'nos' },
        });
        return { emoji: null };
      }

      await tx.whatsappReacao.upsert({
        where: {
          empresaId_mensagemId_deQuem: {
            empresaId,
            mensagemId: mensagem.id,
            deQuem: 'nos',
          },
        },
        create: {
          empresaId,
          mensagemId: mensagem.id,
          emoji,
          deQuem: 'nos',
          reagiuPor: user.id,
        },
        // Reagir de novo troca o emoji: o WhatsApp não acumula reações do
        // mesmo autor na mesma mensagem.
        update: { emoji, reagiuPor: user.id },
      });
      return { emoji };
    });
  }

  /**
   * Reação que chegou do celular.
   *
   * Encontrada pelo `externoId` da mensagem alvo. Reação a mensagem que a
   * plataforma **não gravou** (conversa sem cliente vinculado à época) é
   * silenciosamente ignorada: não há em que pendurar o emoji, e criar a
   * mensagem agora seria gravação retroativa — justamente o que a regra de
   * privacidade proíbe.
   */
  async receberReacao(entrada: {
    sessaoId: string;
    empresaId: string;
    jid: string;
    alvoExternoId: string;
    emoji: string;
  }) {
    const { empresaId } = entrada;

    return this.prisma.withTenant(empresaId, async (tx) => {
      const mensagem = await tx.whatsappMensagem.findFirst({
        where: {
          externoId: entrada.alvoExternoId,
          conversa: { sessaoId: entrada.sessaoId },
        },
        select: { id: true },
      });
      if (!mensagem) return { gravada: false, motivo: 'mensagem-desconhecida' };

      if (!entrada.emoji) {
        await tx.whatsappReacao.deleteMany({
          where: { mensagemId: mensagem.id, deQuem: 'contato' },
        });
        return { gravada: true, removida: true };
      }

      await tx.whatsappReacao.upsert({
        where: {
          empresaId_mensagemId_deQuem: {
            empresaId,
            mensagemId: mensagem.id,
            deQuem: 'contato',
          },
        },
        create: {
          empresaId,
          mensagemId: mensagem.id,
          emoji: entrada.emoji,
          deQuem: 'contato',
        },
        update: { emoji: entrada.emoji },
      });
      return { gravada: true, removida: false };
    });
  }

  /**
   * Recibo de entrega/leitura vindo do celular do cliente.
   *
   * `updateMany` por `externoId`, e não um por id: o WhatsApp confirma em
   * lote — abrir a conversa gera **um** recibo para tudo que estava por ler.
   *
   * O filtro `direcao: 'saida'` é a trava: recibo só fala de mensagem que
   * saiu daqui. E o `in` de status impede o retrocesso — uma mensagem já
   * `lida` não volta para `entregue` quando um recibo atrasado chega fora de
   * ordem, o que faria o visto azul piscar de volta para cinza.
   */
  async receberRecibo(entrada: {
    sessaoId: string;
    empresaId: string;
    externoIds: string[];
    status: 'entregue' | 'lida';
  }) {
    const { empresaId, status } = entrada;
    const ids = [...new Set(entrada.externoIds)].filter(Boolean);
    if (ids.length === 0) return { atualizadas: 0 };

    const anteriores: WhatsappStatusEntrega[] =
      status === 'lida' ? ['enviada', 'entregue'] : ['enviada'];

    return this.prisma.withTenant(empresaId, async (tx) => {
      const { count } = await tx.whatsappMensagem.updateMany({
        where: {
          externoId: { in: ids },
          direcao: 'saida',
          statusEntrega: { in: anteriores },
          conversa: { sessaoId: entrada.sessaoId },
        },
        data: { statusEntrega: status },
      });
      return { atualizadas: count };
    });
  }

  /**
   * Dá nome aos contatos das conversas desta instância que ainda não têm,
   * a partir da agenda do aparelho (`/user/contacts`).
   *
   * Duas chaves, nesta ordem: o **telefone** — a agenda guarda o nome salvo
   * pelo vendedor no contato telefônico ("Beatriz ❤️") — e o **`@lid`**, que
   * só tem o apelido do WhatsApp ("Maria da Panan"). Contato vindo do
   * histórico costuma ser `@lid`; o telefone dele vem do mapeamento do pacote.
   *
   * Só completa: nome já preenchido não é trocado. Melhor-esforço — falha na
   * agenda não pode atrapalhar quem chamou.
   */
  async completarNomesPelaAgenda(empresaId: string, sessaoId: string) {
    const semNome = await this.prisma.withTenant(empresaId, (tx) =>
      tx.whatsappContato.findMany({
        where: {
          empresaId,
          nomeExibicao: null,
          conversas: { some: { sessaoId } },
        },
        select: { id: true, jid: true, telefoneNormalizado: true },
      }),
    );
    if (semNome.length === 0) return { atualizados: 0 };

    const agenda = await this.provedores
      .listarContatos(empresaId, sessaoId)
      .catch(
        (): { jid: string; nome: string | null; telefone: string | null }[] => [],
      );
    const porJid = new Map(
      agenda.filter((c) => c.nome).map((c) => [c.jid, c.nome as string]),
    );
    const porTelefone = new Map(
      agenda
        .filter((c) => c.nome && c.telefone)
        .map((c) => [c.telefone as string, c.nome as string]),
    );

    return this.prisma.withTenant(empresaId, async (tx) => {
      let atualizados = 0;
      for (const c of semNome) {
        const nome =
          (c.telefoneNormalizado ? porTelefone.get(c.telefoneNormalizado) : null) ??
          porJid.get(c.jid) ??
          null;
        if (!nome) continue;
        await tx.whatsappContato.update({
          where: { id: c.id },
          data: { nomeExibicao: nome },
        });
        atualizados += 1;
      }
      return { atualizados };
    });
  }

  /**
   * Apelidos do WhatsApp que chegam num pacote próprio do histórico
   * (`pushnames`, milhares de uma vez, separado das conversas). Dá nome a
   * contato que ainda não tem — caso de conta comercial que não está na
   * agenda, como a "Panan Refrigeração" do teste real. Casa pelo jid e, para
   * o jid telefônico, pelo telefone (o contato pode existir como `@lid`).
   */
  async aplicarApelidos(empresaId: string, apelidos: [string, string][]) {
    const porJid = new Map(apelidos);
    const porTelefone = new Map(
      apelidos
        .filter(([jid]) => jid.endsWith('@s.whatsapp.net'))
        .map(([jid, nome]) => [jid.split('@')[0], nome]),
    );
    return this.prisma.withTenant(empresaId, async (tx) => {
      const semNome = await tx.whatsappContato.findMany({
        where: {
          empresaId,
          nomeExibicao: null,
          OR: [
            { jid: { in: [...porJid.keys()] } },
            { telefoneNormalizado: { in: [...porTelefone.keys()] } },
          ],
        },
        select: { id: true, jid: true, telefoneNormalizado: true },
      });
      for (const c of semNome) {
        const nome =
          porJid.get(c.jid) ??
          (c.telefoneNormalizado ? porTelefone.get(c.telefoneNormalizado) : null);
        if (nome) {
          await tx.whatsappContato.update({
            where: { id: c.id },
            data: { nomeExibicao: nome },
          });
        }
      }
      return { atualizados: semNome.length };
    });
  }

  /**
   * Completa o contato a partir do que o WhatsApp informa fora das mensagens
   * (`PushName`): telefone de quem só existia como `@lid` e o apelido.
   *
   * Só **completa**: nome já preenchido (agenda, cadastro, digitado) não é
   * trocado pelo apelido, e telefone existente não é sobrescrito. Contato é
   * da empresa, não da sessão — por isso o recorte é só `empresaId`.
   */
  async atualizarContatoPorJid(entrada: {
    empresaId: string;
    jids: string[];
    apelido: string | null;
    telefone: string | null;
  }) {
    return this.prisma.withTenant(entrada.empresaId, async (tx) => {
      const contatos = await tx.whatsappContato.findMany({
        where: { empresaId: entrada.empresaId, jid: { in: entrada.jids } },
        select: { id: true, nomeExibicao: true, telefoneNormalizado: true },
      });
      let atualizados = 0;
      for (const c of contatos) {
        const dados = {
          ...(!c.nomeExibicao && entrada.apelido
            ? { nomeExibicao: entrada.apelido }
            : {}),
          ...(!c.telefoneNormalizado && entrada.telefone
            ? { telefoneNormalizado: entrada.telefone }
            : {}),
        };
        if (Object.keys(dados).length === 0) continue;
        await tx.whatsappContato.update({ where: { id: c.id }, data: dados });
        atualizados += 1;
      }
      return { atualizados };
    });
  }

  /**
   * Mensagem editada no celular (de qualquer lado da conversa).
   *
   * O histórico é permanente: o texto novo vai para `conteudo` e o de antes
   * fica em `conteudoOriginal` — só a **primeira** versão, que é a que a
   * auditoria precisa; reedições não a sobrescrevem. Presa à sessão que
   * recebeu, como recibo e reação: o mesmo `externoId` pode existir em outra.
   */
  async receberEdicao(entrada: {
    sessaoId: string;
    empresaId: string;
    alvoExternoId: string;
    novoTexto: string;
  }) {
    return this.prisma.withTenant(entrada.empresaId, async (tx) => {
      const mensagem = await tx.whatsappMensagem.findFirst({
        where: {
          externoId: entrada.alvoExternoId,
          conversa: { sessaoId: entrada.sessaoId },
        },
        select: { id: true, conteudo: true, conteudoOriginal: true },
      });
      if (!mensagem) return { gravada: false, motivo: 'mensagem-desconhecida' };

      await tx.whatsappMensagem.update({
        where: { id: mensagem.id },
        data: {
          conteudo: entrada.novoTexto,
          conteudoOriginal: mensagem.conteudoOriginal ?? mensagem.conteudo,
          editadaEm: new Date(),
        },
      });
      return { gravada: true };
    });
  }

  /**
   * Mensagem apagada para todos no celular. Só marca: o texto continua
   * gravado, e o Gerencial o mostra — histórico permanente (02/10/2026).
   */
  async receberExclusao(entrada: {
    sessaoId: string;
    empresaId: string;
    alvoExternoId: string;
  }) {
    return this.prisma.withTenant(entrada.empresaId, async (tx) => {
      const { count } = await tx.whatsappMensagem.updateMany({
        where: {
          externoId: entrada.alvoExternoId,
          conversa: { sessaoId: entrada.sessaoId },
          apagadaEm: null,
        },
        data: { apagadaEm: new Date() },
      });
      return { gravada: count > 0 };
    });
  }

  /**
   * Votos de uma enquete, já lidos do gateway (`GET /polls/{id}/results`).
   *
   * A 0.7.2 devolve a opção votada como SHA-256 do texto da opção, em hex —
   * é o hash do próprio protocolo do WhatsApp. A tradução de volta usa as
   * opções gravadas em `interativo` (enquete enviada daqui ou criada no
   * celular). Opção que não casa fica com o hash, para não sumir com o voto.
   */
  async registrarVotosEnquete(entrada: {
    sessaoId: string;
    empresaId: string;
    enqueteExternoId: string;
    votantes: {
      nome: string | null;
      telefone: string | null;
      opcoesHash: string[];
      votadoEm: string | null;
    }[];
  }) {
    return this.prisma.withTenant(entrada.empresaId, async (tx) => {
      const mensagem = await tx.whatsappMensagem.findFirst({
        where: {
          externoId: entrada.enqueteExternoId,
          tipo: 'enquete',
          conversa: { sessaoId: entrada.sessaoId },
        },
        select: { id: true, interativo: true },
      });
      if (!mensagem) return { gravada: false, motivo: 'enquete-desconhecida' };

      const opcoes = Array.isArray(
        (mensagem.interativo as { opcoes?: unknown } | null)?.opcoes,
      )
        ? ((mensagem.interativo as { opcoes: unknown[] }).opcoes.filter(
            (o): o is string => typeof o === 'string',
          ))
        : [];
      const porHash = new Map(
        opcoes.map((o) => [createHash('sha256').update(o).digest('hex'), o]),
      );

      const votos = entrada.votantes.map((v) => ({
        nome: v.nome,
        telefone: v.telefone,
        opcoes: v.opcoesHash.map((h) => porHash.get(h.toLowerCase()) ?? h),
        votadoEm: v.votadoEm,
      }));

      await tx.whatsappMensagem.update({
        where: { id: mensagem.id },
        data: { enqueteVotos: votos as Prisma.InputJsonValue },
      });
      return { gravada: true, votos: votos.length };
    });
  }

  /**
   * Grava o arquivo de uma mensagem recebida — segundo passo do recebimento.
   *
   * O worker só chega aqui quando a API confirmou que a mensagem foi gravada;
   * mídia de conversa não vinculada a cliente nunca é baixada.
   */
  async gravarArquivoRecebido(entrada: {
    empresaId: string;
    sessaoId: string;
    externoId: string;
    nome: string | null;
    mime: string | null;
    conteudoBase64: string;
  }) {
    const conteudo = Buffer.from(entrada.conteudoBase64, 'base64');
    const mime = entrada.mime ?? 'application/octet-stream';
    // Nome opaco em disco; o nome que o cliente deu fica só na coluna.
    const arquivo = `${entrada.empresaId}/${randomUUID()}${extensaoPorMime(mime)}`;

    await armazenamento().gravar(`whatsapp/${arquivo}`, conteudo, mime);

    return this.prisma.withTenant(entrada.empresaId, async (tx) => {
      // A sessão entra no filtro porque o `externoId` não é único na empresa:
      // quando dois números da plataforma conversam entre si, a mesma
      // mensagem existe nas duas sessões — sem isto o arquivo ia para a outra.
      const mensagem = await tx.whatsappMensagem.findFirst({
        where: {
          externoId: entrada.externoId,
          conversa: { sessaoId: entrada.sessaoId },
        },
        select: { id: true },
      });
      if (!mensagem) return { gravado: false };

      await tx.whatsappMensagem.update({
        where: { id: mensagem.id },
        data: {
          arquivoUrl: whatsappPublicPath(arquivo),
          arquivoNome: entrada.nome,
        },
      });
      return { gravado: true };
    });
  }

  /**
   * Este usuário é o vendedor dono da sessão?
   *
   * Existe separado de `garantirDono` porque nem todo caminho quer o 403: a
   * tela chama `marcarLida` sozinha ao abrir a conversa, e o supervisor que
   * está apenas lendo não pode receber erro — nem disparar os efeitos.
   */
  private async ehDono(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversa: {
      sessao: { vendedorId: string | null; usuarioId: string | null };
      atendenteVendedorId?: string | null;
    },
  ) {
    const vendedor = await tx.vendedor.findFirst({
      where: { usuarioId: user.id, empresaId, deletedAt: null },
      select: { id: true },
    });
    if (!vendedor) return false;

    // No aparelho do vendedor, dono é quem conectou a instância **e** é o
    // vendedor dela — o par todo (ver `sessaoDoUsuarioWhere`).
    if (conversa.sessao.vendedorId) {
      return (
        vendedor.id === conversa.sessao.vendedorId &&
        conversa.sessao.usuarioId === user.id
      );
    }

    // No número institucional não há dono de aparelho: quem fala é quem
    // assumiu a conversa. Enquanto ninguém assumiu (`atendenteVendedorId`
    // nulo), ninguém responde por ela — a triagem é da IA, e deixar qualquer
    // vendedor escrever ali faria dois atendentes falarem por cima um do outro.
    return (
      !!conversa.atendenteVendedorId &&
      vendedor.id === conversa.atendenteVendedorId
    );
  }

  /** Só o dono da sessão fala pelo aparelho — o supervisor lê, não responde. */
  private async garantirDono(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    conversa: {
      sessao: { vendedorId: string | null; usuarioId: string | null; status: string };
      atendenteVendedorId?: string | null;
    },
  ) {
    if (!(await this.ehDono(tx, empresaId, user, conversa))) {
      throw new ForbiddenException(
        conversa.sessao.vendedorId
          ? 'Só o vendedor dono da sessão pode responder por ela.'
          : 'Assuma o atendimento antes de responder por esta conversa.',
      );
    }
    if (conversa.sessao.status !== 'conectada') {
      throw new BadRequestException(
        'O WhatsApp não está conectado. Conecte o aparelho pelo botão da tela de Conversas.',
      );
    }
  }

  /**
   * Só a Cloud API tem janela de 24h — fora dela, a própria Meta recusa
   * texto livre, só aceitando `type: "template"`. zapo e Evolution GO não
   * têm essa regra (não é a API oficial), então a checagem não vale para eles.
   *
   * Fica aqui, e não dentro do provider: o provider transporta, não decide
   * regra de negócio, e não tem acesso ao Prisma para saber quando foi a
   * última mensagem do cliente — só quem monta a conversa (esta camada) sabe.
   */
  private async garantirJanelaAberta(
    empresaId: string,
    conversa: {
      sessaoId: string;
      ultimaMensagemClienteEm: Date | null;
    },
    tx: TenantTx,
  ) {
    const ctx = await this.provedores.contexto(
      empresaId,
      conversa.sessaoId,
      tx,
    );
    if (ctx.transporte !== 'cloud_api') return;

    const JANELA_MS = 24 * 60 * 60 * 1000;
    const aberta =
      conversa.ultimaMensagemClienteEm &&
      Date.now() - conversa.ultimaMensagemClienteEm.getTime() < JANELA_MS;

    if (!aberta) {
      throw new ConflictException({
        message:
          'A janela de 24h desta conversa expirou. Envie um template aprovado.',
        codigo: 'WHATSAPP_JANELA_FECHADA',
      });
    }
  }

  /** O WhatsApp mostra a mídia conforme o tipo, não conforme a extensão. */
  /**
   * Tipo com que o arquivo sai, limitado ao que a Evolution GO 0.7.2 aceita
   * (`send_service.go`, que detecta o MIME pelos bytes): imagem só
   * jpg/png/webp e vídeo só mp4 — o resto o gateway recusa com 500. Esses vão
   * como **documento**, que ele aceita de qualquer formato: o cliente recebe o
   * arquivo em vez de a tela mostrar erro. Áudio de qualquer formato é
   * convertido pelo gateway em mensagem de voz (Opus).
   */
  private tipoPorMime(
    mime: string,
  ): 'imagem' | 'video' | 'audio' | 'documento' {
    const base = mime.split(';')[0].trim().toLowerCase();
    if (['image/jpeg', 'image/png', 'image/webp'].includes(base)) return 'imagem';
    if (base === 'video/mp4') return 'video';
    if (base.startsWith('audio/')) return 'audio';
    return 'documento';
  }

  /**
   * Vincula (ou desvincula) o contato a um cliente.
   *
   * É o vínculo que **autoriza a gravação** da conversa — por isso o cliente
   * precisa estar na carteira de quem vincula, senão bastaria apontar para
   * qualquer cliente para começar a gravar.
   *
   * Gravação retroativa não acontece: o que passou antes do vínculo não existe
   * e não é recuperado.
   */
  async vincular(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    input: WhatsappVincular,
  ) {
    const resultado = await this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );

      // Supervisor e gerente acompanham o atendimento alheio para monitorar, e
      // só isso. Vincular não é detalhe de cadastro: é o vínculo que autoriza a
      // **gravação** da conversa, então deixá-lo aberto ao supervisor seria
      // ligar a gravação do atendimento de outra pessoa.
      if (!(await this.ehDono(tx, empresaId, user, conversa))) {
        throw new ForbiddenException(
          'Só o vendedor dono da conversa pode vincular o contato a um cliente.',
        );
      }

      if (input.clienteId) {
        // A carteira que vale é a do **vendedor dono da conversa**, não a do
        // escopo de quem está mexendo: um supervisor enxerga a equipe inteira,
        // e vincular ali um cliente de outro vendedor criaria atendimento
        // cruzado — o dono da conversa passaria a ver posição, títulos e
        // orçamentos de um cliente que não é dele. Exceção: o próprio dono da
        // conversa com `atendeOutrasCarteiras` pode vincular a qualquer
        // cliente da empresa — é a mesma permissão que libera as ferramentas
        // de carteira alheia no atendimento (decisão de 2026-10-14).
        const podeOutraCarteira = await podeAtenderOutraCarteira(
          tx,
          empresaId,
          conversa.sessao.vendedorId,
        );
        const cliente = await tx.cliente.findFirst({
          where: {
            id: input.clienteId,
            deletedAt: null,
            ...(podeOutraCarteira
              ? {}
              : { vendedorId: conversa.sessao.vendedorId }),
          },
          select: { id: true },
        });
        if (!cliente) {
          throw new NotFoundException(
            'Só é possível vincular um cliente da carteira do vendedor desta conversa.',
          );
        }
      }

      // A pessoa. `cliente_contatos` é o cadastro único: é dele que saem nome e
      // e-mail daqui em diante, e é ele que o Portal do Cliente autentica — por
      // isso o contato precisa ser do mesmo cliente que autoriza a gravação.
      // O vínculo é com um dos quatro contatos do cadastro do ERP; com os quatro
      // vazios, o vínculo preenche o primeiro (ClientesService.contatoErpDoVinculo).
      let contatoCadastro: {
        id: string;
        nome: string;
        email: string | null;
        celular: string | null;
      } | null = null;
      if (input.clienteContatoId && !input.clienteId) {
        throw new BadRequestException(
          'Escolha o cliente antes de indicar qual contato dele atende neste número.',
        );
      }
      if (input.clienteId) {
        contatoCadastro = await this.clientes.contatoErpDoVinculo(
          tx,
          empresaId,
          user,
          input.clienteId,
          input.clienteContatoId ?? null,
          conversa.contato.telefoneNormalizado,
          input.nome ?? conversa.contato.nomeExibicao ?? null,
        );
      }

      await tx.whatsappContato.update({
        where: { id: conversa.contatoId },
        data: {
          clienteId: input.clienteId,
          // Sem cliente não há pessoa do cadastro: desvincular limpa os dois.
          clienteContatoId: input.clienteId
            ? (contatoCadastro?.id ?? null)
            : null,
          ignorado: input.ignorar,
          tipo: input.tipo,
          nomeExibicao: contatoCadastro?.nome ?? input.nome ?? undefined,
          email: contatoCadastro?.email ?? input.email ?? undefined,
          vinculadoPor: user.id,
          vinculadoEm: input.clienteId ? new Date() : null,
        },
      });

      const conversaAtualizada = await tx.whatsappConversa.update({
        where: { id: conversaId },
        data: {
          clienteId: input.clienteId,
          // Marco do "quanto tempo até o número virar um cliente identificado".
          // Só na primeira associação: trocar o cliente vinculado depois não
          // reabre a contagem, senão o indicador mediria a correção, e não a
          // espera que houve.
          ...(input.clienteId && !conversa.clienteVinculadoEm
            ? { clienteVinculadoEm: new Date() }
            : {}),
        },
      });

      return {
        conversa: conversaAtualizada,
        sessaoId: conversa.sessaoId,
        contatoId: conversa.contatoId,
        jid: conversa.contato.jid,
        telefone: conversa.contato.telefoneNormalizado,
        temFoto: Boolean(conversa.contato.fotoUrl),
      };
    });

    if (input.clienteId && !resultado.temFoto) {
      this.buscarFotoContatoAssincrona(
        empresaId,
        resultado.sessaoId,
        resultado.contatoId,
        resultado.jid,
        resultado.telefone,
      );
    }

    return resultado.conversa;
  }

  /**
   * Força a busca da foto de perfil do contato da conversa no WhatsApp e atualiza no banco.
   */
  async atualizarFotoContato(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    const conversa = await this.prisma.withTenant(empresaId, (tx) =>
      this.conversaNoEscopo(tx, empresaId, user, conversaId),
    );

    const foto = await this.provedores
      .obterFotoContato(
        empresaId,
        conversa.sessaoId,
        conversa.contato.jid,
        conversa.contato.telefoneNormalizado,
      )
      .catch(() => null);

    if (foto?.conteudoBase64 && foto.mime.startsWith('image/')) {
      const arquivo = `${empresaId}/${randomUUID()}${extensaoPorMime(foto.mime)}`;
      await armazenamento().gravar(
        `whatsapp/${arquivo}`,
        Buffer.from(foto.conteudoBase64, 'base64'),
        foto.mime,
      );
      const fotoUrl = whatsappPublicPath(arquivo);
      await this.prisma.withTenant(empresaId, (tx) =>
        tx.whatsappContato.update({
          where: { id: conversa.contatoId },
          data: { fotoUrl },
        }),
      );
      return { ok: true, fotoUrl };
    }

    return {
      ok: false,
      fotoUrl: conversa.contato.fotoUrl,
      mensagem:
        'Foto não encontrada ou o contato possui privacidade restrita no WhatsApp.',
    };
  }

  /**
   * Busca e salva a foto de perfil do contato em segundo plano quando disponível,
   * sem bloquear o recebimento de mensagens nem transações ativas.
   */
  buscarFotoContatoAssincrona(
    empresaId: string,
    sessaoId: string,
    contatoId: string,
    jid: string,
    telefone?: string | null,
  ) {
    setImmediate(async () => {
      try {
        const foto = await this.provedores.obterFotoContato(
          empresaId,
          sessaoId,
          jid,
          telefone,
        );
        if (!foto?.conteudoBase64 || !foto.mime.startsWith('image/')) return;
        const arquivo = `${empresaId}/${randomUUID()}${extensaoPorMime(foto.mime)}`;
        await armazenamento().gravar(
          `whatsapp/${arquivo}`,
          Buffer.from(foto.conteudoBase64, 'base64'),
          foto.mime,
        );
        const fotoUrl = whatsappPublicPath(arquivo);
        await this.prisma.withTenant(empresaId, (tx) =>
          tx.whatsappContato.update({
            where: { id: contatoId },
            data: { fotoUrl },
          }),
        );
      } catch {
        // Falha tolerada para contatos sem foto ou gateway indisponível
      }
    });
  }

  /**
   * Abre (ou reabre) a conversa com um contato — o "começar conversa" da tela.
   *
   * Sem isto o vendedor só conseguia responder quem escrevesse primeiro, que
   * é o oposto de como ele trabalha: o cliente está na agenda dele há anos.
   *
   * Aceita dois caminhos, e nenhum dos dois cria conversa às cegas:
   * - **por cliente da carteira**, usando o telefone do cadastro;
   * - **por jid da agenda**, para contato que ainda não é cliente.
   *
   * Note que abrir conversa **não** grava mensagem nenhuma: continua valendo
   * que só conversa de contato vinculado a cliente é registrada.
   */
  async iniciarConversa(
    empresaId: string,
    user: AuthenticatedUser,
    input: WhatsappIniciarConversa,
  ) {
    // Três tempos: validar e montar o número (banco), conferir o número no
    // WhatsApp (rede, fora da transação — o gateway remoto pode levar
    // segundos, e a transação tem 5 s) e gravar (banco).
    const preparo = await this.prisma.withTenant(empresaId, async (tx) => {
      const vendedor = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true },
      });
      if (!vendedor) {
        throw new BadRequestException(
          'Seu usuário não está vinculado a um cadastro de vendedor.',
        );
      }

      const sessao = await tx.whatsappSessao.findUnique({
        where: { empresaId_vendedorId: { empresaId, vendedorId: vendedor.id } },
        select: { id: true, status: true, usuarioId: true },
      });
      // Instância conectada por outro usuário não é por onde este fala.
      if (
        !sessao ||
        sessao.status !== 'conectada' ||
        sessao.usuarioId !== user.id
      ) {
        throw new BadRequestException(
          'Seu WhatsApp não está conectado. Conecte o aparelho para iniciar uma conversa.',
        );
      }

      let jid = input.jid ?? null;
      let telefone = input.telefone ? input.telefone.replace(/\D/g, '') : null;
      const clienteId = input.clienteId ?? null;
      let nome = input.nome ?? null;
      // DDD de outro telefone do mesmo cliente, para o número gravado sem DDD.
      let dddDoCadastro: string | null = null;
      // A pessoa do cadastro que atende neste número, quando o vendedor indicou.
      let pessoa: {
        id: string;
        celular: string | null;
        origem: string;
      } | null = null;

      if (clienteId) {
        // Com "atende clientes de outras carteiras", qualquer cliente da empresa.
        const todaEmpresa = await podeAtenderOutraCarteira(
          tx,
          empresaId,
          vendedor.id,
        );
        const escopo = todaEmpresa
          ? null
          : await resolverEscopoVendedores(tx, empresaId, user);
        const cliente = await tx.cliente.findFirst({
          where: {
            id: clienteId,
            empresaId,
            deletedAt: null,
            ...combinarFiltroVendedor(escopo),
          },
          select: {
            razaoSocial: true,
            celular: true,
            telefone: true,
          },
        });
        if (!cliente) {
          throw new NotFoundException(
            'Cliente não encontrado na sua carteira.',
          );
        }
        nome = nome ?? cliente.razaoSocial;
        dddDoCadastro = this.dddDoCadastro([
          cliente.celular,
          cliente.telefone,
        ]);
        if (input.clienteContatoId) {
          pessoa = await tx.clienteContato.findFirst({
            where: {
              id: input.clienteContatoId,
              empresaId,
              clienteId,
              ativo: true,
            },
            select: { id: true, celular: true, origem: true },
          });
          if (!pessoa) {
            throw new NotFoundException(
              'Contato não encontrado no cadastro deste cliente.',
            );
          }
        }
        // Com contato escolhido (jid), o número é o dele: o do cadastro
        // sobrescreveria o telefone do contato e recusaria o vínculo de
        // cliente sem telefone cadastrado. Celular primeiro: é o que costuma
        // ter WhatsApp.
        if (!jid) {
          telefone =
            telefone ??
            this.primeiroTelefoneValido([
              cliente.celular,
              cliente.telefone,
            ]);
        }
        if (!jid && !telefone) {
          throw new BadRequestException(
            `${cliente.razaoSocial} não tem telefone no cadastro. Informe o número para iniciar a conversa.`,
          );
        }
      }

      if (!jid) {
        if (!telefone) {
          throw new BadRequestException('Informe o cliente ou o número.');
        }
        jid = `${await this.numeroCompleto(empresaId, telefone, dddDoCadastro)}@s.whatsapp.net`;
      }

      // Feed de status, lista de transmissão, canal e grupo não são
      // atendimento — e o envio para eles falha lá no provedor, sem sessão
      // Signal, depois da conversa já existir na tela. A lista da agenda já
      // os esconde; esconder não é recusar, e foi por aqui que um
      // `status@broadcast` virou conversa.
      if (!this.jidDePessoa(jid)) {
        throw new BadRequestException(
          'Só é possível conversar com um contato — status, canais, listas de transmissão e grupos não são atendimento.',
        );
      }

      return {
        sessaoId: sessao.id,
        jid,
        telefone,
        nome,
        clienteId,
        pessoa,
        // Contato escolhido da agenda já vem com o jid real; número digitado
        // ou do cadastro foi montado aqui e precisa ser conferido.
        montado: !input.jid,
      };
    });

    // Número antigo pode existir no WhatsApp sem o nono dígito. Mandar para a
    // forma montada funciona, mas o eco da própria mensagem volta pelo jid
    // real e criava um segundo contato — e uma segunda conversa — para a
    // mesma pessoa (dev, 2026-10-08). Sem resposta do gateway, segue como
    // antes; número que não está no WhatsApp é recusado aqui, e não depois
    // de a conversa existir na tela.
    let { jid, telefone } = preparo;
    if (preparo.montado) {
      const real = await this.provedores.verificarNumero(
        empresaId,
        preparo.sessaoId,
        jid,
      );
      if (real && !real.existe) {
        throw new BadRequestException(
          `O número ${telefone ?? jid.split('@')[0]} não tem WhatsApp.`,
        );
      }
      if (real?.jid && this.jidDePessoa(real.jid)) {
        jid = real.jid;
        telefone = real.jid.split('@')[0];
      }
    }

    return this.prisma.withTenant(empresaId, async (tx) => {
      const { sessaoId, nome, clienteId, pessoa } = preparo;
      const contato = await tx.whatsappContato.upsert({
        where: { empresaId_jid: { empresaId, jid } },
        create: {
          empresaId,
          jid,
          nomeExibicao: nome,
          telefoneNormalizado: telefone,
          clienteId,
          ...(clienteId
            ? { vinculadoPor: user.id, vinculadoEm: new Date() }
            : {}),
          ...(pessoa ? { clienteContatoId: pessoa.id } : {}),
        },
        update: {
          // Vínculo existente não é sobrescrito por um "iniciar conversa":
          // desvincular é decisão explícita, feita na tela de vínculo.
          ...(clienteId
            ? { clienteId, vinculadoPor: user.id, vinculadoEm: new Date() }
            : {}),
          ...(nome ? { nomeExibicao: nome } : {}),
          ...(telefone ? { telefoneNormalizado: telefone } : {}),
          ...(pessoa ? { clienteContatoId: pessoa.id } : {}),
        },
      });

      // O número atendido passa a constar no cadastro da pessoa quando lá não
      // havia nenhum — a mesma regra do vínculo pela tela de Atendimento. É o
      // cadastro da plataforma (`cliente_contatos`), não o telefone do
      // cliente, que vem do ERP. Celular já preenchido não é sobrescrito.
      const numeroDoJid = jid.endsWith('@s.whatsapp.net')
        ? jid.split('@')[0].replace(/^55(?=\d{10,11}$)/, '')
        : null;
      if (pessoa && !pessoa.celular && numeroDoJid) {
        if (pessoa.origem === 'erp' && clienteId) {
          // Contato do ERP: o número entra no campo do cliente (pela fila de
          // alterações), senão a próxima carga do ERP o apagaria.
          await this.clientes.contatoErpDoVinculo(
            tx,
            empresaId,
            user,
            clienteId,
            pessoa.id,
            numeroDoJid,
            null,
          );
        } else {
          await tx.clienteContato.update({
            where: { id: pessoa.id },
            data: { celular: numeroDoJid, updatedBy: user.id },
          });
        }
      }

      const conversa = await tx.whatsappConversa.upsert({
        where: {
          empresaId_sessaoId_contatoId: {
            empresaId,
            sessaoId: sessaoId,
            contatoId: contato.id,
          },
        },
        create: {
          empresaId,
          sessaoId: sessaoId,
          contatoId: contato.id,
          clienteId: contato.clienteId,
        },
        // Reabrir uma conversa arquivada é justamente o que o vendedor quer
        // ao procurá-la de novo.
        update: { clienteId: contato.clienteId, arquivada: false },
      });

      if (!contato.fotoUrl) {
        this.buscarFotoContatoAssincrona(
          empresaId,
          sessaoId,
          contato.id,
          contato.jid,
          contato.telefoneNormalizado,
        );
      }

      // Conversa aberta para um lead (Leads, Mapa de Leads): atendimento no
      // histórico dele, e a conversa fica ligada se ele ainda não tinha uma.
      // Só lead do escopo de quem abre — o da fila é da supervisão.
      if (input.leadId) {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);
        const lead = await tx.lead.findFirst({
          where: { id: input.leadId, empresaId },
          select: { id: true, vendedorId: true, conversaId: true },
        });
        if (
          lead &&
          (escopo === null ||
            (!!lead.vendedorId && escopo.includes(lead.vendedorId)))
        ) {
          if (!lead.conversaId)
            await tx.lead.update({
              where: { id: lead.id },
              data: { conversaId: conversa.id },
            });
          await registrarAtendimentoLead(tx, {
            empresaId,
            leadId: lead.id,
            tipo: 'whatsapp',
            usuarioId: user.id,
            descricao: `${user.nome} abriu conversa no WhatsApp`,
            detalhe: { conversaId: conversa.id },
          });
        }
      }

      return conversa;
    });
  }

  /**
   * O jid é de uma pessoa (contato individual), e não de status, canal, lista
   * de transmissão ou grupo?
   *
   * Vale para os dois formatos que o WhatsApp entrega — `@s.whatsapp.net` e o
   * `@lid` opaco (ver `contatoPorTelefone`).
   */
  private jidDePessoa(jid: string): boolean {
    const destino = jid.trim().toLowerCase();
    if (!destino) return false;
    if (
      destino === 'status@broadcast' ||
      destino.endsWith('@broadcast') ||
      destino.endsWith('@newsletter') ||
      destino.endsWith('@g.us')
    ) {
      return false;
    }
    return destino.endsWith('@s.whatsapp.net') || destino.endsWith('@lid');
  }

  /**
   * O DDD do primeiro telefone do cadastro que o traz (10 ou 11 dígitos, com
   * ou sem o 55 na frente). Serve ao número do mesmo cliente gravado sem DDD.
   */
  private dddDoCadastro(candidatos: (string | null)[]): string | null {
    for (const bruto of candidatos) {
      const digitos = (bruto ?? '')
        .replace(/\D/g, '')
        .replace(/^55(?=\d{10,11}$)/, '');
      if (
        (digitos.length === 10 || digitos.length === 11) &&
        /^[1-9][1-9]/.test(digitos)
      ) {
        return digitos.slice(0, 2);
      }
    }
    return null;
  }

  private primeiroTelefoneValido(candidatos: (string | null)[]): string | null {
    for (const bruto of candidatos) {
      const digitos = (bruto ?? '').replace(/\D/g, '');
      // 8 dígitos é o mínimo de um número local — nesta base a maioria dos
      // telefones está gravada sem DDD (ver `numeroCompleto`).
      if (digitos.length >= 8) return digitos;
    }
    return null;
  }

  /**
   * Monta o número no formato que o provedor exige (DDI + DDD + número).
   *
   * O ponto delicado: **a maioria dos telefones desta base está sem DDD**
   * (8 ou 9 dígitos). Completar por dedução — pelo estado do cliente, pela
   * cidade da empresa — manda mensagem para um desconhecido em outro DDD.
   * Por isso o DDD padrão é configuração explícita da empresa, e sem ela o
   * sistema recusa em vez de chutar.
   *
   * A exceção é a pista do **próprio cadastro** (decisão de 2026-10-08): se
   * outro telefone do mesmo cliente tem DDD, ele vale antes do DDD padrão. É
   * o mesmo cliente, e os números dele são da mesma praça quase sempre — bem
   * mais forte que a UF ou a cidade da empresa.
   */
  private async numeroCompleto(
    empresaId: string,
    telefone: string,
    dddDoCadastro: string | null = null,
  ) {
    const digitos = telefone.replace(/\D/g, '');
    // Já veio com DDI (55 + DDD + 8/9 dígitos).
    if (digitos.length >= 12) return digitos;
    // DDD presente, DDI ausente.
    if (digitos.length >= 10) return `55${digitos}`;
    if (dddDoCadastro) return `55${dddDoCadastro}${digitos}`;

    const config = await this.config.obter(empresaId);
    if (!config.dddPadrao) {
      throw new BadRequestException(
        `O telefone ${telefone} está cadastrado sem DDD, e não há DDD padrão ` +
          'configurado em Administração > WhatsApp. Informe o número completo ' +
          'com DDD para iniciar a conversa.',
      );
    }
    return `55${config.dddPadrao}${digitos}`;
  }

  /**
   * Zera o contador de não lidas — a tela chama ao abrir a conversa.
   *
   * Também manda o recibo de leitura pelo provedor: sem isso a conversa
   * continua marcada como não lida no celular do vendedor, e ele acaba
   * respondendo duas vezes a mesma mensagem.
   *
   * **Só tem efeito para o dono da sessão.** Gerente e supervisor leem o
   * atendimento alheio sem tocar nele: marcar lida zeraria o contador do
   * vendedor, apagaria o item do sino dele e — o pior — mandaria o visto azul
   * ao cliente pelo aparelho dele, que é interferência visível de fora. Quem
   * não é dono sai daqui sem efeito nenhum, e não com 403: a tela chama este
   * endpoint sozinha ao abrir a conversa, e o erro apareceria para quem não
   * fez nada.
   */
  async marcarLida(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      if (!(await this.ehDono(tx, empresaId, user, conversa))) return conversa;

      const ultima = await tx.whatsappMensagem.findFirst({
        where: { conversaId, direcao: 'entrada' },
        orderBy: { criadaEm: 'desc' },
        select: { externoId: true },
      });

      if (ultima && conversa.sessao.status === 'conectada') {
        // Cortesia com o cliente, não pode derrubar a abertura da conversa.
        await this.provedores
          .marcarLida(
            empresaId,
            conversa.sessaoId,
            { jid: conversa.contato.jid, externoId: ultima.externoId },
            tx,
          )
          .catch(() => undefined);
      }

      // A tabela de notificações é fonte única do sino, então zerar as não
      // lidas aqui e deixar a linha pendente lá faria o badge insistir numa
      // conversa que o vendedor acabou de ler.
      await marcarNotificacoesDaOrigem(tx, {
        empresaId,
        tipos: ['whatsapp_mensagem'],
        referenciaId: conversaId,
      });

      return tx.whatsappConversa.update({
        where: { id: conversaId },
        data: { naoLidas: 0 },
      });
    });
  }

  /**
   * As mensagens de uma conversa da **própria** conexão.
   *
   * O agente de IA lê por aqui, e não por `mensagens`, porque o corte é outro.
   * `mensagens` usa o escopo da tela, onde gerente e supervisor alcançam o
   * atendimento da equipe para monitorar — e monitorar é olhar, na tela, o que
   * já está gravado. Perguntar ao assistente é diferente: o texto da conversa
   * viaja para o provedor de IA. Decisão do usuário em 2026-08-25: pelo
   * agente, cada um lê só o que ele mesmo atendeu.
   *
   * 404, e não 403, pela mesma razão de `conversaNoEscopo`: a conversa de
   * outro vendedor não deve nem revelar que existe.
   */
  async mensagensDaPropriaConexao(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
    query: WhatsappMensagemQuery,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const conversa = await this.conversaNoEscopo(
        tx,
        empresaId,
        user,
        conversaId,
      );
      if (!(await this.ehDono(tx, empresaId, user, conversa))) {
        throw new NotFoundException('Conversa não encontrada');
      }
    });

    return this.mensagens(empresaId, user, conversaId, query);
  }

  /**
   * Recebe uma mensagem vinda do gateway.
   *
   * Contato sem vínculo com o cadastro também é gravado, com o texto: é o
   * possível cliente que procurou o vendedor e ainda não está no cadastro, e
   * perder esse primeiro contato é perder a venda (decisão do usuário,
   * 2026-10-05). A conversa aparece como "Sem Vínculo" até alguém vincular.
   *
   * O que fica de fora é o que não tem um cliente do outro lado — grupo,
   * canal, status e lista de transmissão (ver o desvio logo abaixo).
   */
  async receber(entrada: {
    sessaoId: string;
    empresaId: string;
    externoId: string;
    jid: string;
    telefone?: string | null;
    nomeExibicao: string | null;
    texto: string | null;
    tipo: string;
    arquivoNome?: string | null;
    arquivoMime?: string | null;
    respondeuA?: string | null;
    /** Saiu do aparelho do vendedor (celular), não do cliente. */
    minha?: boolean;
    /**
     * Conteúdo estruturado: a escolha do cliente num botão/lista (`resposta`)
     * ou a enquete criada no celular (`enquete`).
     */
    interativo?: Record<string, unknown> | null;
    /** O nome veio da agenda do celular (histórico): pode corrigir o atual. */
    nomeDaAgenda?: boolean;
    /** Quando a mensagem aconteceu, segundo o WhatsApp. Sem ela, agora. */
    criadaEm?: Date | null;
    /**
     * Veio da sincronização de histórico (`HistorySync`), não ao vivo. É
     * passado: entra com a data original, não conta como não lida, não toca o
     * sino, não reabre triagem e não leva a conversa para o topo da lista.
     */
    historico?: boolean;
  }) {
    const { empresaId } = entrada;
    const minha = Boolean(entrada.minha);
    const historico = Boolean(entrada.historico);
    const quando = entrada.criadaEm ?? new Date();

    // Grupo, lista de transmissão, status e canal não são atendimento: não há
    // um cliente do outro lado. A Evolution GO já descarta na origem, mas o
    // zapo não tem essa opção — barrar aqui vale para qualquer transporte e
    // evita contato/conversa de grupo gravados que a tela só esconderia.
    if (
      entrada.jid.endsWith('@g.us') ||
      entrada.jid.includes('broadcast') ||
      entrada.jid.endsWith('@newsletter')
    ) {
      return { gravada: false, motivo: 'nao-atendimento' };
    }

    return this.prisma.withTenant(empresaId, async (tx) => {
      const sessao = await tx.whatsappSessao.findFirst({
        where: { id: entrada.sessaoId },
        select: { id: true, vendedorId: true, tipo: true, numero: true },
      });
      if (!sessao) return { gravada: false, motivo: 'sessao-desconhecida' };

      // O jid nem sempre contém o número: no formato novo do WhatsApp
      // (`253368761077916@lid`) ele é um identificador opaco, e extrair
      // dígitos dali produziria um "telefone" que nunca casa com cliente
      // nenhum. O telefone de verdade vem resolvido pelo worker.
      const telefone =
        (entrada.telefone ?? '').replace(/\D/g, '') ||
        (entrada.jid.includes('@lid')
          ? ''
          : entrada.jid.split(/[:@]/)[0].replace(/\D/g, ''));

      // Mesmo contato pode chegar com dois jids diferentes (o formato novo
      // `@lid` e o clássico `@s.whatsapp.net`). Procurar pelo telefone antes
      // de criar é o que evita duas conversas com a mesma pessoa — e o
      // vínculo com cliente que ficaria só em uma delas.
      const existente = telefone
        ? await tx.whatsappContato.findFirst({
            where: { telefoneNormalizado: telefone },
            select: { id: true, jid: true },
          })
        : null;

      // Nome: o apelido de cada mensagem só **preenche** nome vazio. Trocar
      // sempre apagava o nome salvo na agenda ("Beatriz ❤️") pelo apelido
      // ("Beatriz Martins") na mensagem seguinte. O nome da conversa no
      // histórico (agenda do celular) pode corrigir — `nomeDaAgenda`.
      const nomeNovo = entrada.nomeExibicao ?? null;

      const contato = existente
        ? await tx.whatsappContato.update({
            where: { id: existente.id },
            data: {},
          })
        : await tx.whatsappContato.upsert({
            where: { empresaId_jid: { empresaId, jid: entrada.jid } },
            create: {
              empresaId,
              jid: entrada.jid,
              nomeExibicao: entrada.nomeExibicao,
              telefoneNormalizado: telefone || null,
              // Casamento automático pelo telefone, restrito à carteira do
              // vendedor dono da sessão. Ambiguidade não adivinha: dois
              // clientes com o mesmo telefone deixam o vínculo em branco.
              clienteId: await this.casarCliente(
                tx,
                empresaId,
                sessao.vendedorId,
                telefone,
              ),
            },
            update: {
              ...(telefone ? { telefoneNormalizado: telefone } : {}),
            },
          });

      if (nomeNovo && (!contato.nomeExibicao || entrada.nomeDaAgenda)) {
        if (contato.nomeExibicao !== nomeNovo) {
          await tx.whatsappContato.update({
            where: { id: contato.id },
            data: { nomeExibicao: nomeNovo },
          });
          contato.nomeExibicao = nomeNovo;
        }
      }

      const conversa = await tx.whatsappConversa.upsert({
        where: {
          empresaId_sessaoId_contatoId: {
            empresaId,
            sessaoId: sessao.id,
            contatoId: contato.id,
          },
        },
        create: {
          empresaId,
          sessaoId: sessao.id,
          contatoId: contato.id,
          clienteId: contato.clienteId,
          ultimaMensagemEm: quando,
          // Só conta como "mensagem do cliente" quando não saiu do próprio
          // vendedor — é o que a Cloud API usa para calcular a janela de 24h.
          ...(minha ? {} : { ultimaMensagemClienteEm: quando }),
          // A que o próprio vendedor mandou não conta como não lida: ele
          // acabou de escrevê-la. Contar faria o badge subir pela resposta
          // dele mesmo, e a conversa pedir atenção que já teve. Histórico
          // também não: é passado, já foi lido no celular.
          naoLidas: minha || historico ? 0 : 1,
          // Conversa nova no número institucional começa com a IA; no aparelho
          // do vendedor, já é dele.
          atendimento: sessao.tipo === 'empresa' ? 'bot' : 'humano',
        },
        update: {
          clienteId: contato.clienteId,
          // Histórico não mexe na data da conversa aqui: ajustá-la para a
          // mais recente vem logo abaixo, só se for de fato mais recente.
          ...(historico
            ? {}
            : {
                ultimaMensagemEm: new Date(),
                ...(minha
                  ? {}
                  : {
                      naoLidas: { increment: 1 },
                      ultimaMensagemClienteEm: new Date(),
                    }),
              }),
        },
        select: {
          id: true,
          atendimento: true,
          atendenteVendedorId: true,
        },
      });

      // Mensagem antiga só adianta a data da conversa se for mais nova que a
      // registrada — o lote do histórico chega fora de ordem.
      if (historico) {
        await tx.whatsappConversa.updateMany({
          where: {
            id: conversa.id,
            OR: [{ ultimaMensagemEm: null }, { ultimaMensagemEm: { lt: quando } }],
          },
          data: { ultimaMensagemEm: quando },
        });
      }

      if (!contato.fotoUrl) {
        this.buscarFotoContatoAssincrona(
          empresaId,
          sessao.id,
          contato.id,
          contato.jid,
          contato.telefoneNormalizado,
        );
      }

      // Se esta mensagem já tinha sido gravada, é reenvio da reconexão: o
      // upsert abaixo é idempotente e o aviso também precisa ser, senão o
      // contador do sino sobe sozinho a cada reconexão do aparelho.
      const jaGravada = await tx.whatsappMensagem.findUnique({
        where: {
          empresaId_conversaId_externoId: {
            empresaId,
            conversaId: conversa.id,
            externoId: entrada.externoId,
          },
        },
        select: { id: true, tipo: true },
      });

      // Reprocessar (histórico de novo, reenvio) não mexe em mensagem gravada —
      // exceto a que tinha ficado como `outro` por formato não reconhecido e
      // agora é: ela ganha o conteúdo certo.
      if (jaGravada?.tipo === 'outro' && entrada.tipo !== 'outro') {
        await tx.whatsappMensagem.update({
          where: { id: jaGravada.id },
          data: {
            tipo: entrada.tipo as 'texto',
            conteudo: entrada.texto,
            ...(entrada.interativo
              ? { interativo: entrada.interativo as Prisma.InputJsonValue }
              : {}),
          },
        });
      }

      const mensagem = await tx.whatsappMensagem.upsert({
        // Idempotência da reconexão: o provedor reenvia o que já entregou.
        where: {
          empresaId_conversaId_externoId: {
            empresaId,
            conversaId: conversa.id,
            externoId: entrada.externoId,
          },
        },
        create: {
          empresaId,
          conversaId: conversa.id,
          externoId: entrada.externoId,
          direcao: minha ? 'saida' : 'entrada',
          tipo: (entrada.tipo as 'texto') ?? 'texto',
          conteudo: entrada.texto,
          arquivoNome: entrada.arquivoNome ?? null,
          respondeuA: entrada.respondeuA ?? null,
          ...(entrada.interativo
            ? { interativo: entrada.interativo as Prisma.InputJsonValue }
            : {}),
          // A do celular já saiu do aparelho, mas o recibo do destinatário
          // ainda não passou por aqui: entra como `enviada`, e o evento
          // `receipt` a leva a entregue/lida como qualquer outra.
          statusEntrega: minha ? 'enviada' : 'entregue',
          numeroSessao: sessao.numero,
          criadaEm: quando,
        },
        update: {},
        select: { id: true, arquivoUrl: true },
      });

      // Receber também é atender: o histórico do cliente registra o dia em que
      // houve conversa, não só o que o vendedor mandou. Reenvio da reconexão
      // não conta duas vezes — a contagem é lida do banco.
      if (!jaGravada) {
        await registrarAtendimentoWhatsapp(tx, {
          empresaId,
          // Sem usuário: quem trouxe a mensagem foi o worker. O vendedor dono
          // da sessão é quem responde por ela, e é o que a atividade registra.
          autor: null,
          clienteId: contato.clienteId,
          vendedorId: sessao.vendedorId,
          quando,
        });
      }

      // Conversa encerrada que recebe mensagem nova do cliente é **assunto
      // novo**: volta para a triagem, como diz o próprio enum. Sem isto o
      // encerramento (por inatividade ou pela mão de alguém) seria definitivo —
      // o cliente escreveria de novo e ninguém veria, porque conversa
      // `encerrada` não aparece em fila nenhuma.
      //
      // O `saudadoEm` é zerado junto: assunto novo começa do começo.
      const reabriu =
        sessao.tipo === 'empresa' &&
        !minha &&
        !historico &&
        conversa.atendimento === 'encerrada';
      if (reabriu) {
        await tx.whatsappConversa.update({
          where: { id: conversa.id },
          data: {
            atendimento: 'bot',
            atendenteVendedorId: null,
            assunto: null,
            direcionadaEm: null,
            saudadoEm: null,
          },
        });
      }

      // Conversa do número institucional em modo bot não avisa ninguém: a
      // triagem é da IA, e o sino de todo vendedor tocando a cada "oi" de
      // desconhecido é justamente o que este número existe para evitar. O
      // aviso volta quando a IA direcionar, para quem ela escolher.
      const emTriagem =
        sessao.tipo === 'empresa' &&
        (conversa.atendimento === 'bot' || reabriu);

      // Mensagem recebida **não** vai mais ao sino (decisão de 2026-10-08): o
      // atendimento conta no ícone do WhatsApp, pelo `naoLidas` da conversa
      // (ver `contarNaoLidas`). O sino fica para alerta pontual — cliente
      // aguardando direcionado pela triagem, agendamento que falhou.

      return {
        gravada: true,
        conversaId: conversa.id,
        // Pedir o arquivo é um segundo passo: só depois de decidir que a
        // mensagem fica é que faz sentido baixar a mídia dela. Reenvio de
        // mensagem já baixada não pede de novo.
        arquivoNecessario: MIDIA.includes(entrada.tipo) && !mensagem.arquivoUrl,
        // Sinaliza a quem chamou que esta mensagem pede triagem. A triagem em
        // si roda **fora** desta transação: ela conversa com um provedor de IA
        // pela rede, e segurar a transação do banco durante essa chamada
        // prenderia conexão do pool por segundos a cada mensagem recebida.
        triagem: emTriagem && !jaGravada && !minha && !historico,
      };
    });
  }

  /** null quando não há candidato **ou** quando há mais de um (não adivinha). */
  private async casarCliente(
    tx: TenantTx,
    empresaId: string,
    /**
     * Carteira em que procurar. Nulo no número institucional, que atende
     * qualquer cliente da empresa — ali o recorte por vendedor não existe, e
     * aplicá-lo faria a triagem não reconhecer justamente quem ligou para o
     * número geral porque não sabe com quem falar.
     */
    vendedorId: string | null,
    telefone: string,
  ): Promise<string | null> {
    if (telefone.length < 8) return null;
    // Compara pelos últimos 8 dígitos: cobre com/sem DDI 55 e com/sem o 9º
    // dígito sem precisar normalizar a base inteira.
    const sufixo = telefone.slice(-8);
    const candidatos = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM clientes
      WHERE "empresaId" = ${empresaId}
        AND (${vendedorId}::text IS NULL OR "vendedorId" = ${vendedorId})
        AND "deletedAt" IS NULL
        AND (
          right(regexp_replace(coalesce(telefone,  ''), '\D', '', 'g'), 8) = ${sufixo} OR
          right(regexp_replace(coalesce(celular,   ''), '\D', '', 'g'), 8) = ${sufixo}
        )
      LIMIT 2`;
    // Ambiguidade não adivinha, e no institucional isso pesa mais: dois
    // clientes com o mesmo telefone na base inteira deixam o vínculo em
    // branco, e a triagem pergunta em vez de supor.
    return candidatos.length === 1 ? candidatos[0].id : null;
  }

  /**
   * Sessões a reabrir quando o worker sobe.
   *
   * Percorre empresa a empresa porque `whatsapp_sessoes` tem RLS: uma consulta
   * sem tenant no contexto volta vazia, por desenho.
   *
   * Só as `conectada`: quem estava em `pareando` não chegou a ler o QR, e
   * reabrir essa sessão faria o worker manter um socket aberto gerando QR que
   * ninguém está olhando.
   *
   * E **só as do transporte `zapo`**: quem chama esta rota é o worker, e ele
   * só sabe abrir as sessões dele. Uma sessão da Evolution GO devolvida aqui
   * faria o worker tentar parear pela `zapo-js` um número que já está de pé no
   * gateway — dois clientes na mesma conta, que é justamente o que derruba a
   * sessão. As da Evolution são restauradas pelo próprio gateway, que persiste
   * as credenciais no banco dele.
   */
  async sessoesParaRestaurar() {
    const empresas = await this.prisma.empresa.findMany({
      where: { deletedAt: null, ...whereEmpresaAcessivel() },
      select: { id: true },
    });

    const restaurar: {
      sessaoId: string;
      empresaId: string;
      arquivarMensagens: boolean;
    }[] = [];
    for (const empresa of empresas) {
      const { sessoes, config } = await this.prisma.withTenant(
        empresa.id,
        async (tx) => ({
          sessoes: await tx.whatsappSessao.findMany({
            where: { status: 'conectada', transporte: 'zapo' },
            select: { id: true },
          }),
          config: await tx.whatsappConfig.findUnique({
            where: { empresaId: empresa.id },
            select: { historicoDias: true },
          }),
        }),
      );
      for (const s of sessoes) {
        restaurar.push({
          sessaoId: s.id,
          empresaId: empresa.id,
          // A sessão restaurada precisa subir com a mesma política de arquivo
          // com que foi conectada — senão o worker reinicia e para de guardar
          // o que a empresa pediu para guardar.
          arquivarMensagens: (config?.historicoDias ?? 0) > 0,
        });
      }
    }
    return restaurar;
  }

  /**
   * O que o WhatsApp tem a dizer ao sino: conversas não lidas e agendamentos
   * que falharam.
   *
   * As duas consultas ficam **no mesmo `withTenant`** porque o feed roda em
   * intervalo curto para cada usuário logado — abrir duas transações por
   * passagem dobraria o custo sem necessidade.
   *
   * O escopo é o mesmo da tela (`filtroSessao`): quem não pode ler a conversa
   * do colega também não é notificado por ela.
   */
  /**
   * Quantas conversas têm mensagem não lida — o número no ícone do WhatsApp.
   * Conta conversas, e não mensagens, como o próprio WhatsApp. Mesmo recorte
   * do sino e da tela (`filtroSessao`): a instância do próprio usuário.
   */
  async contarNaoLidas(empresaId: string, user: AuthenticatedUser) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const filtro = await this.filtroSessao(tx, empresaId, user);
      const conversas = await tx.whatsappConversa.count({
        where: {
          ...filtro,
          naoLidas: { gt: 0 },
          arquivada: false,
          contato: CONTATO_DE_ATENDIMENTO,
        },
      });
      return { conversas };
    });
  }

  async resumoParaNotificacoes(empresaId: string, user: AuthenticatedUser) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const filtro = await this.filtroSessao(tx, empresaId, user);
      const [naoLidas, agendamentos] = await Promise.all([
        tx.whatsappConversa.findMany({
          where: {
            ...filtro,
            naoLidas: { gt: 0 },
            arquivada: false,
            contato: CONTATO_DE_ATENDIMENTO,
          },
          select: {
            id: true,
            naoLidas: true,
            ultimaMensagemEm: true,
            contato: {
              select: {
                jid: true,
                nomeExibicao: true,
                telefoneNormalizado: true,
              },
            },
            cliente: { select: { razaoSocial: true } },
          },
          orderBy: { ultimaMensagemEm: 'desc' },
          take: 10,
        }),
        // Agendamento que falhou já aparece como erro dentro da conversa, mas
        // só para quem a abre. No sino é o único aviso de que a mensagem
        // combinada com o cliente **não saiu**.
        tx.whatsappMensagemAgendada.findMany({
          where: { status: 'erro', conversa: filtro },
          select: {
            id: true,
            conversaId: true,
            texto: true,
            enviarEm: true,
            erro: true,
            conversa: {
              select: {
                contato: {
                  select: {
                    jid: true,
                    nomeExibicao: true,
                    telefoneNormalizado: true,
                  },
                },
              },
            },
          },
          orderBy: { enviarEm: 'desc' },
          take: 10,
        }),
      ]);
      return { naoLidas, agendamentos };
    });
  }

  /**
   * Copilot de IA: Sugere um rascunho de resposta em texto para a conversa
   * com base nas últimas mensagens e nos dados do cliente.
   */
  async sugerirResposta(
    empresaId: string,
    user: AuthenticatedUser,
    conversaId: string,
  ): Promise<{ sugestao: string }> {
    const conversa = await this.prisma.withTenant(empresaId, (tx) =>
      this.conversaParaEnvio(tx, empresaId, user, conversaId),
    );

    const mensagens = await this.prisma.withTenant(empresaId, (tx) =>
      tx.whatsappMensagem.findMany({
        where: { empresaId, conversaId },
        orderBy: { criadaEm: 'desc' },
        take: 10,
      }),
    );

    mensagens.reverse();

    if (mensagens.length === 0) {
      throw new BadRequestException('A conversa não tem mensagens para analisar.');
    }

    const config = await this.agenteConfig.paraUso(empresaId);
    if (!config || !config.apiKey) {
      throw new BadRequestException(
        'O provedor de IA da empresa não está configurado em Administração > Agente de IA.',
      );
    }

    const nomeCliente = conversa.contato?.nomeExibicao ?? 'Cliente';
    const contextoHistorico = mensagens
      .map((m) => `${m.direcao === 'saida' ? 'Vendedor' : nomeCliente}: ${m.conteudo ?? '(arquivo/mídia)'}`)
      .join('\n');

    const systemPrompt = `Você é um copilot de vendas altamente eficiente em uma plataforma comercial.
Sua tarefa é sugerir uma resposta direta, cortês, profissional e persuasiva para o vendedor enviar via WhatsApp para o cliente "${nomeCliente}".
- Seja conciso e use linguagem comercial em português do Brasil.
- NÃO adicione saudações excessivas ou enrolação.
- Escreva APENAS a sugestão de mensagem para o vendedor copiar/revisar, sem explicações ou aspas em volta.`;

    const provedorClient = this.provedorIaFactory.para(config.provedor);
    const resposta = await provedorClient.conversar({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      contaId: config.contaId,
      modelo: config.modelo,
      temperatura: 0.7,
      maxTokens: 300,
      mensagens: [
        { papel: 'system', conteudo: systemPrompt },
        { papel: 'user', conteudo: `Histórico recente da conversa com ${nomeCliente}:\n\n${contextoHistorico}\n\nSugira a resposta ideal para o vendedor enviar:` },
      ],
      ferramentas: [],
    });

    const sugestao = resposta.texto?.trim() ?? 'Olá! Como posso ajudar você hoje?';
    return { sugestao };
  }
}
