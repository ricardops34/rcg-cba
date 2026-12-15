-- O Gerente aprova as alterações de cadastro de cliente (decisão do usuário,
-- 2026-12-15). Com esta permissão a edição dele grava sem passar pela fila, e
-- fica registrada em cliente_alteracoes e no histórico do cliente. Espelha
-- GERENTE_PERMISSOES em prisma/catalogo-sistema.ts.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'aprovar'::"Acao", true, now(), now()
FROM "rotinas" r
JOIN "perfis" p ON p."deletedAt" IS NULL AND p."nome" = 'Gerente'
WHERE r."codigo" = 'clientes'
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
