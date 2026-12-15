-- Cadastro de Aniversariantes (docs/planos/2026-12-15-aniversariantes.md).
-- Tabela nova autorizada pelo usuário em 15/12/2026: o aniversário da pessoa
-- passa a ficar num lugar só, ligado ao usuário ou ao vendedor, e cabe também
-- quem não usa o sistema.
--
-- `usuarios.dataNascimento` e `vendedores.dataNascimento` ficam na tabela, sem
-- uso, até a migration que as apaga — volta possível se algo der errado.

CREATE TABLE "aniversariantes" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT,
    "vendedorId" TEXT,
    "nome" TEXT,
    "setor" TEXT,
    "dia" INTEGER NOT NULL,
    "mes" INTEGER NOT NULL,
    "ano" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,

    CONSTRAINT "aniversariantes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "aniversariantes_data_check" CHECK ("dia" BETWEEN 1 AND 31 AND "mes" BETWEEN 1 AND 12),
    -- Um vínculo só: o vendedor com usuário é achado pelo usuário.
    CONSTRAINT "aniversariantes_vinculo_check" CHECK ("usuarioId" IS NULL OR "vendedorId" IS NULL),
    -- Sem vínculo, o nome é daqui; com vínculo, é o do usuário ou vendedor.
    CONSTRAINT "aniversariantes_nome_check" CHECK ("usuarioId" IS NOT NULL OR "vendedorId" IS NOT NULL OR "nome" IS NOT NULL)
);

CREATE UNIQUE INDEX "aniversariantes_usuarioId_key" ON "aniversariantes"("usuarioId");
CREATE UNIQUE INDEX "aniversariantes_vendedorId_key" ON "aniversariantes"("vendedorId");
CREATE INDEX "aniversariantes_empresaId_idx" ON "aniversariantes"("empresaId");

ALTER TABLE "aniversariantes" ADD CONSTRAINT "aniversariantes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "aniversariantes" ADD CONSTRAINT "aniversariantes_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "aniversariantes" ADD CONSTRAINT "aniversariantes_vendedorId_fkey" FOREIGN KEY ("vendedorId") REFERENCES "vendedores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- O usuário é do grupo econômico e tem um registro só, criado numa das empresas
-- dele: as demais do grupo precisam enxergá-lo. Sem empresa no contexto (login,
-- AuthService.me), vale o próprio usuário.
ALTER TABLE "aniversariantes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_aniversariantes ON "aniversariantes"
  USING (
    "empresaId" = current_setting('app.current_empresa_id', true)
    OR "empresaId" IN (SELECT e."id" FROM "empresas" e WHERE e."grupoEconomicoId" = app_grupo_atual())
    OR "usuarioId" = NULLIF(current_setting('app.current_usuario_id', true), '')
    OR "usuarioId" IN (SELECT app_usuarios_da_empresa_atual())
  );

-- Datas que já existem. Primeiro a do usuário; depois a do vendedor com usuário
-- que não tinha data; por fim a do vendedor sem usuário.
INSERT INTO "aniversariantes" ("id", "empresaId", "usuarioId", "dia", "mes", "ano", "createdAt", "updatedAt")
SELECT DISTINCT ON (u."id") gen_random_uuid(), ue."empresaId", u."id",
       EXTRACT(DAY FROM u."dataNascimento")::int, EXTRACT(MONTH FROM u."dataNascimento")::int,
       EXTRACT(YEAR FROM u."dataNascimento")::int, now(), now()
FROM "usuarios" u
JOIN "usuario_empresas" ue ON ue."usuarioId" = u."id"
WHERE u."dataNascimento" IS NOT NULL
ORDER BY u."id", ue."ativo" DESC, ue."createdAt" ASC;

INSERT INTO "aniversariantes" ("id", "empresaId", "usuarioId", "dia", "mes", "ano", "createdAt", "updatedAt")
SELECT DISTINCT ON (v."usuarioId") gen_random_uuid(), v."empresaId", v."usuarioId",
       EXTRACT(DAY FROM v."dataNascimento")::int, EXTRACT(MONTH FROM v."dataNascimento")::int,
       EXTRACT(YEAR FROM v."dataNascimento")::int, now(), now()
FROM "vendedores" v
WHERE v."dataNascimento" IS NOT NULL AND v."usuarioId" IS NOT NULL AND v."deletedAt" IS NULL
ORDER BY v."usuarioId", v."ativo" DESC, v."createdAt" ASC
ON CONFLICT ("usuarioId") DO NOTHING;

INSERT INTO "aniversariantes" ("id", "empresaId", "vendedorId", "dia", "mes", "ano", "createdAt", "updatedAt")
SELECT gen_random_uuid(), v."empresaId", v."id",
       EXTRACT(DAY FROM v."dataNascimento")::int, EXTRACT(MONTH FROM v."dataNascimento")::int,
       EXTRACT(YEAR FROM v."dataNascimento")::int, now(), now()
FROM "vendedores" v
WHERE v."dataNascimento" IS NOT NULL AND v."usuarioId" IS NULL AND v."deletedAt" IS NULL;

-- Menu, rotina e permissões (espelham prisma/catalogo-sistema.ts).
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-aniversariantes', 'seed-modulo-cadastros', 'Aniversariantes', 'cake', '/cadastros/aniversariantes',
       (SELECT COALESCE(MAX(x."ordem"), 0) FROM "menus" x WHERE x."moduloId" = 'seed-modulo-cadastros') + 1,
       true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-cadastros')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-aniversariantes', 'seed-menu-aniversariantes', 'Aniversariantes', 'aniversariantes', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-aniversariantes')
ON CONFLICT ("codigo") DO NOTHING;

INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", v.acao::"Acao", true, now(), now()
FROM (VALUES ('visualizar'), ('cadastrar'), ('editar'), ('excluir'), ('importar')) AS v(acao)
JOIN "rotinas" r ON r."codigo" = 'aniversariantes'
JOIN "perfis" p ON p."deletedAt" IS NULL
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
