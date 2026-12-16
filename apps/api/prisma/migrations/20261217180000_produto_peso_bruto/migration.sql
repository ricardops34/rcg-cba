-- Peso bruto do produto, calculado do CT-e quando ele transporta um produto so
-- (usuario, 16/12/2026; docs/planos/2026-12-16-peso-produto-cte.md).
ALTER TABLE "produtos" ADD COLUMN "pesoBruto" DOUBLE PRECISION;
ALTER TABLE "produtos" ADD COLUMN "pesoBrutoOrigem" TEXT;

-- O CT-e acha a nota de saida pela chave de acesso.
CREATE INDEX "notas_saida_empresaId_chaveNfe_idx" ON "notas_saida"("empresaId", "chaveNfe");
