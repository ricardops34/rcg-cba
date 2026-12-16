-- Objetivos: registro de como cada um foi criado (manual, cópia, cálculo pelo
-- realizado, cópia automática do dia 1 ou integração) e com quais parâmetros.
ALTER TABLE "objetivos_vendedor_mes" ADD COLUMN "origem" TEXT;
ALTER TABLE "objetivos_vendedor_mes" ADD COLUMN "origemParametros" JSONB;

-- Dos antigos só dá para afirmar a integração; os demais ficam nulos e a tela
-- mostra "Não registrada" em vez de inventar.
UPDATE "objetivos_vendedor_mes"
   SET "origem" = 'integracao'
 WHERE "createdBy" LIKE 'integracao:%';

-- A trava de um objetivo por vendedor/mês contava também os excluídos: apagar
-- um lançamento errado e refazê-lo dava erro de duplicidade.
DROP INDEX "objetivos_vendedor_mes_empresaId_vendedorId_mes_ano_key";
CREATE UNIQUE INDEX "objetivos_vendedor_mes_empresaId_vendedorId_mes_ano_key"
  ON "objetivos_vendedor_mes"("empresaId", "vendedorId", "mes", "ano")
  WHERE "deletedAt" IS NULL;
