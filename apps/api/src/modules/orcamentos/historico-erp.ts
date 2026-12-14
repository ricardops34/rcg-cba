import { Prisma } from '@prisma/client';
import {
  eventoErpOrcamentoSchema,
  type EventoErpOrcamento,
} from '@plataforma/contracts';

/** Teto por orçamento: um pedido real passa por poucas situações. */
const MAXIMO = 50;

/** O que está gravado, sem confiar no formato (a coluna é JSON). */
export function lerHistoricoErp(valor: unknown): EventoErpOrcamento[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((v) => {
    const r = eventoErpOrcamentoSchema.safeParse(v);
    return r.success ? [r.data] : [];
  });
}

/**
 * Acrescenta um momento do pedido no ERP. Fica no orçamento, e não como
 * Atividade, porque atividade concluída conta como contato com o cliente no
 * resumo da carteira — e quem agiu aqui foi o ERP.
 */
export function anotarErp(
  atual: unknown,
  evento: Omit<EventoErpOrcamento, 'em'>,
  em: Date,
): Prisma.InputJsonValue {
  return [
    ...lerHistoricoErp(atual),
    { ...evento, em: em.toISOString() },
  ].slice(-MAXIMO);
}
