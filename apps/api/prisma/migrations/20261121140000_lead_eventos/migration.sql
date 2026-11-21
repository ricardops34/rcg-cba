-- Histórico do lead: distribuição, quando o vendedor pegou, atendeu, completou
-- dados, ligou o CNPJ... (docs/planos/2026-11-20-prospeccao-leads-receita.md).
CREATE TYPE "LeadEventoTipo" AS ENUM ('coletado', 'distribuido', 'devolvido', 'assumido', 'primeiro_atendimento', 'dados_completados', 'cnpj_vinculado', 'atividade', 'whatsapp', 'orcamento', 'convertido', 'descartado', 'reaberto');

CREATE TABLE "lead_eventos" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "tipo" "LeadEventoTipo" NOT NULL,
    "usuarioId" TEXT,
    "vendedorId" TEXT,
    "descricao" TEXT,
    "detalhe" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_eventos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "lead_eventos_empresaId_leadId_createdAt_idx" ON "lead_eventos"("empresaId", "leadId", "createdAt");
CREATE INDEX "lead_eventos_empresaId_tipo_createdAt_idx" ON "lead_eventos"("empresaId", "tipo", "createdAt");

ALTER TABLE "lead_eventos" ADD CONSTRAINT "lead_eventos_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lead_eventos" ADD CONSTRAINT "lead_eventos_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "lead_eventos" TO plataforma_app;

ALTER TABLE "lead_eventos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_lead_eventos ON "lead_eventos"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- O que já se sabe dos leads existentes vira histórico: a coleta e a
-- distribuição (até aqui, assumidoEm guardava o momento do direcionamento).
INSERT INTO "lead_eventos" ("id", "empresaId", "leadId", "tipo", "usuarioId", "descricao", "createdAt")
SELECT gen_random_uuid()::text, "empresaId", "id", 'coletado', "coletadoPor", 'Coletado na base da Receita', "coletadoEm"
FROM "leads" WHERE "coletadoEm" IS NOT NULL;

INSERT INTO "lead_eventos" ("id", "empresaId", "leadId", "tipo", "usuarioId", "vendedorId", "descricao", "createdAt")
SELECT gen_random_uuid()::text, "empresaId", "id", 'distribuido', "assumidoPor", "vendedorId", 'Direcionado ao vendedor', "assumidoEm"
FROM "leads" WHERE "assumidoEm" IS NOT NULL AND "vendedorId" IS NOT NULL;

-- Daqui em diante `assumidoPor/assumidoEm` é o **vendedor pegando** o lead, não
-- quem distribuiu. O que estava lá era o direcionamento, já copiado acima.
UPDATE "leads" SET "assumidoPor" = NULL, "assumidoEm" = NULL WHERE "assumidoEm" IS NOT NULL;
