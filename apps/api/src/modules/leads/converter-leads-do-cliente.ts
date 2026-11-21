import type { TenantTx } from '../../common/prisma/prisma.service';
import { registrarEventoLead } from './registrar-evento-lead';

/**
 * Conversão automática pelo CNPJ (decisão de 20/11/2026, fase 5 de
 * docs/planos/2026-11-20-prospeccao-leads-receita.md): quando surge o cliente
 * com o CNPJ de um lead aberto — cadastrado na tela ou vindo do ERP —, o lead
 * é ligado a ele e marcado como convertido, com o registro no histórico.
 *
 * Chamada de dentro da transação de quem gravou o cliente. Sem CNPJ de 14
 * dígitos (pessoa física, ou vazio), não faz nada.
 */
export async function converterLeadsDoCliente(
  tx: TenantTx,
  e: {
    empresaId: string;
    clienteId: string;
    cnpjCpf: string | null | undefined;
    /** Quem gravou; nulo quando foi a integração. */
    usuarioId: string | null;
    origem: 'tela' | 'erp';
  },
) {
  const cnpj = (e.cnpjCpf ?? '').replace(/\D/g, '');
  if (cnpj.length !== 14) return 0;
  const leads = await tx.lead.findMany({
    where: {
      empresaId: e.empresaId,
      cnpj,
      clienteId: null,
      situacao: { in: ['novo', 'em_atendimento'] },
    },
    select: { id: true, vendedorId: true },
  });
  for (const lead of leads) {
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        clienteId: e.clienteId,
        situacao: 'convertido',
        convertidoEm: new Date(),
      },
    });
    await registrarEventoLead(tx, {
      empresaId: e.empresaId,
      leadId: lead.id,
      tipo: 'convertido',
      usuarioId: e.usuarioId,
      vendedorId: lead.vendedorId,
      descricao:
        e.origem === 'erp'
          ? 'Virou cliente: o cadastro chegou do ERP com o mesmo CNPJ'
          : 'Virou cliente: cadastrado na tela com o mesmo CNPJ',
      detalhe: { clienteId: e.clienteId },
    });
  }
  return leads.length;
}
