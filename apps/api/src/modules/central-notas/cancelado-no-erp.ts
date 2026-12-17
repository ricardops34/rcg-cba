import type { Prisma } from '@prisma/client';
import { CANCELADO } from './central-notas.service';

/**
 * Documento cancelado (substituído, denegado) na SEFAZ que já foi ao ERP: com a
 * nota lá, ou só com o XML entregue (usuário, 17/12/2026).
 */
export const CANCELADO_NO_ERP: Prisma.DocumentoRecebidoWhereInput = {
  deletedAt: null,
  situacaoSefaz: { in: CANCELADO },
  OR: [{ notaEntrada: { deletedAt: null } }, { envioErp: 'gravado' }],
};

/**
 * O que ainda pede estorno: cancelado e lançado. A pré-nota não conta, e só a
 * NF-e tem pré-nota; sem a classificação vale como lançada — a mesma regra do
 * grupo "Lançado" da Central. Estornada, a nota volta a pré-nota; excluída,
 * deixa de estar ligada ao documento: nos dois casos sai daqui sozinha.
 */
export const CANCELADO_CLASSIFICADO: Prisma.DocumentoRecebidoWhereInput = {
  deletedAt: null,
  situacaoSefaz: { in: CANCELADO },
  notaEntrada: { deletedAt: null },
  OR: [
    { modelo: { not: '55' } },
    { notaEntrada: { classificacao: null } },
    { notaEntrada: { classificacao: 'classificada' } },
  ],
};

/** O que fazer no ERP, conforme o ponto em que o documento está lá. */
export function providenciaNoErp(d: {
  modelo: string;
  notaEntrada: { classificacao: string | null } | null;
}): string {
  if (!d.notaEntrada) return 'O XML está no ERP: não lance a nota.';
  return d.modelo === '55' && d.notaEntrada.classificacao === 'pre_nota'
    ? 'Está como pré-nota no ERP: exclua a pré-nota.'
    : 'Está classificada no ERP: estorne a classificação ou exclua a nota.';
}
