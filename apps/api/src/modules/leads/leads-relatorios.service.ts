import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  LEAD_ETAPAS,
  type LeadEtapa,
  type LeadOrigem,
  type LeadRelatorio,
  type LeadRelatorioQuery,
  type LeadRelatorioVendedor,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  resolverEscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import { LeadsService } from './leads.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

const HORA = 3_600_000;

function offsetLocal(d: Date) {
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: HORARIO_TIMEZONE,
      timeZoneName: 'longOffset',
    })
      .formatToParts(d)
      .find((p) => p.type === 'timeZoneName')
      ?.value.replace('GMT', '') || 'Z'
  );
}

/** Meia-noite local de "AAAA-MM-DD". */
function inicioDoDiaLocal(ymd: string) {
  const aprox = new Date(`${ymd}T12:00:00Z`);
  return new Date(`${ymd}T00:00:00${offsetLocal(aprox)}`);
}

const mesLocal = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: HORARIO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
  }).format(d);

const media = (xs: number[]) =>
  xs.length
    ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10
    : null;

/** O motivo do descarte: o campo novo, ou o texto depois de ": " nos antigos. */
function motivoDoEvento(e: {
  descricao: string | null;
  detalhe: Prisma.JsonValue;
}) {
  const d = e.detalhe as Record<string, unknown> | null;
  if (d && typeof d.motivo === 'string') return d.motivo;
  if (d && typeof d.mescladoEmId === 'string') return 'Duplicado (mesclado)';
  const i = e.descricao?.indexOf(': ') ?? -1;
  return i >= 0 ? e.descricao!.slice(i + 2) : 'Sem motivo informado';
}

const FAIXAS: { faixa: string; ate: number }[] = [
  { faixa: 'Até 1 hora', ate: 1 },
  { faixa: '1 hora a 1 dia', ate: 24 },
  { faixa: '1 a 3 dias', ate: 72 },
  { faixa: 'Mais de 3 dias', ate: Infinity },
];

/**
 * Relatórios gerenciais de leads (Fase 4 de
 * docs/planos/2026-12-03-trabalhar-o-lead.md). Só supervisores e gerentes
 * (decisão do usuário, 03/12/2026): além da rotina `leads-relatorios`, a API
 * exige que quem pede **distribua** — vendedor sem equipe não acessa, nem com
 * a permissão dada por engano. O recorte é a equipe (hierarquia) mais a fila.
 *
 * "Safra" = leads que entraram no período; o funil, a origem, a velocidade e
 * os orçamentos são dela. O que é "no período" (contatos, conversões,
 * descartes, trocas de etapa) conta o que aconteceu entre as datas.
 */
@Injectable()
export class LeadsRelatoriosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leads: LeadsService,
  ) {}

  async relatorio(
    empresaId: string,
    user: AuthenticatedUser,
    q: LeadRelatorioQuery,
  ): Promise<LeadRelatorio> {
    const de = inicioDoDiaLocal(q.de);
    const ateExclusivo = new Date(
      inicioDoDiaLocal(q.ate).getTime() + 24 * HORA,
    );
    if (ateExclusivo <= de)
      throw new BadRequestException('A data final é anterior à inicial.');
    if (ateExclusivo.getTime() - de.getTime() > 400 * 24 * HORA)
      throw new BadRequestException('Período de no máximo 13 meses.');
    const agora = new Date();

    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const escopo = await resolverEscopoVendedores(tx, empresaId, user);
        if (!(await this.leads.distribui(tx, empresaId, user, escopo)))
          throw new ForbiddenException(
            'Relatórios de leads são da supervisão e da gerência.',
          );
        const pedidos = vendedoresDoFiltro(q);
        if (
          pedidos &&
          escopo !== null &&
          pedidos.some((id) => !escopo.includes(id))
        )
          throw new ForbiddenException('Vendedor fora da sua equipe.');

        // Equipe (com nome) e o recorte dos leads: a equipe mais a fila.
        const vendedores = await tx.vendedor.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ...(pedidos
              ? { id: { in: pedidos } }
              : escopo !== null
                ? { id: { in: escopo } }
                : {}),
          },
          select: { id: true, nome: true, nomeReduzido: true },
          orderBy: { nome: 'asc' },
        });
        const ids = vendedores.map((v) => v.id);
        const recorte: Prisma.LeadWhereInput = {
          empresaId,
          mescladoEmId: null,
          ...(q.origem ? { origem: q.origem } : {}),
          ...(pedidos
            ? { vendedorId: { in: pedidos } }
            : escopo !== null
              ? { OR: [{ vendedorId: { in: ids } }, { vendedorId: null }] }
              : {}),
        };
        const noPeriodo = { gte: de, lt: ateExclusivo };

        const [safra, abertos, eventos, distribuicoes] = await Promise.all([
          tx.lead.findMany({
            where: { ...recorte, createdAt: noPeriodo },
            select: {
              id: true,
              origem: true,
              situacao: true,
              etapa: true,
              vendedorId: true,
              municipio: true,
              uf: true,
              createdAt: true,
              primeiroAtendimentoEm: true,
              distribuicoes: {
                where: { paraVendedorId: { not: null } },
                orderBy: { createdAt: 'asc' },
                take: 1,
                select: { createdAt: true },
              },
            },
          }),
          tx.lead.findMany({
            where: { ...recorte, situacao: { in: ['novo', 'em_atendimento'] } },
            select: {
              vendedorId: true,
              proximoPassoEm: true,
              createdAt: true,
            },
          }),
          tx.leadEvento.findMany({
            where: {
              empresaId,
              createdAt: noPeriodo,
              tipo: {
                in: [
                  'contato',
                  'assumido',
                  'descartado',
                  'convertido',
                  'etapa',
                ],
              },
              lead: recorte,
            },
            select: {
              tipo: true,
              vendedorId: true,
              leadId: true,
              descricao: true,
              detalhe: true,
            },
          }),
          tx.leadDistribuicao.findMany({
            where: {
              empresaId,
              createdAt: noPeriodo,
              paraVendedorId: { in: ids },
            },
            select: {
              paraVendedorId: true,
              createdAt: true,
              lead: {
                select: { assumidoEm: true, vendedorId: true },
              },
            },
          }),
        ]);

        // Primeiro contato no período: entrega → 1º atendimento, por vendedor.
        const primeiros = await tx.lead.findMany({
          where: {
            ...recorte,
            vendedorId: { in: ids },
            primeiroAtendimentoEm: noPeriodo,
          },
          select: {
            vendedorId: true,
            primeiroAtendimentoEm: true,
            createdAt: true,
            distribuicoes: {
              where: { paraVendedorId: { not: null } },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { createdAt: true },
            },
          },
        });

        const ev = (tipo: string) => eventos.filter((e) => e.tipo === tipo);
        const leadsConvertidosNoPeriodo = new Set(
          ev('convertido').map((e) => e.leadId),
        );
        const leadsDescartadosNoPeriodo = new Set(
          ev('descartado').map((e) => e.leadId),
        );

        // ------------------------------------------------- por vendedor
        const porVendedor: LeadRelatorioVendedor[] = vendedores.map((v) => {
          const dist = distribuicoes.filter((d) => d.paraVendedorId === v.id);
          const prim = primeiros.filter((p) => p.vendedorId === v.id);
          const meusAbertos = abertos.filter((a) => a.vendedorId === v.id);
          const conta = (tipo: string) =>
            new Set(
              ev(tipo)
                .filter((e) => e.vendedorId === v.id)
                .map((e) => e.leadId),
            ).size;
          return {
            vendedorId: v.id,
            nome: v.nomeReduzido || v.nome,
            recebidos: dist.length,
            assumidos: conta('assumido'),
            horasAteAssumir: media(
              dist
                .filter(
                  (d) =>
                    d.lead.vendedorId === v.id &&
                    d.lead.assumidoEm &&
                    d.lead.assumidoEm >= d.createdAt,
                )
                .map(
                  (d) =>
                    (d.lead.assumidoEm!.getTime() - d.createdAt.getTime()) /
                    HORA,
                ),
            ),
            horasAtePrimeiroContato: media(
              prim.map((p) => {
                const desde = p.distribuicoes[0]?.createdAt ?? p.createdAt;
                return Math.max(
                  0,
                  (p.primeiroAtendimentoEm!.getTime() - desde.getTime()) / HORA,
                );
              }),
            ),
            contatos: ev('contato').filter((e) => e.vendedorId === v.id).length,
            convertidos: conta('convertido'),
            descartados: conta('descartado'),
            abertos: meusAbertos.length,
            atrasados: meusAbertos.filter(
              (a) => a.proximoPassoEm && a.proximoPassoEm < agora,
            ).length,
            semPasso: meusAbertos.filter((a) => !a.proximoPassoEm).length,
          };
        });

        // --------------------------------------------------------- fila
        const fila = pedidos ? [] : abertos.filter((a) => !a.vendedorId);
        const maisAntigo = fila.reduce<Date | null>(
          (m, a) => (!m || a.createdAt < m ? a.createdAt : m),
          null,
        );

        // --------------------------------------------- funil da safra
        const etapasDaSafra = await tx.leadEvento.findMany({
          where: {
            empresaId,
            tipo: 'etapa',
            leadId: { in: safra.map((l) => l.id) },
          },
          select: { leadId: true, detalhe: true },
        });
        const maiorEtapa = new Map<string, number>();
        for (const l of safra)
          maiorEtapa.set(l.id, LEAD_ETAPAS.indexOf(l.etapa));
        for (const e of etapasDaSafra) {
          const para = (e.detalhe as { para?: LeadEtapa } | null)?.para;
          const i = para ? LEAD_ETAPAS.indexOf(para) : -1;
          if (i > (maiorEtapa.get(e.leadId) ?? 0)) maiorEtapa.set(e.leadId, i);
        }
        const funil: LeadRelatorio['funil'] = [
          ...LEAD_ETAPAS.map((etapa, i) => ({
            etapa,
            total: safra.filter(
              (l) =>
                (maiorEtapa.get(l.id) ?? 0) >= i || l.situacao === 'convertido',
            ).length,
          })),
          {
            etapa: 'convertido' as const,
            total: safra.filter((l) => l.situacao === 'convertido').length,
          },
        ];

        // ------------------------------------------- tempo por etapa
        const porEtapa = new Map<LeadEtapa, number[]>();
        for (const e of ev('etapa')) {
          const d = e.detalhe as {
            de?: LeadEtapa;
            msNaAnterior?: number;
          } | null;
          if (!d?.de || typeof d.msNaAnterior !== 'number') continue;
          porEtapa.set(d.de, [
            ...(porEtapa.get(d.de) ?? []),
            d.msNaAnterior / HORA,
          ]);
        }
        const tempoPorEtapa = LEAD_ETAPAS.filter((e) => porEtapa.has(e)).map(
          (etapa) => ({
            etapa,
            horasMedia: media(porEtapa.get(etapa)!) ?? 0,
            trocas: porEtapa.get(etapa)!.length,
          }),
        );

        // ------------------------------------------------- por origem
        const origens: LeadOrigem[] = ['whatsapp', 'receita', 'manual'];
        const porOrigem = origens
          .map((origem) => {
            const ls = safra.filter((l) => l.origem === origem);
            return {
              origem,
              criados: ls.length,
              convertidos: ls.filter((l) => l.situacao === 'convertido').length,
              descartados: ls.filter((l) => l.situacao === 'descartado').length,
            };
          })
          .filter((o) => o.criados > 0);

        // ---------------------------------------------- motivos de perda
        const motivos = new Map<string, number>();
        for (const e of ev('descartado')) {
          const m = motivoDoEvento(e);
          motivos.set(m, (motivos.get(m) ?? 0) + 1);
        }
        const motivosPerda = [...motivos]
          .map(([motivo, total]) => ({ motivo, total }))
          .sort((a, b) => b.total - a.total);

        // ------------------------------------ velocidade × conversão
        const faixas = new Map(
          [...FAIXAS.map((f) => f.faixa), 'Sem contato ainda'].map((f) => [
            f,
            { total: 0, convertidos: 0 },
          ]),
        );
        for (const l of safra) {
          const entrega = l.distribuicoes[0]?.createdAt;
          if (!entrega && !l.vendedorId) continue;
          const desde = entrega ?? l.createdAt;
          const faixa = l.primeiroAtendimentoEm
            ? FAIXAS.find(
                (f) =>
                  (l.primeiroAtendimentoEm!.getTime() - desde.getTime()) /
                    HORA <=
                  f.ate,
              )!.faixa
            : 'Sem contato ainda';
          const g = faixas.get(faixa)!;
          g.total++;
          if (l.situacao === 'convertido') g.convertidos++;
        }
        const velocidade = [...faixas].map(([faixa, g]) => ({ faixa, ...g }));

        // ------------------------------------------------ por município
        const municipios = new Map<
          string,
          { criados: number; convertidos: number }
        >();
        for (const l of safra) {
          if (!l.municipio) continue;
          const k = l.uf ? `${l.municipio} - ${l.uf}` : l.municipio;
          const g = municipios.get(k) ?? { criados: 0, convertidos: 0 };
          g.criados++;
          if (l.situacao === 'convertido') g.convertidos++;
          municipios.set(k, g);
        }
        const porMunicipio = [...municipios]
          .map(([municipio, g]) => ({ municipio, ...g }))
          .sort((a, b) => b.criados - a.criados)
          .slice(0, 15);

        // ----------------------------------------- evolução (12 meses)
        const inicio12 = new Date(agora.getTime() - 366 * 24 * HORA);
        const [criados12, convertidos12] = await Promise.all([
          tx.lead.findMany({
            where: { ...recorte, createdAt: { gte: inicio12 } },
            select: { createdAt: true },
          }),
          tx.lead.findMany({
            where: { ...recorte, convertidoEm: { gte: inicio12 } },
            select: { convertidoEm: true },
          }),
        ]);
        const meses: string[] = [];
        for (let i = 11; i >= 0; i--) {
          const d = new Date(agora);
          d.setUTCDate(15);
          d.setUTCMonth(d.getUTCMonth() - i);
          meses.push(mesLocal(d));
        }
        const evolucao = meses.map((mes) => ({
          mes,
          criados: criados12.filter((l) => mesLocal(l.createdAt) === mes)
            .length,
          convertidos: convertidos12.filter(
            (l) => mesLocal(l.convertidoEm!) === mes,
          ).length,
        }));

        // ---------------------------------------------------- orçamentos
        const orcs = safra.length
          ? await tx.orcamento.findMany({
              where: {
                empresaId,
                deletedAt: null,
                leadId: { in: safra.map((l) => l.id) },
              },
              select: { status: true, vlrTotal: true },
            })
          : [];
        const aprovados = orcs.filter((o) => o.status === 'aprovado');

        return {
          periodo: { de: q.de, ate: q.ate },
          resumo: {
            criados: safra.length,
            convertidosDaSafra: safra.filter((l) => l.situacao === 'convertido')
              .length,
            descartadosDaSafra: safra.filter((l) => l.situacao === 'descartado')
              .length,
            convertidosNoPeriodo: leadsConvertidosNoPeriodo.size,
            descartadosNoPeriodo: leadsDescartadosNoPeriodo.size,
            contatosNoPeriodo: ev('contato').length,
          },
          fila: {
            total: fila.length,
            horasMedia: media(
              fila.map((a) => (agora.getTime() - a.createdAt.getTime()) / HORA),
            ),
            maisAntigoEm: maisAntigo?.toISOString() ?? null,
          },
          porVendedor,
          funil,
          tempoPorEtapa,
          porOrigem,
          motivosPerda,
          velocidade,
          porMunicipio,
          evolucao,
          orcamentos: {
            total: orcs.length,
            aprovados: aprovados.length,
            valorAprovado:
              Math.round(aprovados.reduce((s, o) => s + o.vlrTotal, 0) * 100) /
              100,
          },
        };
      },
      { timeout: 60_000 },
    );
  }
}
