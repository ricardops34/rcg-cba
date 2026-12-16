-- Dashboard de Documentos e Dashboard de Fretes com item próprio no módulo
-- Administrativo (pedido do usuário, 2026-12-16;
-- docs/planos/2026-12-15-dashboards-administrativo.md). Espelha
-- prisma/catalogo-sistema.ts; os `WHERE EXISTS` protegem a base criada do zero,
-- em que o seed vem depois. Sem tabela nova.

-- Os dois entram no topo do módulo.
UPDATE "menus" m
SET "ordem" = v.ordem, "updatedAt" = now()
FROM (VALUES
  ('seed-menu-clientes-alteracoes', 3),
  ('seed-menu-central-notas', 4),
  ('seed-menu-notas-entrada', 5),
  ('seed-menu-pedidos-compra', 6),
  ('seed-menu-fornecedores', 7),
  ('seed-menu-transportadoras', 8),
  ('seed-menu-entregas', 9),
  ('seed-menu-fretes', 10),
  ('seed-menu-amarracoes-produto', 11),
  ('seed-menu-aniversariantes', 12),
  ('seed-menu-tes', 13),
  ('seed-menu-naturezas', 14),
  ('seed-menu-centros-custo', 15)
) AS v(id, ordem)
WHERE m."id" = v.id;

INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT v.id, 'seed-modulo-administrativo', v.nome, v.icone, v.rota, v.ordem, true, now(), now()
FROM (VALUES
  ('seed-menu-dashboard-documentos', 'Dashboard de Documentos', 'chart-column', '/administrativo/dashboard-documentos', 1),
  ('seed-menu-dashboard-fretes', 'Dashboard de Fretes', 'gauge', '/administrativo/dashboard-fretes', 2)
) AS v(id, nome, icone, rota, ordem)
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-administrativo')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT v.id, m."id", m."nome", v.codigo, true, now(), now()
FROM (VALUES
  ('seed-rotina-dashboard-documentos', 'seed-menu-dashboard-documentos', 'dashboard-documentos'),
  ('seed-rotina-dashboard-fretes', 'seed-menu-dashboard-fretes', 'dashboard-fretes')
) AS v(id, menu, codigo)
JOIN "menus" m ON m."id" = v.menu
ON CONFLICT ("codigo") DO NOTHING;

-- Plano que lista menu a menu: cada dashboard acompanha a tela de onde saiu.
INSERT INTO "plano_menus" ("planoId", "menuId")
SELECT pm."planoId", v.novo
FROM (VALUES
  ('seed-menu-central-notas', 'seed-menu-dashboard-documentos'),
  ('seed-menu-fretes', 'seed-menu-dashboard-fretes')
) AS v(origem, novo)
JOIN "plano_menus" pm ON pm."menuId" = v.origem
JOIN "menus" m ON m."id" = v.novo
ON CONFLICT DO NOTHING;

-- Quem já via o dashboard dentro da Central ou de Fretes continua vendo.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), pp."perfilId", novo."id", 'visualizar'::"Acao", true, now(), now()
FROM (VALUES
  ('central-notas', 'dashboard-documentos'),
  ('fretes', 'dashboard-fretes')
) AS v(origem, novo)
JOIN "rotinas" origem ON origem."codigo" = v.origem
JOIN "rotinas" novo ON novo."codigo" = v.novo
JOIN "perfil_permissoes" pp ON pp."rotinaId" = origem."id"
  AND pp."acao" = 'visualizar' AND pp."permitido"
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
