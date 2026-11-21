-- Prospecção: filtros da coleta (MEI, porte, rua, contato, abertura) e
-- coordenada aproximada (bairro/cidade) para o lead da Receita sem rua.
-- Só colunas novas em tabelas que já têm RLS.
ALTER TABLE "leads" ADD COLUMN "coordenadaAproximada" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "leads" ADD COLUMN "mei" BOOLEAN;
ALTER TABLE "lead_coletas" ADD COLUMN "foraDoFiltro" INTEGER NOT NULL DEFAULT 0;

-- O lead da Receita já guarda o JSON da fonte: o MEI sai dele.
UPDATE "leads"
SET "mei" = ("dadosReceita"->>'opcao_pelo_mei')::boolean
WHERE "origem" = 'receita'
  AND "dadosReceita"->>'opcao_pelo_mei' IN ('true', 'false');
