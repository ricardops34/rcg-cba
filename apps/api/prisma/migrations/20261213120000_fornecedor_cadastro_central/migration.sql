-- Central de Notas: fornecedor cadastrado pela plataforma a partir do XML e
-- enviado ao ERP pela fila de pendentes (decisão do usuário, 2026-12-12: o
-- ERP gera o código). A tabela já tem RLS; só colunas novas.
ALTER TABLE "fornecedores" ADD COLUMN "codigoMunicipio" TEXT;
ALTER TABLE "fornecedores" ADD COLUMN "origem" TEXT NOT NULL DEFAULT 'erp';
ALTER TABLE "fornecedores" ADD COLUMN "situacaoErp" TEXT NOT NULL DEFAULT 'sincronizada';
ALTER TABLE "fornecedores" ADD COLUMN "erroErp" TEXT;
ALTER TABLE "fornecedores" ADD COLUMN "alteradoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "fornecedores" ADD COLUMN "enviadoEm" TIMESTAMP(3);
CREATE INDEX "fornecedores_empresaId_situacaoErp_idx" ON "fornecedores"("empresaId", "situacaoErp");
