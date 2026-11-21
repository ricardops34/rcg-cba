import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import { registrarNotificacao } from '../notificacoes/registrar-notificacao';
import { GeocodificacaoService } from '../geocodificacao/geocodificacao.service';
import type { LeadAtualizar, LeadQuery } from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

const CAMPOS_ENDERECO_LEAD = [
  'endereco',
  'bairro',
  'municipio',
  'uf',
  'cep',
  'latitude',
  'longitude',
] as const;

/**
 * Leads captados pela IA no número institucional.
 *
 * Quem capta é o bot; quem distribui é a supervisão. Este serviço é o lado da
 * distribuição — a captação está em `WhatsappTriagemService.registrarLead`.
 */
@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeocodificacaoService,
  ) {}

  /**
   * O recorte aqui é **diferente** do resto do sistema, e de propósito.
   *
   * Lead não tem carteira: ele é anterior ao cliente. Quem tem equipe vê a fila
   * inteira, porque distribuir é o trabalho dele; quem não tem vê só o que lhe
   * foi entregue. Aplicar o escopo de carteira esconderia da supervisão
   * justamente os leads sem dono, que são todos os que importam.
   */
  async listar(empresaId: string, user: AuthenticatedUser, query: LeadQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const distribui = await this.distribui(tx, empresaId, user, escopo);

      const where = {
        empresaId,
        ...(query.situacao ? { situacao: query.situacao } : {}),
        ...(query.temperatura ? { temperatura: query.temperatura } : {}),
        ...(query.origem ? { origem: query.origem } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  nome: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  empresaInformada: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  interesse: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  razaoSocial: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  nomeFantasia: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                // CNPJ: busca pelos dígitos, a partir de 4 (com pontuação ou não).
                ...(query.search.replace(/\D/g, '').length >= 4
                  ? [{ cnpj: { contains: query.search.replace(/\D/g, '') } }]
                  : []),
              ],
            }
          : {}),
        ...(distribui ? {} : { vendedorId: { in: escopo ?? [] } }),
      };

      const [linhas, total] = await Promise.all([
        tx.lead.findMany({
          where,
          // O retorno bruto da Receita fica fora da listagem (é grande); o
          // CNAE principal vem junto para a tela.
          omit: { dadosReceita: true },
          include: {
            cnaes: {
              where: { principal: true },
              select: { codigo: true, descricao: true },
              take: 1,
            },
          },
          ...paginationToSkipTake(query),
          // Quente primeiro, e dentro de cada temperatura o mais antigo antes:
          // lead esfria esperando, e o que está há mais tempo na fila é o que
          // corre mais risco.
          orderBy: [{ temperatura: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.lead.count({ where }),
      ]);

      const vendedorIds = [
        ...new Set(
          linhas.map((l) => l.vendedorId).filter((v): v is string => !!v),
        ),
      ];
      const vendedores = vendedorIds.length
        ? await tx.vendedor.findMany({
            where: { empresaId, id: { in: vendedorIds } },
            select: { id: true, nome: true },
          })
        : [];
      const nomePorId = new Map(vendedores.map((v) => [v.id, v.nome]));

      const data = linhas.map(({ cnaes, ...l }) => ({
        ...l,
        capitalSocial:
          l.capitalSocial === null ? null : Number(l.capitalSocial),
        cnaePrincipal: cnaes[0] ?? null,
        vendedorNome: l.vendedorId
          ? (nomePorId.get(l.vendedorId) ?? null)
          : null,
      }));
      return buildPaginatedResult(data, total, query);
    });
  }

  /**
   * Quem tem gente abaixo distribui; quem não tem, recebe.
   *
   * `escopo === null` é "sem restrição de carteira" — Administrador, Diretor, ou
   * quem não tem cadastro de vendedor. Todos esses distribuem.
   */
  private async distribui(
    tx: Parameters<typeof registrarNotificacao>[0],
    empresaId: string,
    user: AuthenticatedUser,
    escopo: string[] | null,
  ) {
    if (escopo === null) return true;
    const vendedor = await tx.vendedor.findFirst({
      where: { usuarioId: user.id, empresaId, deletedAt: null },
      select: { id: true },
    });
    if (!vendedor) return true;
    const abaixo = await tx.vendedor.count({
      where: { empresaId, superiorId: vendedor.id, deletedAt: null },
    });
    return abaixo > 0;
  }

  async atualizar(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: LeadAtualizar,
  ) {
    // Coordenadas pelo Google, antes da transação (a consulta é HTTP): mesma
    // regra do cliente — endereço mudou, ou está sem coordenada e ainda não
    // foi consultado; coordenada digitada vence.
    const antes = await this.prisma.withTenant(empresaId, (tx) =>
      tx.lead.findFirst({ where: { id, empresaId } }),
    );
    if (!antes) throw new NotFoundException('Lead não encontrado');
    const geo = await this.geo.aoSalvar(empresaId, antes, input);

    return this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await tx.lead.findFirst({ where: { id, empresaId } });
      if (!lead) throw new NotFoundException('Lead não encontrado');

      // Endereço e coordenadas: só o que veio no PATCH.
      const endereco = Object.fromEntries(
        CAMPOS_ENDERECO_LEAD.filter((c) => input[c] !== undefined).map((c) => [
          c,
          typeof input[c] === 'string' ? input[c].trim() || null : input[c],
        ]),
      );

      const direcionou =
        input.vendedorId !== undefined && input.vendedorId !== lead.vendedorId;

      const atualizado = await tx.lead.update({
        where: { id },
        data: {
          ...endereco,
          ...(geo.coordenadas ?? {}),
          ...(geo.consultou ? { coordenadasConsultadasEm: new Date() } : {}),
          // Coordenada do imóvel (achada pelo endereço ou o pin posto à mão)
          // substitui a aproximada do bairro.
          ...(geo.coordenadas || input.latitude !== undefined
            ? { coordenadaAproximada: false }
            : {}),
          ...(input.situacao !== undefined ? { situacao: input.situacao } : {}),
          ...(input.observacao !== undefined
            ? { observacao: input.observacao }
            : {}),
          ...(input.vendedorId !== undefined
            ? {
                vendedorId: input.vendedorId,
                // Quem assumiu e quando só fazem sentido com dono: devolver o
                // lead à fila limpa os dois, senão o histórico afirma que
                // alguém está cuidando de algo que voltou para ninguém.
                assumidoPor: input.vendedorId ? user.id : null,
                assumidoEm: input.vendedorId ? new Date() : null,
                // A situação acompanha o dono, mas só quando quem chamou não
                // disse qual quer: `situacao` explícita no mesmo PATCH sempre
                // ganha (é como se descarta um lead e se tira o dono de uma
                // vez só).
                //
                // Entregar a alguém tira o lead da fila automaticamente —
                // exigir um segundo passo faria a fila mostrar como "novo" o
                // que já tem dono. E devolver à fila desfaz isso: verificado em
                // dev (2026-09-05), sem esta segunda linha o lead ficava sem
                // dono e ainda "em atendimento", ou seja, fora da aba padrão da
                // tela e sem ninguém cuidando dele.
                ...(input.situacao === undefined &&
                input.vendedorId &&
                lead.situacao === 'novo'
                  ? { situacao: 'em_atendimento' as const }
                  : {}),
                ...(input.situacao === undefined &&
                input.vendedorId === null &&
                lead.situacao === 'em_atendimento'
                  ? { situacao: 'novo' as const }
                  : {}),
              }
            : {}),
        },
      });

      if (direcionou && input.vendedorId) {
        await this.avisarVendedor(tx, empresaId, user, atualizado);
      }

      return atualizado;
    });
  }

  /** O vendedor precisa saber que recebeu — senão o lead espera na tela dele. */
  private async avisarVendedor(
    tx: Parameters<typeof registrarNotificacao>[0],
    empresaId: string,
    user: AuthenticatedUser,
    lead: {
      id: string;
      vendedorId: string | null;
      nome: string | null;
      empresaInformada: string | null;
      nomeFantasia: string | null;
      razaoSocial: string | null;
      telefone: string | null;
      interesse: string | null;
    },
  ) {
    if (!lead.vendedorId) return;
    const vendedor = await tx.vendedor.findFirst({
      where: { id: lead.vendedorId, empresaId },
      select: { usuarioId: true },
    });
    if (!vendedor?.usuarioId) return;

    await registrarNotificacao(tx, {
      empresaId,
      usuarioId: vendedor.usuarioId,
      autorUsuarioId: user.id,
      tipo: 'lead_novo',
      titulo: `Lead para você: ${lead.empresaInformada ?? lead.nomeFantasia ?? lead.razaoSocial ?? lead.nome ?? lead.telefone ?? 'sem nome'}`,
      descricao: lead.interesse ?? 'Prospecção na base da Receita',
      rota: `/comercial/leads?lead=${lead.id}`,
      referenciaId: lead.id,
    });
  }
}
