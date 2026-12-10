-- Central de Notas, fase 1b (2026-12-10, docs/planos/2026-12-10-central-de-notas.md):
-- amarração produto × fornecedor (SA5) e produto × cliente (SA7) numa tabela
-- só. O ERP manda (varredura) e a tela edita: o que a tela cria ou altera fica
-- pendente até o ERP gravar e confirmar em /integracao/produtos-*/pendentes.

-- CreateTable
CREATE TABLE "amarracoes_produto" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "chave" TEXT,
    "fornecedorId" TEXT,
    "clienteId" TEXT,
    "produtoId" TEXT NOT NULL,
    "codigoParceiro" TEXT NOT NULL,
    "descricaoParceiro" TEXT,
    "unidadeNfe" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "origem" TEXT NOT NULL DEFAULT 'erp',
    "situacaoErp" TEXT NOT NULL DEFAULT 'sincronizada',
    "erroErp" TEXT,
    "alteradoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviadoEm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "amarracoes_produto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "amarracoes_produto_empresaId_tipo_fornecedorId_codigoParcei_idx" ON "amarracoes_produto"("empresaId", "tipo", "fornecedorId", "codigoParceiro");

-- CreateIndex
CREATE INDEX "amarracoes_produto_empresaId_tipo_clienteId_codigoParceiro_idx" ON "amarracoes_produto"("empresaId", "tipo", "clienteId", "codigoParceiro");

-- CreateIndex
CREATE INDEX "amarracoes_produto_empresaId_produtoId_idx" ON "amarracoes_produto"("empresaId", "produtoId");

-- CreateIndex
CREATE INDEX "amarracoes_produto_empresaId_situacaoErp_idx" ON "amarracoes_produto"("empresaId", "situacaoErp");

-- CreateIndex
CREATE UNIQUE INDEX "amarracoes_produto_empresaId_tipo_chave_key" ON "amarracoes_produto"("empresaId", "tipo", "chave");

-- AddForeignKey
ALTER TABLE "amarracoes_produto" ADD CONSTRAINT "amarracoes_produto_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "amarracoes_produto" ADD CONSTRAINT "amarracoes_produto_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "fornecedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "amarracoes_produto" ADD CONSTRAINT "amarracoes_produto_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "amarracoes_produto" ADD CONSTRAINT "amarracoes_produto_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "produtos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-Level Security por empresa (multi-tenant), consistente com as demais tabelas de negócio.
ALTER TABLE "amarracoes_produto" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_amarracoes_produto ON "amarracoes_produto"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Cadastros > Amarração de Produtos. Id igual ao de `catalogo-sistema.ts`.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-amarracoes-produto', 'seed-modulo-cadastros', 'Amarração de Produtos', 'link',
       '/cadastros/amarracoes-produto',
       (SELECT COALESCE(MAX("ordem"), 0) FROM "menus" WHERE "moduloId" = 'seed-modulo-cadastros') + 1,
       true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-cadastros')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-amarracoes-produto', 'seed-menu-amarracoes-produto', 'Amarração de Produtos',
       'amarracoes-produto', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-amarracoes-produto')
ON CONFLICT ("codigo") DO NOTHING;

-- Perfis da Central de Notas (decisão do usuário, 2026-12-10): Administrador,
-- Diretor e Administrativo. A amarração é editável na tela (volta ao ERP), por
-- isso cadastrar/editar/excluir. Mesma lista em ADMINISTRATIVO_PERMISSOES.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", a.acao::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
CROSS JOIN (VALUES ('visualizar'), ('cadastrar'), ('editar'), ('excluir')) AS a(acao)
WHERE r."codigo" = 'amarracoes-produto'
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
