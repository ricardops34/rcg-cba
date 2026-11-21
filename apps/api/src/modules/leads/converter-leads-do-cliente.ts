import type { TenantTx } from '../../common/prisma/prisma.service';
import { registrarEventoLead } from './registrar-evento-lead';

/** Campos do interessado no orçamento avulso: zerados quando ele ganha cliente. */
const SEM_PROSPECT = {
  prospectNome: null,
  prospectDocumento: null,
  prospectTelefone: null,
  prospectEmail: null,
  prospectMunicipio: null,
  prospectUf: null,
};

/**
 * Conversão do lead em cliente (docs/planos/2026-11-20-prospeccao-leads-receita.md):
 *
 * - **pelo CNPJ** (decisão de 20/11/2026, fase 5): quando surge o cliente com
 *   o CNPJ de um lead aberto — cadastrado na tela ou vindo do ERP;
 * - **pelo lead** ("Transformar em cliente", 21/11/2026): o cadastro feito a
 *   partir do lead, com ou sem CNPJ.
 *
 * O lead é ligado ao cliente e marcado como convertido, com o registro no
 * histórico; os **orçamentos avulsos** dele passam a ser do cliente, prontos
 * para efetivar. Efetivado, o orçamento só vai ao ERP depois que o cliente
 * tiver a chave do ERP (IntegracaoOrcamentosService.findAllPendentes).
 *
 * Chamada de dentro da transação de quem gravou o cliente.
 */
export async function converterLeadsDoCliente(
  tx: TenantTx,
  e: {
    empresaId: string;
    clienteId: string;
    cnpjCpf: string | null | undefined;
    /** "Transformar em cliente": o lead de onde o cadastro saiu. */
    leadId?: string | null;
    /** Quem gravou; nulo quando foi a integração. */
    usuarioId: string | null;
    origem: 'tela' | 'erp';
  },
) {
  const cnpj = (e.cnpjCpf ?? '').replace(/\D/g, '');
  const porCnpj = cnpj.length === 14;
  if (!porCnpj && !e.leadId) return 0;
  const leads = await tx.lead.findMany({
    where: {
      empresaId: e.empresaId,
      clienteId: null,
      situacao: { in: ['novo', 'em_atendimento'] },
      OR: [
        ...(porCnpj ? [{ cnpj }] : []),
        ...(e.leadId ? [{ id: e.leadId }] : []),
      ],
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
        ...(porCnpj ? { cnpj } : {}),
      },
    });
    const orcamentos = await tx.orcamento.updateMany({
      where: {
        empresaId: e.empresaId,
        leadId: lead.id,
        clienteId: null,
        chave: null,
        deletedAt: null,
      },
      data: { clienteId: e.clienteId, ...SEM_PROSPECT },
    });
    await registrarEventoLead(tx, {
      empresaId: e.empresaId,
      leadId: lead.id,
      tipo: 'convertido',
      usuarioId: e.usuarioId,
      vendedorId: lead.vendedorId,
      descricao: [
        e.origem === 'erp'
          ? 'Virou cliente: o cadastro chegou do ERP com o mesmo CNPJ'
          : lead.id === e.leadId
            ? 'Virou cliente: cadastrado a partir do lead'
            : 'Virou cliente: cadastrado na tela com o mesmo CNPJ',
        orcamentos.count
          ? `${orcamentos.count} orçamento(s) do lead passaram para o cliente`
          : null,
      ]
        .filter(Boolean)
        .join(' — '),
      detalhe: { clienteId: e.clienteId, orcamentos: orcamentos.count },
    });
  }
  return leads.length;
}
