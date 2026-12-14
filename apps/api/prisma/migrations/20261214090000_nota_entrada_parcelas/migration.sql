-- Parcelas do contas a pagar (SE2) dentro da nota de entrada: decisão do
-- usuário em 2026-12-14, sem tabela nova. null = o ERP ainda não manda.
ALTER TABLE "notas_entrada" ADD COLUMN "parcelas" JSONB;
