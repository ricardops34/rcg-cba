-- Central de Notas, fase 1a (2026-12-10, docs/planos/2026-12-10-central-de-notas.md):
-- 2ª unidade/fator no produto (B1_SEGUM, B1_CONV, B1_TIPCONV) e os espelhos de
-- TES (SF4), natureza (SED) e centro de custo (CTT). Espelhos read-only: entram
-- e saem só por /integracao.

-- AlterTable
ALTER TABLE "produtos" ADD COLUMN     "fatorConversao" DOUBLE PRECISION,
ADD COLUMN     "segundaUnidade" TEXT,
ADD COLUMN     "tipoConversao" TEXT;

-- CreateTable
CREATE TABLE "tes" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT,
    "codigoErp" TEXT,
    "tipo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "cfop" TEXT,
    "finalidade" TEXT,
    "calculaIcms" BOOLEAN,
    "calculaIpi" BOOLEAN,
    "creditaIcms" BOOLEAN,
    "creditaIpi" BOOLEAN,
    "geraDuplicata" BOOLEAN,
    "atualizaEstoque" BOOLEAN,
    "poderTerceiros" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "tes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "naturezas" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT,
    "codigoErp" TEXT,
    "descricao" TEXT NOT NULL,
    "tipo" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "naturezas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "centros_custo" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT,
    "codigoErp" TEXT,
    "descricao" TEXT NOT NULL,
    "classe" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "centros_custo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tes_empresaId_codigoErp_idx" ON "tes"("empresaId", "codigoErp");

-- CreateIndex
CREATE INDEX "tes_empresaId_tipo_idx" ON "tes"("empresaId", "tipo");

-- CreateIndex
CREATE UNIQUE INDEX "tes_empresaId_chave_key" ON "tes"("empresaId", "chave");

-- CreateIndex
CREATE INDEX "naturezas_empresaId_codigoErp_idx" ON "naturezas"("empresaId", "codigoErp");

-- CreateIndex
CREATE UNIQUE INDEX "naturezas_empresaId_chave_key" ON "naturezas"("empresaId", "chave");

-- CreateIndex
CREATE INDEX "centros_custo_empresaId_codigoErp_idx" ON "centros_custo"("empresaId", "codigoErp");

-- CreateIndex
CREATE UNIQUE INDEX "centros_custo_empresaId_chave_key" ON "centros_custo"("empresaId", "chave");

-- AddForeignKey
ALTER TABLE "tes" ADD CONSTRAINT "tes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "naturezas" ADD CONSTRAINT "naturezas_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "centros_custo" ADD CONSTRAINT "centros_custo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-Level Security por empresa (multi-tenant), consistente com as demais tabelas de negócio.
-- empresaId é texto (uuid gerado pela aplicação via Prisma) — comparação texto-a-texto,
-- sem cast para o tipo uuid do Postgres.
ALTER TABLE "tes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_tes ON "tes"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "naturezas" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_naturezas ON "naturezas"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "centros_custo" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_centros_custo ON "centros_custo"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Cadastros > TES, Naturezas, Centros de Custo. Ids iguais aos de
-- `catalogo-sistema.ts`; o `WHERE EXISTS` protege a base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT m.id, 'seed-modulo-cadastros', m.nome, m.icone, m.rota,
       (SELECT COALESCE(MAX("ordem"), 0) FROM "menus" WHERE "moduloId" = 'seed-modulo-cadastros') + m.n,
       true, now(), now()
FROM (VALUES
  ('seed-menu-tes', 'TES', 'file-cog', '/cadastros/tes', 1),
  ('seed-menu-naturezas', 'Naturezas', 'wallet', '/cadastros/naturezas', 2),
  ('seed-menu-centros-custo', 'Centros de Custo', 'landmark', '/cadastros/centros-custo', 3)
) AS m(id, nome, icone, rota, n)
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-cadastros')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT r.id, r.menu, r.nome, r.codigo, true, now(), now()
FROM (VALUES
  ('seed-rotina-tes', 'seed-menu-tes', 'TES', 'tes'),
  ('seed-rotina-naturezas', 'seed-menu-naturezas', 'Naturezas', 'naturezas'),
  ('seed-rotina-centros-custo', 'seed-menu-centros-custo', 'Centros de Custo', 'centros-custo')
) AS r(id, menu, nome, codigo)
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = r.menu)
ON CONFLICT ("codigo") DO NOTHING;

-- Quem vê (decisão do usuário, 2026-12-10): Administrador, Diretor e
-- Administrativo — os perfis da Central de Notas. Espelho do ERP: só
-- visualizar. Mesma lista em ADMINISTRATIVO_PERMISSOES (o seed recria os
-- perfis e apagaria uma concessão que só morasse aqui).
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" IN ('tes', 'naturezas', 'centros-custo')
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
