-- Conversão automática pelo CNPJ (docs/planos/2026-11-20-prospeccao-leads-receita.md,
-- fase 5): o código agora liga o lead aberto ao cliente que surge com o mesmo
-- CNPJ (tela ou ERP). Isto converte o que já estava assim antes. Só dados,
-- idempotente.
WITH pares AS (
  SELECT DISTINCT ON (l."id") l."id" AS "leadId", l."empresaId", l."vendedorId", c."id" AS "clienteId"
  FROM "leads" l
  JOIN "clientes" c
    ON c."empresaId" = l."empresaId"
   AND c."cnpjCpf" = l."cnpj"
   AND c."deletedAt" IS NULL
  WHERE l."cnpj" IS NOT NULL
    AND length(l."cnpj") = 14
    AND l."clienteId" IS NULL
    AND l."situacao" IN ('novo', 'em_atendimento')
  ORDER BY l."id", c."createdAt"
),
convertidos AS (
  UPDATE "leads" l
  SET "clienteId" = p."clienteId",
      "situacao" = 'convertido',
      "convertidoEm" = now(),
      "updatedAt" = now()
  FROM pares p
  WHERE l."id" = p."leadId"
  RETURNING l."id", l."empresaId", l."vendedorId", l."clienteId"
)
INSERT INTO "lead_eventos" ("id", "empresaId", "leadId", "tipo", "vendedorId", "descricao", "detalhe", "createdAt")
SELECT gen_random_uuid()::text, "empresaId", "id", 'convertido', "vendedorId",
       'Virou cliente: já havia cliente com o mesmo CNPJ',
       jsonb_build_object('clienteId', "clienteId"), now()
FROM convertidos;
