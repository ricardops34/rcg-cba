-- Central de Notas, fase 1c (2026-12-10, docs/planos/2026-12-10-central-de-notas.md):
-- espelho do pedido de compra (SC7), cabeçalho e itens. Read-only: entra e sai
-- só por /integracao/pedidos-compra.

-- CreateTable
CREATE TABLE "pedidos_compra" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT,
    "codigoErp" TEXT,
    "fornecedorId" TEXT,
    "condicaoPagamentoId" TEXT,
    "numero" TEXT NOT NULL,
    "dtEmissao" DATE,
    "liberado" BOOLEAN,
    "vlrTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "situacao" TEXT NOT NULL DEFAULT 'aberto',
    "observacao" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "pedidos_compra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pedidos_compra_itens" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "pedidoCompraId" TEXT NOT NULL,
    "chave" TEXT,
    "produtoId" TEXT,
    "armazemId" TEXT,
    "centroCustoId" TEXT,
    "item" TEXT,
    "quantidade" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quantidadeEntregue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "precoUnitario" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "vlrTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "dtEntrega" DATE,
    "residuo" BOOLEAN NOT NULL DEFAULT false,
    "encerrado" BOOLEAN NOT NULL DEFAULT false,
    "saldo" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "pedidos_compra_itens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pedidos_compra_empresaId_numero_idx" ON "pedidos_compra"("empresaId", "numero");

-- CreateIndex
CREATE INDEX "pedidos_compra_empresaId_fornecedorId_situacao_idx" ON "pedidos_compra"("empresaId", "fornecedorId", "situacao");

-- CreateIndex
CREATE INDEX "pedidos_compra_empresaId_dtEmissao_idx" ON "pedidos_compra"("empresaId", "dtEmissao");

-- CreateIndex
CREATE UNIQUE INDEX "pedidos_compra_empresaId_chave_key" ON "pedidos_compra"("empresaId", "chave");

-- CreateIndex
CREATE INDEX "pedidos_compra_itens_pedidoCompraId_idx" ON "pedidos_compra_itens"("pedidoCompraId");

-- CreateIndex
CREATE INDEX "pedidos_compra_itens_empresaId_produtoId_idx" ON "pedidos_compra_itens"("empresaId", "produtoId");

-- CreateIndex
CREATE UNIQUE INDEX "pedidos_compra_itens_pedidoCompraId_chave_key" ON "pedidos_compra_itens"("pedidoCompraId", "chave");

-- AddForeignKey
ALTER TABLE "pedidos_compra" ADD CONSTRAINT "pedidos_compra_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra" ADD CONSTRAINT "pedidos_compra_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "fornecedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra" ADD CONSTRAINT "pedidos_compra_condicaoPagamentoId_fkey" FOREIGN KEY ("condicaoPagamentoId") REFERENCES "condicoes_pagamento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra_itens" ADD CONSTRAINT "pedidos_compra_itens_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra_itens" ADD CONSTRAINT "pedidos_compra_itens_pedidoCompraId_fkey" FOREIGN KEY ("pedidoCompraId") REFERENCES "pedidos_compra"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra_itens" ADD CONSTRAINT "pedidos_compra_itens_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "produtos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra_itens" ADD CONSTRAINT "pedidos_compra_itens_armazemId_fkey" FOREIGN KEY ("armazemId") REFERENCES "armazens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pedidos_compra_itens" ADD CONSTRAINT "pedidos_compra_itens_centroCustoId_fkey" FOREIGN KEY ("centroCustoId") REFERENCES "centros_custo"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row-Level Security por empresa (multi-tenant), consistente com as demais tabelas de negócio.
ALTER TABLE "pedidos_compra" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_pedidos_compra ON "pedidos_compra"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "pedidos_compra_itens" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_pedidos_compra_itens ON "pedidos_compra_itens"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Cadastros > Pedidos de Compra. Id igual ao de `catalogo-sistema.ts`.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-pedidos-compra', 'seed-modulo-cadastros', 'Pedidos de Compra', 'shopping-cart',
       '/cadastros/pedidos-compra',
       (SELECT COALESCE(MAX("ordem"), 0) FROM "menus" WHERE "moduloId" = 'seed-modulo-cadastros') + 1,
       true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-cadastros')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-pedidos-compra', 'seed-menu-pedidos-compra', 'Pedidos de Compra',
       'pedidos-compra', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-pedidos-compra')
ON CONFLICT ("codigo") DO NOTHING;

-- Perfis da Central de Notas (decisão do usuário, 2026-12-10). Espelho do ERP:
-- só visualizar. Mesma lista em ADMINISTRATIVO_PERMISSOES.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" = 'pedidos-compra'
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
