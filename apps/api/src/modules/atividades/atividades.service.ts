import { Injectable, NotFoundException } from '@nestjs/common';
import { ajustarAoExpediente, carregarExpedienteUsuario } from '../../common/horario/expediente';
import { carregarCalendarioUtil } from '../../common/horario/calendario-util';
import { PrismaService, type TenantTx } from '../../common/prisma/prisma.service';
import {
  combinarFiltroVendedor,
  escopoDeLeituraDoDocumento,
  resolverEscopoVendedores,
  type EscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import {
  CLASSIFICACAO_HISTORICO_LABEL,
  type AtividadeCreate,
  type AtividadeQuery,
  type AtividadeUpdate,
  type HistoricoAtendimentoCreate,
} from '@plataforma/contracts';
import { nomesDeUsuarios } from '../clientes/comodato-sql';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { registrarAtendimentoLead } from '../leads/registrar-evento-lead';

const SORT_FIELDS = new Set([
  'titulo',
  'tipo',
  'dataVencimento',
  'concluida',
  'ativo',
  'createdAt',
]);

const CLIENTE_SELECT = {
  select: { id: true, razaoSocial: true, nomeFantasia: true },
};
const VENDEDOR_SELECT = { select: { id: true, nome: true, nomeReduzido: true } };
const OPORTUNIDADE_SELECT = { select: { id: true, titulo: true } };
const ORCAMENTO_SELECT = { select: { id: true, titulo: true } };
const INCLUDE = {
  cliente: CLIENTE_SELECT,
  vendedor: VENDEDOR_SELECT,
  oportunidade: OPORTUNIDADE_SELECT,
  orcamento: ORCAMENTO_SELECT,
};

@Injectable()
export class AtividadesService {
  constructor(private readonly prisma: PrismaService) {}

  feriados(empresaId: string) {
    return this.prisma.withTenant(empresaId, (tx) => tx.feriado.findMany({
      where: { empresaId }, select: { data: true, descricao: true }, orderBy: { data: 'asc' },
    }));
  }

  private limpar<T extends Record<string, unknown>>(input: T) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      if (k !== 'manterDiaNaoUtil') out[k] = v === '' ? null : v;
    }
    return out;
  }

  private garantirVendedorNoEscopo(escopo: EscopoVendedores, vendedorId: string) {
    if (escopo !== null && !escopo.includes(vendedorId)) {
      throw new NotFoundException('Vendedor fora do seu escopo');
    }
  }

  private async garantirClienteNoEscopo(
    tx: TenantTx,
    empresaId: string,
    escopo: EscopoVendedores,
    clienteId: string,
  ) {
    const cliente = await tx.cliente.findFirst({
      where: { id: clienteId, empresaId, deletedAt: null },
      select: { vendedorId: true },
    });
    if (!cliente) throw new NotFoundException('Cliente não encontrado');
    if (escopo !== null && (!cliente.vendedorId || !escopo.includes(cliente.vendedorId))) {
      throw new NotFoundException('Cliente fora do seu escopo');
    }
  }

  private async garantirOportunidadeNoEscopo(
    tx: TenantTx,
    empresaId: string,
    escopo: EscopoVendedores,
    oportunidadeId: string,
  ) {
    const oportunidade = await tx.oportunidade.findFirst({
      where: { id: oportunidadeId, empresaId, deletedAt: null },
      select: { vendedorId: true },
    });
    if (!oportunidade) throw new NotFoundException('Oportunidade não encontrada');
    if (escopo !== null && !escopo.includes(oportunidade.vendedorId)) {
      throw new NotFoundException('Oportunidade fora do seu escopo');
    }
  }

  private async garantirOrcamentoNoEscopo(
    tx: TenantTx,
    empresaId: string,
    escopo: EscopoVendedores,
    orcamentoId: string,
  ) {
    const orcamento = await tx.orcamento.findFirst({
      where: { id: orcamentoId, empresaId, deletedAt: null },
      select: { vendedorId: true },
    });
    if (!orcamento) throw new NotFoundException('Orçamento não encontrado');
    if (escopo !== null && !escopo.includes(orcamento.vendedorId)) {
      throw new NotFoundException('Orçamento fora do seu escopo');
    }
  }

  /**
   * Lead da atividade: da empresa e, para quem tem escopo, de um vendedor do
   * escopo. Lead ainda na fila só aceita atividade de quem não tem escopo
   * (administração) — o vendedor trabalha o que recebeu.
   */
  private async garantirLeadNoEscopo(
    tx: TenantTx,
    empresaId: string,
    escopo: EscopoVendedores,
    leadId: string,
  ) {
    const lead = await tx.lead.findFirst({
      where: { id: leadId, empresaId },
      select: { vendedorId: true },
    });
    if (!lead) throw new NotFoundException('Lead não encontrado');
    if (escopo !== null && (!lead.vendedorId || !escopo.includes(lead.vendedorId))) {
      throw new NotFoundException('Lead fora do seu escopo');
    }
  }

  /** Marcar concluída seta a data de conclusão (se não informada); reabrir limpa. */
  private normalizarConclusao<T extends { concluida?: boolean; dataConclusao?: Date | null }>(
    input: T,
  ) {
    if (input.concluida === true && !input.dataConclusao) {
      return { ...input, dataConclusao: new Date() };
    }
    if (input.concluida === false) {
      return { ...input, dataConclusao: null };
    }
    return input;
  }

  findAll(empresaId: string, user: AuthenticatedUser, query: AtividadeQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const where = {
        empresaId,
        deletedAt: null,
        // No histórico **de um cliente** (Posição de Cliente), também o que
        // outro vendedor registrou em cliente da carteira: é do cliente e segue
        // o acesso a ele. Na Agenda (sem clienteId), o time de sempre.
        ...(query.clienteId
          ? { AND: escopoDeLeituraDoDocumento(escopo, vendedoresDoFiltro(query)) }
          : combinarFiltroVendedor(escopo, vendedoresDoFiltro(query))),
        ...(query.clienteId ? { clienteId: query.clienteId } : {}),
        ...(query.oportunidadeId ? { oportunidadeId: query.oportunidadeId } : {}),
        ...(query.orcamentoId ? { orcamentoId: query.orcamentoId } : {}),
        ...(query.tipo ? { tipo: query.tipo } : {}),
        ...(query.concluida !== undefined ? { concluida: query.concluida } : {}),
        ...(query.importante !== undefined ? { importante: query.importante } : {}),
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.vencidas
          ? { concluida: false, dataVencimento: { lt: new Date() } }
          : {}),
        ...(query.dataInicio || query.dataFim
          ? {
              dataVencimento: {
                ...(query.dataInicio ? { gte: query.dataInicio } : {}),
                ...(query.dataFim ? { lte: query.dataFim } : {}),
              },
            }
          : {}),
        ...(query.search
          ? { titulo: { contains: query.search, mode: 'insensitive' as const } }
          : {}),
      };
      const sortField =
        query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'dataVencimento';
      const [data, total] = await Promise.all([
        tx.atividade.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: query.sortOrder },
        }),
        tx.atividade.count({ where }),
      ]);
      // Quem registrou: o histórico do cliente diz "quem fez" (2026-12-09).
      const autores = await nomesDeUsuarios(
        tx,
        data.map((a) => a.createdBy),
      );
      const comAutor = data.map((a) => ({
        ...a,
        autorNome: a.createdBy ? (autores.get(a.createdBy) ?? null) : null,
      }));
      return buildPaginatedResult(comAutor, total, query);
    });
  }

  /**
   * "Histórico de atendimento" registrado pelo vendedor na Posição de Cliente
   * (2026-12-09, docs/planos/2026-12-09-historico-atendimento.md): uma
   * observação classificada, guardada como atividade **já concluída** do tipo
   * `historico` — aparece na mesma aba e em CRM › Atividades, com data, hora e
   * quem registrou.
   *
   * Fica na agenda do dono da carteira (`vendedorId`), como o resto do
   * histórico do cliente; quem registrou, se for outro vendedor, vai em
   * `vendedorAtendimentoId`. Cliente sem vendedor fica na agenda de quem
   * registrou.
   */
  registrarHistorico(
    empresaId: string,
    user: AuthenticatedUser,
    input: HistoricoAtendimentoCreate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      await this.garantirClienteNoEscopo(tx, empresaId, escopo, input.clienteId);
      const cliente = await tx.cliente.findFirstOrThrow({
        where: { id: input.clienteId, empresaId },
        select: { vendedorId: true },
      });
      const proprio = await tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true },
      });
      const vendedorId = cliente.vendedorId ?? proprio?.id;
      if (!vendedorId) {
        throw new NotFoundException(
          'O cliente não tem vendedor e seu usuário não está vinculado a um vendedor. ' +
            'Peça o vínculo em Cadastros > Vendedores.',
        );
      }
      const agora = new Date();
      return tx.atividade.create({
        data: {
          empresaId,
          clienteId: input.clienteId,
          vendedorId,
          vendedorAtendimentoId:
            proprio && proprio.id !== vendedorId ? proprio.id : null,
          tipo: 'historico',
          classificacao: input.classificacao,
          titulo: CLASSIFICACAO_HISTORICO_LABEL[input.classificacao],
          descricao: input.observacao,
          concluida: true,
          dataConclusao: agora,
          createdBy: user.id,
          updatedBy: user.id,
        },
        include: INCLUDE,
      });
    });
  }

  async findOne(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const atividade = await tx.atividade.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
        include: INCLUDE,
      });
      if (!atividade) throw new NotFoundException('Atividade não encontrada');
      return atividade;
    });
  }

  /**
   * O vendedor que **este usuário é** — não a lista que ele enxerga.
   *
   * A tela pede o vendedor num select; o agente não tem select, e "agende um
   * retorno para sexta" quer dizer na agenda de quem pediu. Supervisor que
   * queira agendar para um subordinado informa o vendedor explicitamente, e aí
   * o `garantirVendedorNoEscopo` do `create` continua valendo.
   *
   * Usuário sem cadastro de vendedor (financeiro, administrativo) não tem
   * agenda: melhor dizer isso do que criar a atividade órfã de alguém.
   */
  async vendedorDoUsuario(empresaId: string, user: AuthenticatedUser) {
    const vendedor = await this.prisma.withTenant(empresaId, (tx) =>
      tx.vendedor.findFirst({
        where: { usuarioId: user.id, empresaId, deletedAt: null },
        select: { id: true, nome: true },
      }),
    );
    if (!vendedor) {
      throw new NotFoundException(
        'Seu usuário não está vinculado a um vendedor, então não há agenda para lançar. ' +
          'Peça ao administrador para fazer o vínculo em Cadastros > Vendedores.',
      );
    }
    return vendedor;
  }

  create(
    empresaId: string,
    user: AuthenticatedUser,
    input: AtividadeCreate,
    opcoes: {
      ignorarEscopo?: boolean;
      vendedorAtendimentoId?: string | null;
      /** Conversa de WhatsApp de origem (agendamento feito de dentro dela). */
      conversaId?: string | null;
      /** Avisa o vendedor e leva à conversa na hora marcada. */
      iniciarConversa?: boolean;
    } = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // `ignorarEscopo`/`vendedorAtendimentoId`: só o atendimento de WhatsApp
      // fora da carteira usa isto (`Vendedor.atendeOutrasCarteiras`) — a
      // atividade registra, nos dois campos, de quem é a carteira
      // (`vendedorId`, já no input) e quem de fato atendeu.
      const escopo = opcoes.ignorarEscopo
        ? null
        : await resolverEscopoVendedores(tx, empresaId, user);
      this.garantirVendedorNoEscopo(escopo, input.vendedorId);
      if (input.clienteId) await this.garantirClienteNoEscopo(tx, empresaId, escopo, input.clienteId);
      if (input.oportunidadeId) {
        await this.garantirOportunidadeNoEscopo(tx, empresaId, escopo, input.oportunidadeId);
      }
      if (input.orcamentoId) {
        await this.garantirOrcamentoNoEscopo(tx, empresaId, escopo, input.orcamentoId);
      }
      if (input.leadId) await this.garantirLeadNoEscopo(tx, empresaId, escopo, input.leadId);

      const calendario = input.dataVencimento && !input.concluida && !input.manterDiaNaoUtil
        ? await carregarCalendarioUtil(tx, empresaId) : null;
      // Atendimento agendado pela conversa (avisa e abre o WhatsApp na hora):
      // além do dia útil, respeita o expediente de quem atende.
      const dataAjustada =
        calendario && input.dataVencimento
          ? opcoes.iniciarConversa
            ? ajustarAoExpediente(
                input.dataVencimento,
                calendario,
                await carregarExpedienteUsuario(tx, user.id),
              )
            : calendario.ajustar(input.dataVencimento)
          : null;
      const criada = await tx.atividade.create({
        data: {
          ...(this.limpar(this.normalizarConclusao(input)) as object),
          ...(dataAjustada ? { dataVencimento: dataAjustada } : {}),
          empresaId,
          vendedorAtendimentoId: opcoes.vendedorAtendimentoId ?? null,
          conversaId: opcoes.conversaId ?? null,
          iniciarConversa: opcoes.iniciarConversa ?? false,
          createdBy: user.id,
          updatedBy: user.id,
        } as never,
        include: INCLUDE,
      });
      if (input.leadId) {
        await registrarAtendimentoLead(tx, {
          empresaId,
          leadId: input.leadId,
          tipo: 'atividade',
          usuarioId: user.id,
          descricao: `${user.nome} lançou a atividade "${input.titulo}"`,
          detalhe: { atividadeId: criada.id },
        });
      }
      return criada;
    });
  }

  async update(empresaId: string, user: AuthenticatedUser, id: string, input: AtividadeUpdate) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const atividade = await tx.atividade.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!atividade) throw new NotFoundException('Atividade não encontrada');

      if (input.vendedorId) this.garantirVendedorNoEscopo(escopo, input.vendedorId);
      if (input.clienteId) await this.garantirClienteNoEscopo(tx, empresaId, escopo, input.clienteId);
      if (input.oportunidadeId) {
        await this.garantirOportunidadeNoEscopo(tx, empresaId, escopo, input.oportunidadeId);
      }
      if (input.orcamentoId) {
        await this.garantirOrcamentoNoEscopo(tx, empresaId, escopo, input.orcamentoId);
      }
      if (input.leadId) await this.garantirLeadNoEscopo(tx, empresaId, escopo, input.leadId);

      const calendario = input.dataVencimento && !(input.concluida ?? atividade.concluida) && !input.manterDiaNaoUtil
        ? await carregarCalendarioUtil(tx, empresaId) : null;
      return tx.atividade.update({
        where: { id },
        data: {
          ...(this.limpar(this.normalizarConclusao(input)) as object),
          ...(calendario && input.dataVencimento ? { dataVencimento: calendario.ajustar(input.dataVencimento) } : {}),
          updatedBy: user.id,
        } as never,
        include: INCLUDE,
      });
    });
  }

  async remove(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const atividade = await tx.atividade.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(escopo ? { vendedorId: { in: escopo } } : {}),
        },
      });
      if (!atividade) throw new NotFoundException('Atividade não encontrada');
      return tx.atividade.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: user.id, ativo: false },
      });
    });
  }
}
