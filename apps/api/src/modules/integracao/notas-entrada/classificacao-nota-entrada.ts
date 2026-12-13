import type { TenantTx } from '../../../common/prisma/prisma.service';

export type ClassificacaoNotaEntrada = 'classificada' | 'pre_nota';

/**
 * Classificação da nota de entrada no ERP (Central de Notas, fase 4).
 *
 * Pela TES dos itens, e não pelos códigos do F1_STATUS: a pré-nota (MATA140)
 * é a nota gravada sem TES, e classificar (MATA103) é justamente dar TES a
 * cada item. O `statusErp` só diz se a integração já manda a informação —
 * null é integração antiga, e aí a plataforma não afirma nada.
 */
export function classificacaoDe(
  statusErp: string | null,
  itensAtivos: { tes: string | null }[],
): ClassificacaoNotaEntrada | null {
  if (statusErp === null || itensAtivos.length === 0) return null;
  return itensAtivos.every((i) => !!i.tes?.trim())
    ? 'classificada'
    : 'pre_nota';
}

/** Recalcula e grava; devolve se mudou. */
export async function recalcularClassificacao(
  tx: TenantTx,
  notaEntradaId: string,
): Promise<boolean> {
  const nota = await tx.notaEntrada.findUnique({
    where: { id: notaEntradaId },
    select: {
      statusErp: true,
      classificacao: true,
      itens: {
        where: { ativo: true, deletedAt: null },
        select: { tes: true },
      },
    },
  });
  if (!nota) return false;
  const nova = classificacaoDe(nota.statusErp, nota.itens);
  if (nova === nota.classificacao) return false;
  await tx.notaEntrada.update({
    where: { id: notaEntradaId },
    data: { classificacao: nova },
  });
  return true;
}
