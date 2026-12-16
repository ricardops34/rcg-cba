import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  ENTREGA_EM_ABERTO,
  type EntregaLinha,
  type EntregaTransportadora,
  type EntregasQuery,
  type EntregasResultado,
  type EventoEntrega,
  type SituacaoEntrega,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  combinarFiltroVendedor,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ParametrosService } from '../parametros/parametros.service';
import {
  chaveTransportadora,
  ultimoAndamento,
  diasEntre,
  prazoHistorico,
  ratearFrete,
  resumirTransportadoras,
  situarEntrega,
} from './entregas-calculo';
import { fornecedoresPorDocumento } from './transportadoras.service';

/** Quanto do passado forma o prazo histórico de cada transportadora. */
const DIAS_HISTORICO = 180;
/** Só o que vai por transportadora: sem carro próprio nem retirada (usuário, 15/12/2026). */
const POR_TRANSPORTADORA: SituacaoEntrega[] = [
  ...ENTREGA_EM_ABERTO,
  'entregue',
];

const dia = (d: Date) => d.toISOString().slice(0, 10);

@Injectable()
export class EntregasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * As entregas do período e o resumo por transportadora. Mesmo escopo das
   * Notas de Saída: cada um vê as notas dos clientes da sua carteira. O valor
   * do frete só vai a quem já o vê na Central de Notas.
   */
  consultar(
    empresaId: string,
    user: AuthenticatedUser,
    query: EntregasQuery,
    agora = new Date(),
  ): Promise<EntregasResultado> {
    return this.levantar(empresaId, query, agora, {
      mostraFrete:
        user.isAdmin || user.permissoes.includes('central-notas.visualizar'),
      escopo: (tx) => resolverEscopoVendedores(tx, empresaId, user),
    });
  }

  /** Todas as carteiras, sem o frete: para rotina automática, sem usuário. */
  consultarEmpresa(
    empresaId: string,
    query: EntregasQuery,
    agora = new Date(),
  ): Promise<EntregasResultado> {
    return this.levantar(empresaId, query, agora, {
      mostraFrete: false,
      escopo: () => Promise.resolve(null),
    });
  }

  private async levantar(
    empresaId: string,
    query: EntregasQuery,
    agora: Date,
    acesso: {
      mostraFrete: boolean;
      /** `null` = todas as carteiras. */
      escopo: (
        tx: Prisma.TransactionClient,
      ) => ReturnType<typeof resolverEscopoVendedores>;
    },
  ): Promise<EntregasResultado> {
    const { mostraFrete } = acesso;
    const hoje = new Intl.DateTimeFormat('en-CA', {
      timeZone: HORARIO_TIMEZONE,
    }).format(agora);
    const rastreioAtivo = await this.parametros.obterBoolean(
      empresaId,
      'RASTREIO_ENTREGA_ATIVO',
      false,
    );

    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await acesso.escopo(tx);
      const notas = await tx.notaSaida.findMany({
        where: {
          empresaId,
          deletedAt: null,
          ativo: true,
          entregaSituacao: { in: POR_TRANSPORTADORA },
          dtEmissao: {
            gte: new Date(`${query.de}T00:00:00Z`),
            lte: new Date(`${query.ate}T00:00:00Z`),
          },
          OR: [{ situacaoNfe: null }, { situacaoNfe: 'autorizada' }],
          cliente: combinarFiltroVendedor(escopo, vendedoresDoFiltro(query)),
        },
        select: {
          id: true,
          numero: true,
          serie: true,
          dtEmissao: true,
          chaveNfe: true,
          vlrBruto: true,
          transportadoraNome: true,
          transportadoraDocumento: true,
          entregaSituacao: true,
          entregueEm: true,
          entregaEventos: true,
          cliente: {
            select: {
              id: true,
              codigoErp: true,
              razaoSocial: true,
              municipio: true,
              uf: true,
            },
          },
          vendedor: { select: { nome: true, nomeReduzido: true } },
        },
        orderBy: [{ dtEmissao: 'desc' }, { numero: 'desc' }],
      });

      // Prazo: o do cadastro ou o histórico da empresa inteira — a carteira de
      // quem consulta não muda o desempenho da transportadora.
      const entregues = await tx.notaSaida.findMany({
        where: {
          empresaId,
          deletedAt: null,
          entregaSituacao: 'entregue',
          entregueEm: { not: null },
          dtEmissao: {
            gte: new Date(Date.parse(hoje) - DIAS_HISTORICO * 86_400_000),
          },
        },
        select: {
          dtEmissao: true,
          entregueEm: true,
          transportadoraNome: true,
          transportadoraDocumento: true,
        },
      });
      const historico = new Map<string, number[]>();
      for (const e of entregues) {
        const k = chaveTransportadora(
          e.transportadoraDocumento,
          e.transportadoraNome,
        );
        const d = diasEntre(dia(e.dtEmissao!), dia(e.entregueEm!));
        historico.set(k, [...(historico.get(k) ?? []), d]);
      }

      const cadastro = await tx.transportadora.findMany({
        where: { empresaId, deletedAt: null },
        select: { id: true, nome: true, cnpjCpf: true, prazoEntregaDias: true },
        orderBy: [{ ativo: 'desc' }, { createdAt: 'asc' }],
      });
      const porChave = new Map<string, (typeof cadastro)[number]>();
      // Pelo CNPJ e também pelo nome: a nota antiga pode vir sem o documento.
      for (const t of cadastro)
        for (const k of [
          chaveTransportadora(t.cnpjCpf, t.nome),
          chaveTransportadora(null, t.nome),
        ])
          if (!porChave.has(k)) porChave.set(k, t);

      const forn = await fornecedoresPorDocumento(
        tx,
        empresaId,
        notas.map((n) => n.transportadoraDocumento),
      );
      const dados = new Map<
        string,
        Pick<
          EntregaTransportadora,
          | 'nome'
          | 'documento'
          | 'transportadoraId'
          | 'fornecedor'
          | 'prazoDias'
          | 'prazoOrigem'
        >
      >();
      for (const n of notas) {
        const k = chaveTransportadora(
          n.transportadoraDocumento,
          n.transportadoraNome,
        );
        if (dados.has(k)) continue;
        const t = porChave.get(k);
        const doHistorico = prazoHistorico(historico.get(k) ?? []);
        const documento =
          n.transportadoraDocumento?.replace(/\D/g, '') || t?.cnpjCpf || null;
        dados.set(k, {
          nome: t?.nome ?? n.transportadoraNome ?? 'Sem nome',
          documento,
          transportadoraId: t?.id ?? null,
          fornecedor: forn.get(documento ?? '') ?? null,
          prazoDias: t?.prazoEntregaDias ?? doHistorico,
          prazoOrigem: t?.prazoEntregaDias
            ? 'cadastro'
            : doHistorico
              ? 'historico'
              : null,
        });
      }

      const chaves = notas
        .map((n) => n.chaveNfe)
        .filter((c): c is string => !!c);
      const ctes = chaves.length
        ? await tx.documentoRecebido.findMany({
            where: {
              empresaId,
              deletedAt: null,
              modelo: '57',
              documentosReferenciados: { hasSome: chaves },
              OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
            },
            select: {
              chave: true,
              numero: true,
              dtEmissao: true,
              valorTotal: true,
              documentosReferenciados: true,
              destinatarioDocumento: true,
            },
            orderBy: [{ dtEmissao: 'asc' }, { numero: 'asc' }],
          })
        : [];
      const doCte = new Map<string, typeof ctes>();
      for (const c of ctes)
        for (const k of new Set(c.documentosReferenciados))
          doCte.set(k, [...(doCte.get(k) ?? []), c]);

      let frete = new Map<string, number>();
      if (mostraFrete && ctes.length) {
        // CT-e de frete contratado pelo cliente também chega, e não é custo
        // da empresa (mesma regra de Administrativo > Fretes).
        const { cnpj } = await tx.empresa.findUniqueOrThrow({
          where: { id: empresaId },
          select: { cnpj: true },
        });
        const raiz = cnpj.replace(/\D/g, '').slice(0, 8);
        const pagos = ctes.filter(
          (c) => c.destinatarioDocumento?.startsWith(raiz) ?? true,
        );
        // As outras notas do CT-e entram no rateio mesmo fora do período.
        const valores = await tx.notaSaida.findMany({
          where: {
            empresaId,
            deletedAt: null,
            chaveNfe: { in: ctes.flatMap((c) => c.documentosReferenciados) },
          },
          select: { chaveNfe: true, vlrBruto: true },
        });
        frete = ratearFrete(
          pagos.map((c) => ({
            valorTotal: c.valorTotal,
            chaves: c.documentosReferenciados,
          })),
          new Map(valores.map((v) => [v.chaveNfe!, v.vlrBruto])),
        );
      }

      const linhas = notas.map((n): EntregaLinha => {
        const k = chaveTransportadora(
          n.transportadoraDocumento,
          n.transportadoraNome,
        );
        const t = dados.get(k)!;
        const meus = doCte.get(n.chaveNfe ?? '') ?? [];
        const dtEmissao = dia(n.dtEmissao!);
        const situacao = n.entregaSituacao as SituacaoEntrega;
        const entregueEm = n.entregueEm ? dia(n.entregueEm) : null;
        return {
          notaId: n.id,
          numero: n.numero,
          serie: n.serie,
          dtEmissao,
          cliente: n.cliente && {
            id: n.cliente.id,
            codigoErp: n.cliente.codigoErp,
            razaoSocial: n.cliente.razaoSocial,
          },
          municipio: n.cliente?.municipio ?? null,
          uf: n.cliente?.uf ?? null,
          vendedorNome: n.vendedor?.nomeReduzido || n.vendedor?.nome || null,
          transportadoraChave: k,
          transportadoraNome: t.nome,
          ctes: meus.map((c) => c.numero ?? c.chave),
          situacao,
          entregueEm,
          andamento: ultimoAndamento(
            (n.entregaEventos ?? []) as unknown as EventoEntrega[],
          ),
          prazoDias: t.prazoDias,
          vlrNota: n.vlrBruto,
          vlrFrete: frete.get(n.chaveNfe ?? '') ?? null,
          ...situarEntrega({
            dtEmissao,
            situacao,
            entregueEm,
            eventos: (n.entregaEventos ?? []) as unknown as EventoEntrega[],
            ctes: meus.flatMap((c) => (c.dtEmissao ? dia(c.dtEmissao) : [])),
            prazoDias: t.prazoDias,
            hoje,
          }),
        };
      });
      return {
        linhas,
        transportadoras: resumirTransportadoras(linhas, dados),
        rastreioAtivo,
        mostraFrete,
      };
    });
  }
}
