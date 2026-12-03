-- Trabalhar o lead (docs/planos/2026-12-03-trabalhar-o-lead.md, Fase 1):
-- etapa com data, próximo passo, tentativas de contato e os eventos novos.
-- Só colunas e valores de enum: `leads` e `lead_eventos` já têm RLS.

CREATE TYPE "LeadEtapa" AS ENUM ('novo', 'tentando_contato', 'em_conversa', 'qualificado');

ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'anotacao';
ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'contato';
ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'etapa';
ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'proximo_passo';

ALTER TABLE "leads" ADD COLUMN "etapa" "LeadEtapa" NOT NULL DEFAULT 'novo';
ALTER TABLE "leads" ADD COLUMN "etapaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "leads" ADD COLUMN "proximoPassoEm" TIMESTAMP(3);
ALTER TABLE "leads" ADD COLUMN "proximoPassoTipo" "TipoAtividade";
ALTER TABLE "leads" ADD COLUMN "proximoPassoDescricao" TEXT;
ALTER TABLE "leads" ADD COLUMN "tentativas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "leads" ADD COLUMN "ultimoContatoEm" TIMESTAMP(3);

-- Leads que já existem: quem já foi atendido começa em "tentando contato"
-- (desde o primeiro atendimento); os demais em "novo", desde que nasceram.
UPDATE "leads"
   SET "etapa" = 'tentando_contato', "etapaEm" = "primeiroAtendimentoEm"
 WHERE "primeiroAtendimentoEm" IS NOT NULL;
UPDATE "leads"
   SET "etapaEm" = "createdAt"
 WHERE "primeiroAtendimentoEm" IS NULL;

CREATE INDEX "leads_empresaId_etapa_idx" ON "leads"("empresaId", "etapa");
CREATE INDEX "leads_empresaId_proximoPassoEm_idx" ON "leads"("empresaId", "proximoPassoEm");
