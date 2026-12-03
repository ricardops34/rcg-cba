import type { LeadEtapa, LeadEventoTipo, Prisma } from '@prisma/client';
import { LEAD_ETAPA_LABEL, LEAD_ETAPAS } from '@plataforma/contracts';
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
  // Orçamento é conversa de verdade; atividade e WhatsApp aberto, tentativa.
  await avancarEtapaLead(tx, {
    empresaId: e.empresaId,
    leadId: lead.id,
    para: e.tipo === 'orcamento' ? 'em_conversa' : 'tentando_contato',
    usuarioId: e.usuarioId,
    motivo: e.descricao,
  });
}

/** "3 dias", "5 h", "12 min" — o tempo que o lead ficou numa etapa. */
export function duracaoTexto(ms: number) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} dias`;
}

/**
 * Evento da troca de etapa, com o tempo que o lead ficou na anterior
 * (decisão de 03/12/2026: "evidência e tempo entre etapas"). `detalhe` guarda
 * os números para o relatório de tempo por etapa — a frase é só para a tela.
 */
export async function registrarTrocaEtapaLead(
  tx: TenantTx,
  e: {
    empresaId: string;
    leadId: string;
    de: LeadEtapa;
    para: LeadEtapa;
    desde: Date;
    agora: Date;
    usuarioId: string | null;
    vendedorId: string | null;
    /** Quem trocou (nome); ausente quando foi automática. */
    quem?: string | null;
    /** O que provocou a troca automática. */
    motivo?: string | null;
  },
) {
  const ms = e.agora.getTime() - e.desde.getTime();
  const automatica = !e.quem;
  await registrarEventoLead(tx, {
    empresaId: e.empresaId,
    leadId: e.leadId,
    tipo: 'etapa',
    usuarioId: e.usuarioId,
    vendedorId: e.vendedorId,
    descricao:
      `${LEAD_ETAPA_LABEL[e.de]} → ${LEAD_ETAPA_LABEL[e.para]}` +
      ` (${duracaoTexto(ms)} em ${LEAD_ETAPA_LABEL[e.de]})` +
      (automatica
        ? ` — automático${e.motivo ? `: ${e.motivo}` : ''}`
        : ` — por ${e.quem}`),
    detalhe: { de: e.de, para: e.para, msNaAnterior: ms, automatica },
  });
}

/**
 * Avanço automático da etapa pelo que foi registrado. **Só avança**: nunca
 * desfaz o que o vendedor marcou à mão, e não mexe em lead encerrado.
 */
export async function avancarEtapaLead(
  tx: TenantTx,
  e: {
    empresaId: string;
    leadId: string;
    para: LeadEtapa;
    usuarioId: string | null;
    motivo?: string | null;
  },
) {
  const lead = await tx.lead.findFirst({
    where: { id: e.leadId, empresaId: e.empresaId },
    select: {
      id: true,
      etapa: true,
      etapaEm: true,
      situacao: true,
      vendedorId: true,
    },
  });
  if (!lead) return;
  if (lead.situacao !== 'novo' && lead.situacao !== 'em_atendimento') return;
  if (LEAD_ETAPAS.indexOf(e.para) <= LEAD_ETAPAS.indexOf(lead.etapa)) return;
  const agora = new Date();
  await tx.lead.update({
    where: { id: lead.id },
    data: { etapa: e.para, etapaEm: agora },
  });
  await registrarTrocaEtapaLead(tx, {
    empresaId: e.empresaId,
    leadId: lead.id,
    de: lead.etapa,
    para: e.para,
    desde: lead.etapaEm,
    agora,
    usuarioId: e.usuarioId,
    vendedorId: lead.vendedorId,
    motivo: e.motivo,
  });
}
