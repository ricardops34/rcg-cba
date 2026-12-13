-- Central de Notas: documento recebido sem nota de entrada com a mesma chave
-- passa a casar com a nota de entrada SEM chave (F1_CHVNFE vazio) do mesmo
-- emitente, número e série (pedido do usuário, 2026-12-12). Daqui em diante
-- o casamento é feito pela aplicação (religar-nota-entrada.ts); esta
-- migration só religa o que já está gravado. Mesma regra, mesma normalização
-- (sem espaços e sem zeros à esquerda; vazio = '0').
UPDATE "documentos_recebidos" d
   SET "notaEntradaId" = n."id", "updatedAt" = now()
  FROM (
    SELECT dr."id" AS documento_id,
           (SELECT ne."id" FROM "notas_entrada" ne
             WHERE ne."empresaId" = dr."empresaId"
               AND ne."deletedAt" IS NULL
               AND coalesce(ne."chaveNfe", '') = ''
               AND (EXISTS (SELECT 1 FROM "fornecedores" f
                             WHERE f."id" = ne."fornecedorId" AND f."cnpjCpf" = dr."emitenteDocumento")
                 OR EXISTS (SELECT 1 FROM "clientes" c
                             WHERE c."id" = ne."clienteId" AND c."cnpjCpf" = dr."emitenteDocumento"))
               AND coalesce(nullif(ltrim(btrim(coalesce(ne."numero", '')), '0'), ''), '0')
                 = coalesce(nullif(ltrim(btrim(coalesce(dr."numero", '')), '0'), ''), '0')
               AND coalesce(nullif(ltrim(btrim(coalesce(ne."serie", '')), '0'), ''), '0')
                 = coalesce(nullif(ltrim(btrim(coalesce(dr."serie", '')), '0'), ''), '0')
             ORDER BY ne."createdAt"
             LIMIT 1) AS "id"
      FROM "documentos_recebidos" dr
     WHERE dr."notaEntradaId" IS NULL
       AND dr."deletedAt" IS NULL
       AND dr."emitenteDocumento" IS NOT NULL
       AND dr."numero" IS NOT NULL
  ) n
 WHERE d."id" = n.documento_id
   AND n."id" IS NOT NULL;
