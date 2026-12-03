-- Trabalhar o lead, Fase 3 (docs/planos/2026-12-03-trabalhar-o-lead.md):
-- cadências, rodízio na distribuição, avisos no sino e o resumo da semana.

ALTER TYPE "LeadEventoTipo" ADD VALUE IF NOT EXISTS 'cadencia';
ALTER TYPE "LeadDistribuicaoModo" ADD VALUE IF NOT EXISTS 'rodizio';
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'lead_passo_vencido';
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'lead_nao_assumido';
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'lead_parado';
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'lead_resumo_semanal';

CREATE TABLE "lead_cadencias" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "passos" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "lead_cadencias_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "lead_cadencias_empresaId_nome_key" ON "lead_cadencias"("empresaId", "nome");
ALTER TABLE "lead_cadencias" ADD CONSTRAINT "lead_cadencias_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT, UPDATE, DELETE ON "lead_cadencias" TO plataforma_app;
ALTER TABLE "lead_cadencias" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_lead_cadencias ON "lead_cadencias"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "leads" ADD COLUMN "proximoPassoPor" TEXT;
ALTER TABLE "leads" ADD COLUMN "cadenciaId" TEXT;
ALTER TABLE "leads" ADD COLUMN "cadenciaPasso" INTEGER;
ALTER TABLE "leads" ADD COLUMN "cadenciaInicio" TIMESTAMP(3);
ALTER TABLE "leads" ADD CONSTRAINT "leads_cadenciaId_fkey" FOREIGN KEY ("cadenciaId") REFERENCES "lead_cadencias"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prazos dos avisos, por empresa (Administração > Parâmetros). O seed não roda
-- em produção, então as linhas entram aqui nas empresas existentes.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p.parametro, p.tipo::"TipoParametro", p.tamanho, p.conteudo, p.descricao, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('LEAD_AVISOS_LIGADOS', 'booleano', NULL::int, 'true', 'Avisos de leads no sino: próximo passo vencido, lead entregue e não assumido, lead sem contato e o resumo da semana'),
  ('LEAD_AVISO_NAO_ASSUMIDO_HORAS', 'numero', NULL::int, '24', 'Horas depois da entrega sem o vendedor assumir o lead para avisar o vendedor e o superior dele'),
  ('LEAD_AVISO_PARADO_DIAS', 'numero', NULL::int, '7', 'Dias sem contato registrado para avisar o vendedor de que o lead está parado')
) AS p(parametro, tipo, tamanho, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
