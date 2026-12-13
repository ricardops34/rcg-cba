-- Central de Notas: envio do XML ao ERP (pré-documento de entrada, SDS/SDT),
-- pedido na tela e entregue pela fila de pendentes (decisão do usuário,
-- 2026-12-13). A tabela já tem RLS; só colunas novas.
ALTER TABLE "documentos_recebidos" ADD COLUMN "envioErp" TEXT;
ALTER TABLE "documentos_recebidos" ADD COLUMN "envioErpPedidoEm" TIMESTAMP(3);
ALTER TABLE "documentos_recebidos" ADD COLUMN "envioErpEm" TIMESTAMP(3);
ALTER TABLE "documentos_recebidos" ADD COLUMN "envioErpMensagem" TEXT;
CREATE INDEX "documentos_recebidos_empresaId_envioErp_idx" ON "documentos_recebidos"("empresaId", "envioErp");
