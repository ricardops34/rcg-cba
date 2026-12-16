-- Peso bruto do produto enviado ao ERP (usuario, 16/12/2026;
-- docs/planos/2026-12-16-peso-produto-cte.md).
ALTER TABLE "produtos" ADD COLUMN "pesoBrutoErp" TEXT;
ALTER TABLE "produtos" ADD COLUMN "pesoBrutoAlteradoEm" TIMESTAMP(3);
ALTER TABLE "produtos" ADD COLUMN "pesoBrutoErro" TEXT;
CREATE INDEX "produtos_empresaId_pesoBrutoErp_idx" ON "produtos"("empresaId", "pesoBrutoErp");

-- O que ja foi calculado ou digitado antes desta versao entra na fila.
UPDATE "produtos"
SET "pesoBrutoErp" = 'pendente', "pesoBrutoAlteradoEm" = date_trunc('milliseconds', now() AT TIME ZONE 'UTC')
WHERE "pesoBruto" > 0 AND "chave" IS NOT NULL AND "deletedAt" IS NULL;
