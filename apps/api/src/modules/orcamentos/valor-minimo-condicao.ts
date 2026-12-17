import { ConflictException } from '@nestjs/common';
import type { TenantTx } from '../../common/prisma/prisma.service';

/**
 * Valor mínimo da condição de pagamento (2026-12-02).
 *
 * Salvar abaixo do mínimo continua liberado — vira advertência na tela
 * (decisão do usuário, 2026-11-19, reafirmada em 2026-12-02). O que trava é o
 * que leva o orçamento ao cliente ou o efetiva: proposta em PDF, link de
 * aprovação, efetivar no sistema e a decisão do cliente (link e portal).
 *
 * O total comparado é o mesmo que a tela, o PDF e o link mostram: subtotal
 * dos itens (`vlrTotal`) mais o acréscimo financeiro da condição.
 */
export async function orcamentoAbaixoDoMinimo(
  tx: TenantTx,
  orcamentoId: string,
): Promise<{ total: number; minimo: number } | null> {
  const orc = await tx.orcamento.findUnique({
    where: { id: orcamentoId },
    select: {
      vlrTotal: true,
      condicaoPagamento: {
        select: { valorMinimo: true, acrescimoFinanceiro: true },
      },
    },
  });
  const minimo = orc?.condicaoPagamento?.valorMinimo;
  if (!orc || !minimo) return null;
  const perc = orc.condicaoPagamento?.acrescimoFinanceiro || 0;
  const acrescimo = perc
    ? Math.round(orc.vlrTotal * (perc / 100) * 100) / 100
    : 0;
  const total = Math.round((orc.vlrTotal + acrescimo) * 100) / 100;
  return total < minimo ? { total, minimo } : null;
}

const moeda = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Recusa a ação quando o total está abaixo do mínimo da condição. */
export async function garantirValorMinimoCondicao(
  tx: TenantTx,
  orcamentoId: string,
  acao: string,
): Promise<void> {
  const abaixo = await orcamentoAbaixoDoMinimo(tx, orcamentoId);
  if (abaixo) {
    throw new ConflictException(
      `Total do orçamento (${moeda(abaixo.total)}) abaixo do valor mínimo da ` +
        `condição de pagamento (${moeda(abaixo.minimo)}) — ${acao}`,
    );
  }
}

/**
 * Condição de pagamento obrigatória para sair da plataforma (2026-12-17).
 *
 * Sem ela o pedido era recusado pelo ERP ("campo obrigatório não preenchido")
 * quando o cadastro do cliente também não tinha condição. Salvar rascunho sem
 * condição continua liberado; efetivar e mandar o cliente aprovar, não.
 */
export async function orcamentoSemCondicao(
  tx: TenantTx,
  orcamentoId: string,
): Promise<boolean> {
  const orc = await tx.orcamento.findUnique({
    where: { id: orcamentoId },
    select: { condicaoPagamento: { select: { id: true } } },
  });
  return !orc?.condicaoPagamento;
}

/** Recusa a ação quando o orçamento não tem condição de pagamento. */
export async function garantirCondicaoInformada(
  tx: TenantTx,
  orcamentoId: string,
  acao: string,
): Promise<void> {
  if (await orcamentoSemCondicao(tx, orcamentoId)) {
    throw new ConflictException(
      `Informe a condição de pagamento do orçamento — ${acao}`,
    );
  }
}
