-- Fecha os lembretes "Retorno:" de orçamentos que o cliente já decidiu
-- (aprovado/recusado) ou que foram excluídos. O retorno existe para cobrar a
-- decisão; sem ela pendente, ficava "atrasado" na agenda e no resumo diário do
-- assistente. O código agora fecha na decisão e na exclusão; isto limpa o que
-- ficou para trás. Só dados, idempotente.
UPDATE "atividades" a
SET "concluida" = true,
    "dataConclusao" = now(),
    "updatedAt" = now()
FROM "orcamentos" o
WHERE o."id" = a."orcamentoId"
  AND a."concluida" = false
  AND a."deletedAt" IS NULL
  AND a."tipo" = 'ligacao'
  AND a."titulo" LIKE 'Retorno:%'
  AND (
    o."status" IN ('aprovado', 'recusado')
    OR o."deletedAt" IS NOT NULL
  );
