-- Posição de Cliente completa para o Administrativo, em todos os clientes
-- (decisão do usuário, 2026-12-15).
--
-- O perfil já via a carteira inteira (carteiraCompleta), mas não tinha a
-- rotina. Além dela, entram as que a tela usa: orçamentos (listar, criar e
-- editar) e atividades (ver e registrar o histórico de atendimento). Fica de
-- fora `orcamentos.aprovar`: liberar desconto é só do superior do vendedor.
--
-- Por nome, como 20261116120000: pega o perfil global e o de cada grupo
-- econômico. Espelha ADMINISTRATIVO_PERMISSOES em `catalogo-sistema.ts`.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", x."acao"::"Acao", true, now(), now()
FROM (VALUES
  ('posicao-cliente', 'visualizar'),
  ('orcamentos', 'visualizar'),
  ('orcamentos', 'cadastrar'),
  ('orcamentos', 'editar'),
  ('atividades', 'visualizar'),
  ('atividades', 'cadastrar')
) AS x("codigo", "acao")
JOIN "rotinas" r ON r."codigo" = x."codigo"
JOIN "perfis" p ON p."nome" = 'Administrativo' AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO UPDATE
SET "permitido" = true, "updatedAt" = now();

-- A carteira inteira vem desta marca. O seed não a gravava, então base criada
-- do zero depois de 30/09/2026 pode estar sem ela.
UPDATE "perfis" SET "carteiraCompleta" = true, "updatedAt" = now()
WHERE "nome" = 'Administrativo' AND "deletedAt" IS NULL AND "carteiraCompleta" = false;
