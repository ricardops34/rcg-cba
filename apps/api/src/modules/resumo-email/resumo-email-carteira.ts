import { Prisma } from '@prisma/client';
import type { TenantTx } from '../../common/prisma/prisma.service';
import {
  corteDeVenda,
  JOIN_CATEGORIA_DO_ITEM_SQL,
} from '../../common/vendas/venda-analitica';
import { clienteTambemFornecedorSql } from '../clientes/cliente-fornecedor-sql';

/**
 * Números da carteira para o resumo por e-mail: venda por mês e os sinais de
 * cada cliente (ciclo de compra, chance de compra, risco de perda).
 *
 * **Só agregados por vendedor saem daqui** — nenhum nome, documento ou
 * contato de cliente (LGPD, decisão do usuário de 03/12/2026: "nunca enviar
 * dados protegidos por e-mail"). A lista de quem são fica no sistema.
 *
 * Venda = o mesmo corte das telas de Metas e Consultas (`corteDeVenda`):
 * séries da empresa, sem comodato, só categorias acompanhadas, líquido de
 * devolução.
 */

const DIA = 86_400_000;

async function condicoesDeVenda(tx: TenantTx, empresaId: string) {
  const corte = await corteDeVenda(tx, empresaId);
  return Prisma.join([...corte.notaSql, ...corte.itemSql], ' AND ');
}

/**
 * Venda líquida por vendedor e mês, de `desde` em diante. `vendedorIds` nulo =
 * a empresa inteira (quem não tem recorte), como no Dashboard Gerencial, que
 * soma todo item com vendedor.
 */
export async function vendasPorMes(
  tx: TenantTx,
  empresaId: string,
  vendedorIds: string[] | null,
  desde: Date,
) {
  if (vendedorIds && !vendedorIds.length) return [];
  const venda = await condicoesDeVenda(tx, empresaId);
  const linhas = await tx.$queryRaw<
    { vendedorId: string; ano: number; mes: number; valor: number }[]
  >`
    SELECT i."vendedorId", i."ano", i."mes",
           SUM(i."vlrTotal" - COALESCE(i."vlrDev", 0))::float AS valor
      FROM "notas_saida_itens" i
      JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
      ${JOIN_CATEGORIA_DO_ITEM_SQL}
     WHERE i."empresaId" = ${empresaId}
       AND ${
         vendedorIds
           ? Prisma.sql`i."vendedorId" IN (${Prisma.join(vendedorIds)})`
           : Prisma.sql`i."vendedorId" IS NOT NULL`
       }
       AND i."dtEmissao" >= ${desde}::date
       AND ${venda}
     GROUP BY 1, 2, 3
  `;
  return linhas.map((l) => ({ ...l, valor: Number(l.valor) }));
}

/** O histórico de compra de um cliente nos últimos 12 meses (sem identificá-lo). */
export interface HistoricoCliente {
  /**
   * Só para a tela de Oportunidades da Carteira, que tem controle de acesso.
   * O resumo por e-mail nunca usa (LGPD).
   */
  clienteId: string;
  vendedorId: string;
  /** Dias distintos com compra. */
  compras: number;
  /** Meses distintos com compra. */
  meses: number;
  valor: number;
  primeira: Date;
  ultima: Date;
  /** Contatado (visita, atendimento, atividade concluída ou WhatsApp) na janela. */
  contatado: boolean;
}

/**
 * Clientes ativos da carteira que compraram nos últimos 12 meses, com o
 * histórico resumido e se foram contatados na janela da cobertura. O
 * critério de contato é o mesmo do Acompanhamento da equipe (cobertura).
 * Cliente que também é fornecedor não entra (13/12/2026).
 */
export async function historicoDaCarteira(
  tx: TenantTx,
  empresaId: string,
  vendedorIds: string[],
  janelaDias: number,
): Promise<HistoricoCliente[]> {
  if (!vendedorIds.length) return [];
  const venda = await condicoesDeVenda(tx, empresaId);
  const desde = new Date(Date.now() - janelaDias * DIA);
  const linhas = await tx.$queryRaw<
    {
      clienteId: string;
      vendedorId: string;
      compras: number;
      meses: number;
      valor: number;
      primeira: Date;
      ultima: Date;
      contatado: boolean;
    }[]
  >`
    WITH compras AS (
      SELECT i."clienteId",
             COUNT(DISTINCT i."dtEmissao")::int AS compras,
             COUNT(DISTINCT date_trunc('month', i."dtEmissao"))::int AS meses,
             SUM(i."vlrTotal" - COALESCE(i."vlrDev", 0))::float AS valor,
             MIN(i."dtEmissao") AS primeira,
             MAX(i."dtEmissao") AS ultima
        FROM "notas_saida_itens" i
        JOIN "notas_saida" n ON n."id" = i."notaSaidaId"
        ${JOIN_CATEGORIA_DO_ITEM_SQL}
       WHERE i."empresaId" = ${empresaId}
         AND i."clienteId" IS NOT NULL
         AND i."dtEmissao" >= CURRENT_DATE - 365
         AND ${venda}
       GROUP BY 1
    )
    SELECT c."id" AS "clienteId", c."vendedorId", co.compras, co.meses, co.valor, co.primeira, co.ultima,
           (COALESCE(c."ultimaVisita" >= ${desde}::date, false)
            OR COALESCE(c."ultimoAtendimento" >= ${desde}::date, false)
            OR EXISTS (SELECT 1 FROM "atividades" a
                        WHERE a."empresaId" = c."empresaId" AND a."clienteId" = c."id"
                          AND a."concluida" = true AND a."deletedAt" IS NULL
                          AND a."dataConclusao" >= ${desde})
            OR EXISTS (SELECT 1 FROM "whatsapp_conversas" w
                        JOIN "whatsapp_mensagens" m ON m."conversaId" = w."id"
                       WHERE w."empresaId" = c."empresaId" AND w."clienteId" = c."id"
                         AND m."direcao" = 'saida' AND m."enviadaPor" IS NOT NULL
                         AND m."criadaEm" >= ${desde})) AS contatado
      FROM "clientes" c
      JOIN compras co ON co."clienteId" = c."id"
     WHERE c."empresaId" = ${empresaId} AND c."deletedAt" IS NULL AND c."ativo" = true
       AND c."vendedorId" IN (${Prisma.join(vendedorIds)})
       AND NOT (${clienteTambemFornecedorSql(empresaId)})
  `;
  return linhas.map((l) => ({
    ...l,
    compras: Number(l.compras),
    meses: Number(l.meses),
    valor: Number(l.valor),
    primeira: new Date(l.primeira),
    ultima: new Date(l.ultima),
  }));
}

export interface SinalCliente {
  /** Cliente regular, sem atendimento na janela, que já passou do ciclo de compra. */
  oportunidade: boolean;
  /** Potencial: o valor médio de uma compra dele. */
  potencial: number;
  /** Comprava com frequência e parou há mais que o dobro do ciclo. */
  risco: boolean;
  /** Quanto ele compra por mês, em média (o que se perde). */
  valorMensal: number;
}

/**
 * O que o histórico diz de um cliente (regras do resumo de 03/12/2026):
 *
 * - **ciclo** = intervalo médio entre os dias de compra (precisa de 3+);
 * - **chance de compra**: compra com regularidade (3+ compras, ciclo de até
 *   120 dias), não foi atendido na janela e já passou do ciclo — mas ainda
 *   não do dobro, que aí é risco;
 * - **risco de perda**: comprou em 4+ meses do ano e está sem comprar há
 *   mais que o dobro do ciclo (no mínimo 45 dias).
 */
export function sinalDoCliente(
  h: HistoricoCliente,
  hoje = new Date(),
): SinalCliente {
  const diasDesde = Math.floor((hoje.getTime() - h.ultima.getTime()) / DIA);
  const ciclo = cicloDeCompra(h);
  const risco =
    h.meses >= 4 && ciclo !== null && diasDesde >= Math.max(2 * ciclo, 45);
  const regular = ciclo !== null && ciclo > 0 && ciclo <= 120;
  const oportunidade =
    !risco && regular && !h.contatado && diasDesde >= (ciclo ?? Infinity);
  return {
    oportunidade,
    potencial: h.compras ? h.valor / h.compras : 0,
    risco,
    valorMensal: h.valor / 12,
  };
}

/** Intervalo médio entre os dias de compra; nulo com menos de 3 compras. */
export function cicloDeCompra(h: HistoricoCliente): number | null {
  return h.compras >= 3
    ? (h.ultima.getTime() - h.primeira.getTime()) / DIA / (h.compras - 1)
    : null;
}

/**
 * Por que o cliente ficou fora da lista (nulo = está nela). Serve à tela
 * explicar a carteira vazia, com as mesmas contas de `sinalDoCliente`.
 */
export function motivoDeFora(
  tipo: 'chance' | 'risco',
  h: HistoricoCliente,
  janelaDias: number,
  hoje = new Date(),
): string | null {
  const s = sinalDoCliente(h, hoje);
  if (tipo === 'risco') {
    if (s.risco) return null;
    return h.meses < 4
      ? 'compraram em menos de 4 meses do último ano'
      : 'estão sem comprar há menos que o dobro do intervalo habitual';
  }
  if (s.oportunidade) return null;
  if (s.risco) return 'já estão em Risco de perda';
  const ciclo = cicloDeCompra(h);
  if (ciclo === null) return 'compraram menos de 3 vezes em 12 meses';
  if (ciclo > 120) return 'compram com intervalo maior que 120 dias';
  if (Math.floor((hoje.getTime() - h.ultima.getTime()) / DIA) < ciclo)
    return 'ainda estão dentro do intervalo habitual de compra';
  return `foram atendidos nos últimos ${janelaDias} dias`;
}

/** Por vendedor: quantos com chance de compra (e o potencial), quantos em risco (e o valor). */
export function sinaisPorVendedor(
  historico: HistoricoCliente[],
  hoje = new Date(),
) {
  const porVendedor = new Map<
    string,
    {
      oportunidades: number;
      potencial: number;
      risco: number;
      valorRisco: number;
    }
  >();
  for (const h of historico) {
    const s = sinalDoCliente(h, hoje);
    const v = porVendedor.get(h.vendedorId) ?? {
      oportunidades: 0,
      potencial: 0,
      risco: 0,
      valorRisco: 0,
    };
    if (s.oportunidade) {
      v.oportunidades++;
      v.potencial += s.potencial;
    }
    if (s.risco) {
      v.risco++;
      v.valorRisco += s.valorMensal;
    }
    porVendedor.set(h.vendedorId, v);
  }
  return porVendedor;
}
