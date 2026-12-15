-- Módulo Administrativo e rotina Fretes (pedido do usuário, 2026-12-15;
-- docs/planos/2026-12-15-modulo-administrativo.md e
-- 2026-12-15-fretes-contratados.md). Espelha prisma/catalogo-sistema.ts; o
-- `WHERE EXISTS` protege a base criada do zero, em que o seed vem depois.

INSERT INTO "modulos" ("id", "nome", "icone", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-modulo-administrativo', 'Administrativo', 'clipboard-list', 6, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos")
ON CONFLICT ("id") DO NOTHING;

UPDATE "modulos" SET "ordem" = 7, "updatedAt" = now() WHERE "id" = 'seed-modulo-relatorios';

-- As rotinas continuam as mesmas, com as permissões que já têm: só o módulo do
-- menu muda, e a rota de Entregas (a antiga redireciona, no next.config).
UPDATE "menus" m
SET "moduloId" = 'seed-modulo-administrativo', "ordem" = v.ordem, "updatedAt" = now()
FROM (VALUES
  ('seed-menu-clientes-alteracoes', 1),
  ('seed-menu-central-notas', 2),
  ('seed-menu-notas-entrada', 3),
  ('seed-menu-pedidos-compra', 4),
  ('seed-menu-fornecedores', 5),
  ('seed-menu-transportadoras', 6),
  ('seed-menu-entregas', 7),
  ('seed-menu-amarracoes-produto', 9),
  ('seed-menu-aniversariantes', 10),
  ('seed-menu-tes', 11),
  ('seed-menu-naturezas', 12),
  ('seed-menu-centros-custo', 13)
) AS v(id, ordem)
WHERE m."id" = v.id;

UPDATE "menus" SET "rota" = '/administrativo/entregas', "icone" = 'package-check'
WHERE "id" = 'seed-menu-entregas';

INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-fretes', 'seed-modulo-administrativo', 'Fretes', 'receipt-text', '/administrativo/fretes', 8, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-administrativo')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-fretes', 'seed-menu-fretes', 'Fretes', 'fretes', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-fretes')
ON CONFLICT ("codigo") DO NOTHING;

-- Plano e empresa decidem por módulo: quem tem Cadastros já tinha estas telas,
-- e sem a linha do módulo novo elas sumiriam.
INSERT INTO "plano_modulos" ("planoId", "moduloId")
SELECT "planoId", 'seed-modulo-administrativo' FROM "plano_modulos"
WHERE "moduloId" = 'seed-modulo-cadastros'
ON CONFLICT DO NOTHING;

INSERT INTO "empresa_modulos" ("id", "empresaId", "moduloId", "ativo", "telaPequena", "createdAt", "updatedAt")
SELECT gen_random_uuid(), "empresaId", 'seed-modulo-administrativo', "ativo", "telaPequena", now(), now()
FROM "empresa_modulos"
WHERE "moduloId" = 'seed-modulo-cadastros'
ON CONFLICT ("empresaId", "moduloId") DO NOTHING;

-- Plano que lista menu a menu e já inclui a Central de Notas ganha Fretes.
INSERT INTO "plano_menus" ("planoId", "menuId")
SELECT "planoId", 'seed-menu-fretes' FROM "plano_menus"
WHERE "menuId" = 'seed-menu-central-notas'
ON CONFLICT DO NOTHING;

-- Os perfis que já acessam a Central de Notas, onde estão os CT-e.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "rotinas" r
JOIN "perfis" p ON p."deletedAt" IS NULL
  AND p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
WHERE r."codigo" = 'fretes'
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;

-- "Entregas não é uma rotina para a equipe de vendas" (usuário, 2026-12-15).
-- O andamento da entrega no orçamento não usa esta permissão e continua.
DELETE FROM "perfil_permissoes" pp
USING "perfis" p, "rotinas" r
WHERE pp."perfilId" = p."id" AND pp."rotinaId" = r."id"
  AND r."codigo" = 'entregas'
  AND p."nome" IN ('Vendedor', 'Supervisor', 'Gerente');

-- Carga declarada no CT-e, para as estatísticas de frete. O histórico é lido do
-- XML guardado, na primeira consulta da tela.
ALTER TABLE "documentos_recebidos"
  ADD COLUMN "pesoKg" DOUBLE PRECISION,
  ADD COLUMN "volumes" DOUBLE PRECISION,
  ADD COLUMN "cubagemM3" DOUBLE PRECISION;
