-- Central de Notas, fase 2a (docs/planos/2026-12-10-central-de-notas.md):
-- documentos fiscais recebidos (NF-e, CT-e), itens e o XML em tabela
-- acessória. Menu Cadastros > Central de Notas e a rotina central-notas.

-- CreateTable
CREATE TABLE "documentos_recebidos" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "modelo" TEXT NOT NULL,
    "numero" TEXT,
    "serie" TEXT,
    "dtEmissao" DATE,
    "emitenteDocumento" TEXT,
    "emitenteNome" TEXT,
    "emitenteUf" TEXT,
    "fornecedorId" TEXT,
    "clienteId" TEXT,
    "destinatarioDocumento" TEXT,
    "destinatarioNome" TEXT,
    "naturezaOperacao" TEXT,
    "tipoNf" TEXT,
    "cfop" TEXT,
    "valorTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorProdutos" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorDesconto" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorFrete" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorIcms" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorIcmsSt" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorIpi" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "protocolo" TEXT,
    "situacaoSefaz" TEXT,
    "situacao" TEXT NOT NULL DEFAULT 'recebido',
    "motivoIgnorado" TEXT,
    "ignoradoPor" TEXT,
    "ignoradoEm" TIMESTAMP(3),
    "origem" TEXT NOT NULL,
    "temXml" BOOLEAN NOT NULL DEFAULT true,
    "documentosReferenciados" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "papelFrete" TEXT,
    "notaEntradaId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "documentos_recebidos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documentos_recebidos_itens" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "numeroItem" INTEGER NOT NULL,
    "codigo" TEXT,
    "descricao" TEXT,
    "ean" TEXT,
    "ncm" TEXT,
    "cfop" TEXT,
    "cst" TEXT,
    "unidade" TEXT,
    "quantidade" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorUnitario" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorDesconto" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "baseIcms" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "aliquotaIcms" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorIcms" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorIcmsSt" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "aliquotaIpi" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorIpi" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pedidoNumero" TEXT,
    "pedidoItem" TEXT,

    CONSTRAINT "documentos_recebidos_itens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documento_recebido_xml" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "conteudo" TEXT NOT NULL,
    "tamanhoBytes" INTEGER NOT NULL,
    "recebidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recebidoPor" TEXT,

    CONSTRAINT "documento_recebido_xml_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documentos_recebidos_empresaId_dtEmissao_idx" ON "documentos_recebidos"("empresaId", "dtEmissao");

-- CreateIndex
CREATE INDEX "documentos_recebidos_empresaId_fornecedorId_idx" ON "documentos_recebidos"("empresaId", "fornecedorId");

-- CreateIndex
CREATE INDEX "documentos_recebidos_empresaId_notaEntradaId_idx" ON "documentos_recebidos"("empresaId", "notaEntradaId");

-- CreateIndex
CREATE UNIQUE INDEX "documentos_recebidos_empresaId_chave_key" ON "documentos_recebidos"("empresaId", "chave");

-- CreateIndex
CREATE INDEX "documentos_recebidos_itens_empresaId_idx" ON "documentos_recebidos_itens"("empresaId");

-- CreateIndex
CREATE UNIQUE INDEX "documentos_recebidos_itens_documentoId_numeroItem_key" ON "documentos_recebidos_itens"("documentoId", "numeroItem");

-- CreateIndex
CREATE UNIQUE INDEX "documento_recebido_xml_documentoId_key" ON "documento_recebido_xml"("documentoId");

-- CreateIndex
CREATE INDEX "documento_recebido_xml_empresaId_idx" ON "documento_recebido_xml"("empresaId");

-- CreateIndex
CREATE INDEX "notas_entrada_empresaId_chaveNfe_idx" ON "notas_entrada"("empresaId", "chaveNfe");

-- AddForeignKey
ALTER TABLE "documentos_recebidos" ADD CONSTRAINT "documentos_recebidos_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_recebidos" ADD CONSTRAINT "documentos_recebidos_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "fornecedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_recebidos" ADD CONSTRAINT "documentos_recebidos_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_recebidos" ADD CONSTRAINT "documentos_recebidos_notaEntradaId_fkey" FOREIGN KEY ("notaEntradaId") REFERENCES "notas_entrada"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_recebidos_itens" ADD CONSTRAINT "documentos_recebidos_itens_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_recebidos_itens" ADD CONSTRAINT "documentos_recebidos_itens_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "documentos_recebidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documento_recebido_xml" ADD CONSTRAINT "documento_recebido_xml_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documento_recebido_xml" ADD CONSTRAINT "documento_recebido_xml_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "documentos_recebidos"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- RLS: as três tabelas têm empresaId (apps/api/prisma/migrations/README.md).
ALTER TABLE "documentos_recebidos" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_documentos_recebidos ON "documentos_recebidos"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "documentos_recebidos_itens" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_documentos_recebidos_itens ON "documentos_recebidos_itens"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

ALTER TABLE "documento_recebido_xml" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_documento_recebido_xml ON "documento_recebido_xml"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Cadastros > Central de Notas. Id igual ao de `catalogo-sistema.ts`.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-central-notas', 'seed-modulo-cadastros', 'Central de Notas', 'inbox',
       '/cadastros/central-notas',
       (SELECT COALESCE(MAX("ordem"), 0) FROM "menus" WHERE "moduloId" = 'seed-modulo-cadastros') + 1,
       true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-cadastros')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-central-notas', 'seed-menu-central-notas', 'Central de Notas',
       'central-notas', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-central-notas')
ON CONFLICT ("codigo") DO NOTHING;

-- Perfis da Central (decisão do usuário, 2026-12-10). visualizar = lista,
-- detalhe e XML; cadastrar = enviar XML; editar = ignorar/reativar. Mesma
-- lista em ADMINISTRATIVO_PERMISSOES.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", a.acao::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
CROSS JOIN (VALUES ('visualizar'), ('cadastrar'), ('editar')) AS a(acao)
WHERE r."codigo" = 'central-notas'
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
