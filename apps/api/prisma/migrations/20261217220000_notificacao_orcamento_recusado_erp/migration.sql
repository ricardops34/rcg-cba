-- Aviso no sino quando o ERP recusa o pedido de um orçamento efetivado.
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'orcamento_recusado_erp';
