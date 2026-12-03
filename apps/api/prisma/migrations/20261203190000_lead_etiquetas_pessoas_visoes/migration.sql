-- Trabalhar o lead, Fase 2 (docs/planos/2026-12-03-trabalhar-o-lead.md):
-- etiquetas, pessoas de contato do lead, visões salvas da tela e o rastro da
-- mesclagem de duplicados. Tabelas novas com RLS por empresa.

ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'criado';
ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'etiquetas';
ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'pessoa';
ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'mesclado';

ALTER TABLE "leads" ADD COLUMN "mescladoEmId" TEXT;

CREATE TABLE "lead_etiquetas" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cor" TEXT NOT NULL DEFAULT 'slate',
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lead_etiquetas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lead_etiqueta_vinculos" (
    "empresaId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "etiquetaId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_etiqueta_vinculos_pkey" PRIMARY KEY ("leadId","etiquetaId")
);

CREATE TABLE "lead_pessoas" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cargo" TEXT,
    "telefone" TEXT,
    "whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "email" TEXT,
    "principal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    CONSTRAINT "lead_pessoas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "lead_visoes" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "filtros" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lead_visoes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "lead_etiquetas_empresaId_nome_key" ON "lead_etiquetas"("empresaId", "nome");
CREATE INDEX "lead_etiqueta_vinculos_empresaId_etiquetaId_idx" ON "lead_etiqueta_vinculos"("empresaId", "etiquetaId");
CREATE INDEX "lead_pessoas_empresaId_leadId_idx" ON "lead_pessoas"("empresaId", "leadId");
CREATE UNIQUE INDEX "lead_visoes_empresaId_usuarioId_nome_key" ON "lead_visoes"("empresaId", "usuarioId", "nome");

ALTER TABLE "lead_etiquetas" ADD CONSTRAINT "lead_etiquetas_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lead_etiqueta_vinculos" ADD CONSTRAINT "lead_etiqueta_vinculos_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lead_etiqueta_vinculos" ADD CONSTRAINT "lead_etiqueta_vinculos_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lead_etiqueta_vinculos" ADD CONSTRAINT "lead_etiqueta_vinculos_etiquetaId_fkey" FOREIGN KEY ("etiquetaId") REFERENCES "lead_etiquetas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lead_pessoas" ADD CONSTRAINT "lead_pessoas_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "lead_pessoas" ADD CONSTRAINT "lead_pessoas_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "lead_visoes" ADD CONSTRAINT "lead_visoes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "lead_etiquetas" TO plataforma_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "lead_etiqueta_vinculos" TO plataforma_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "lead_pessoas" TO plataforma_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "lead_visoes" TO plataforma_app;

ALTER TABLE "lead_etiquetas" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_lead_etiquetas ON "lead_etiquetas"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
ALTER TABLE "lead_etiqueta_vinculos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_lead_etiqueta_vinculos ON "lead_etiqueta_vinculos"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
ALTER TABLE "lead_pessoas" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_lead_pessoas ON "lead_pessoas"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
ALTER TABLE "lead_visoes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_lead_visoes ON "lead_visoes"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
