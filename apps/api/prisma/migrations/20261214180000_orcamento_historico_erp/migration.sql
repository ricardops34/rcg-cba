-- Datas do pedido no ERP (recebido, recusado e cada mudança de situação),
-- pedido do usuário em 2026-12-14. Coluna no próprio orçamento, sem tabela
-- nova. null = nada registrado (orçamento anterior a esta versão).
ALTER TABLE "orcamentos" ADD COLUMN "historicoErp" JSONB;
