-- NF-e de entrada emitida pela empresa (formulário próprio: devolução de venda
-- etc.) na Central de Notas (docs/planos/2026-12-17-central-notas-emissao-propria.md).
-- Tabela nova autorizada pelo usuário em 17/12/2026: guarda o XML autorizado
-- como a `nota_saida_xml` guarda o da saída. A SEFAZ não devolve à empresa a
-- nota que ela mesma emitiu, então o XML vem do TSS do ERP.

ALTER TABLE "notas_entrada"
  ADD COLUMN "formularioProprio" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "xmlRecebidoEm" TIMESTAMP(3),
  ADD COLUMN "protocoloNfe" TEXT,
  ADD COLUMN "situacaoNfe" TEXT;

-- F1_FORMUL é a 6ª parte da chave de integração
-- (FILIAL-DOC-SERIE-FORNECE-LOJA-FORMUL-TIPO).
UPDATE "notas_entrada"
   SET "formularioProprio" = true
 WHERE trim(split_part("chave", '-', 6)) = 'S';

CREATE INDEX "notas_entrada_empresaId_formularioProprio_dtEmissao_idx"
  ON "notas_entrada"("empresaId", "formularioProprio", "dtEmissao");

CREATE TABLE "nota_entrada_xml" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "notaEntradaId" TEXT NOT NULL,
    "conteudo" TEXT NOT NULL,
    "tamanhoBytes" INTEGER NOT NULL,
    "recebidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recebidoPor" TEXT,

    CONSTRAINT "nota_entrada_xml_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "nota_entrada_xml_notaEntradaId_key" ON "nota_entrada_xml"("notaEntradaId");
CREATE INDEX "nota_entrada_xml_empresaId_recebidoEm_idx" ON "nota_entrada_xml"("empresaId", "recebidoEm");

ALTER TABLE "nota_entrada_xml" ADD CONSTRAINT "nota_entrada_xml_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "nota_entrada_xml" ADD CONSTRAINT "nota_entrada_xml_notaEntradaId_fkey" FOREIGN KEY ("notaEntradaId") REFERENCES "notas_entrada"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "nota_entrada_xml" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_nota_entrada_xml ON "nota_entrada_xml"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));
