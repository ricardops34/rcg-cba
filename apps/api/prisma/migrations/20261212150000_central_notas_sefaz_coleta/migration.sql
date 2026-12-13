-- Central de Notas, fase 3b: coleta na SEFAZ (Distribuição DF-e) e Ciência da
-- Operação. Ver docs/planos/2026-12-10-central-de-notas.md.

ALTER TABLE "documentos_recebidos" ADD COLUMN "manifestacao" TEXT;
ALTER TABLE "documentos_recebidos" ADD COLUMN "manifestacaoEm" TIMESTAMP(3);
ALTER TABLE "documentos_recebidos" ADD COLUMN "manifestacaoErro" TEXT;
CREATE INDEX "documentos_recebidos_empresaId_manifestacao_idx"
  ON "documentos_recebidos"("empresaId", "manifestacao");

CREATE TABLE "sefaz_dfe_controles" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "servico" TEXT NOT NULL,
    "cnpj" TEXT NOT NULL,
    "ultNsu" TEXT NOT NULL DEFAULT '000000000000000',
    "maxNsu" TEXT,
    "proximaConsultaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimaConsultaEm" TIMESTAMP(3),
    "ultimoCStat" TEXT,
    "ultimoMotivo" TEXT,
    "erro" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sefaz_dfe_controles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sefaz_dfe_controles_empresaId_servico_key"
  ON "sefaz_dfe_controles"("empresaId", "servico");
ALTER TABLE "sefaz_dfe_controles" ADD CONSTRAINT "sefaz_dfe_controles_empresaId_fkey"
  FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS (ver prisma/migrations/README.md).
ALTER TABLE "sefaz_dfe_controles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_sefaz_dfe_controles ON "sefaz_dfe_controles"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Parâmetro (o seed não roda em produção: entra aqui nas empresas existentes).
-- Nasce DESLIGADO: a coleta manifesta Ciência da Operação em nome da empresa,
-- e ligar é decisão de cada uma.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'SEFAZ_DFE_AMBIENTE', 'texto'::"TipoParametro", 15, '',
       'Central de Notas: busca na SEFAZ as NF-e e CT-e emitidos contra a empresa e manifesta Ciência da Operação — producao, homologacao ou vazio (desligado). Usa o certificado A1 de Administração > Empresas',
       true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
