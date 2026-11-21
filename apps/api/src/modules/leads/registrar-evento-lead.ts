import type { LeadEventoTipo, Prisma } from '@prisma/client';
import type { TenantTx } from '../../common/prisma/prisma.service';

/**
 * Histórico do lead (`lead_eventos`): ponto único de escrita, para a linha do
 * tempo e os indicadores (distribuição → pegou → atendeu) lerem o mesmo dado.
 */
export async function registrarEventoLead(
  tx: TenantTx,
  e: {
    empresaId: string;
    leadId: string;
    tipo: LeadEventoTipo;
    usuarioId?: string | null;
    vendedorId?: string | null;
    descricao?: string | null;
    detalhe?: Prisma.InputJsonValue;
  },
) {
  await tx.leadEvento.create({
    data: {
      empresaId: e.empresaId,
      leadId: e.leadId,
      tipo: e.tipo,
      usuarioId: e.usuarioId ?? null,
      vendedorId: e.vendedorId ?? null,
      descricao: e.descricao ?? null,
      detalhe: e.detalhe,
    },
  });
}

/**
 * Uma ação de atendimento no lead (atividade, conversa no WhatsApp,
 * orçamento): entra no histórico e, se for a primeira depois de ter dono,
 * marca o **primeiro atendimento** — a base do indicador "distribuído →
 * atendido". O lead que estava na fila como "novo" passa a "em atendimento".
 *
 * Chamada de dentro da transação de quem criou a atividade/orçamento/conversa;
 * lead inexistente ou de outra empresa não faz nada (RLS + empresaId).
 */
export async function registrarAtendimentoLead(
  tx: TenantTx,
  e: {
    empresaId: string;
    leadId: string;
    tipo: Extract<LeadEventoTipo, 'atividade' | 'whatsapp' | 'orcamento'>;
    usuarioId: string | null;
    descricao: string;
    detalhe?: Prisma.InputJsonValue;
  },
) {
  const lead = await tx.lead.findFirst({
    where: { id: e.leadId, empresaId: e.empresaId },
    select: {
      id: true,
      vendedorId: true,
      situacao: true,
      primeiroAtendimentoEm: true,
    },
  });
  if (!lead) return;
  await registrarEventoLead(tx, {
    empresaId: e.empresaId,
    leadId: lead.id,
    tipo: e.tipo,
    usuarioId: e.usuarioId,
    vendedorId: lead.vendedorId,
    descricao: e.descricao,
    detalhe: e.detalhe,
  });
  const agora = new Date();
  const primeiro = !lead.primeiroAtendimentoEm && !!lead.vendedorId;
  if (primeiro || lead.situacao === 'novo') {
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        ...(primeiro ? { primeiroAtendimentoEm: agora } : {}),
        ...(lead.situacao === 'novo' && lead.vendedorId
          ? { situacao: 'em_atendimento' as const }
          : {}),
      },
    });
  }
  if (primeiro) {
    await registrarEventoLead(tx, {
      empresaId: e.empresaId,
      leadId: lead.id,
      tipo: 'primeiro_atendimento',
      usuarioId: e.usuarioId,
      vendedorId: lead.vendedorId,
      descricao: `Primeiro atendimento: ${e.descricao}`,
    });
  }
}
