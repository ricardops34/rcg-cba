-- Concorrentes (2026-12-09, docs/planos/2026-12-09-concorrentes-contatos-vendedor.md):
-- cadastro no Gerencial e, no cliente, "Atendido por concorrente" + qual.
-- Os dois campos do cliente são da plataforma: não vão ao ERP.

CREATE TABLE "concorrentes" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cnpj" TEXT,
    "observacao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,
    CONSTRAINT "concorrentes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "concorrentes_empresaId_ativo_idx" ON "concorrentes"("empresaId", "ativo");
ALTER TABLE "concorrentes" ADD CONSTRAINT "concorrentes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-Level Security por empresa (multi-tenant), consistente com as demais tabelas de negócio.
ALTER TABLE "concorrentes" ENABLE ROW LEVEL SECURITY;

-- empresaId é texto (uuid gerado pela aplicação via Prisma) — comparação texto-a-texto,
-- sem cast para o tipo uuid do Postgres.
CREATE POLICY tenant_isolation_concorrentes ON "concorrentes"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "clientes" ADD COLUMN "atendidoConcorrente" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "clientes" ADD COLUMN "concorrenteId" TEXT;
CREATE INDEX "clientes_empresaId_concorrenteId_idx" ON "clientes"("empresaId", "concorrenteId");
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_concorrenteId_fkey" FOREIGN KEY ("concorrenteId") REFERENCES "concorrentes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Gerencial > Concorrentes. Ids iguais aos de `catalogo-sistema.ts`; o
-- `WHERE EXISTS` protege a base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-concorrentes', 'seed-modulo-gerencial', 'Concorrentes', 'swords', '/gerencial/concorrentes',
       (SELECT COALESCE(MAX("ordem"), 0) + 1 FROM "menus" WHERE "moduloId" = 'seed-modulo-gerencial'),
       true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-gerencial')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-concorrentes', 'seed-menu-concorrentes', 'Concorrentes', 'concorrentes', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-concorrentes')
ON CONFLICT ("codigo") DO NOTHING;

-- Quem mantém o cadastro: administradores, Diretor, Gerente e Supervisor (mesmo
-- critério de Equipamentos de Comodato). O Vendedor não recebe a tela: ele
-- cadastra o concorrente na hora, de dentro do cliente, com `clientes.editar`
-- (decisão do usuário, 2026-12-09).
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", a."acao"::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
CROSS JOIN (VALUES ('visualizar'), ('cadastrar'), ('editar'), ('excluir')) AS a("acao")
WHERE r."codigo" = 'concorrentes'
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Gerente', 'Supervisor')
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
