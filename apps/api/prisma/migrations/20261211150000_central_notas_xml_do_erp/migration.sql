-- Central de Notas, fase 2b: documento que o ERP conhece (SDS) mas cujo
-- arquivo não foi achado entra sem XML, com o motivo.
ALTER TABLE "documentos_recebidos" ADD COLUMN "motivoSemXml" TEXT;
