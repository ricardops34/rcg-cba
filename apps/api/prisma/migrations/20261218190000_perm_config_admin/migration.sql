-- Documentos Fiscais e Entregas e Fretes (páginas de configuração de
-- Administração, 17/12/2026): concede as 9 ações aos perfis de administração
-- (critério `sistemaBase`, ver "Migration que concede permissão" em
-- migrations/README.md). Regra do usuário (18/12/2026): tela nova já sai
-- liberada para o perfil de Administradores; os demais perfis ficam para a
-- tela de Perfis.
--
-- Cria menu e rotina com os mesmos ids do `catalogo-sistema.ts` quando ainda
-- não existem, porque o deploy roda `migrate deploy` antes do
-- `sincronizar-catalogo` (modelo: 20260902120000_perm_meus_atendimentos). O
-- `WHERE EXISTS` deixa a criação de uma base do zero para o seed.
INSERT INTO "menus" ("id", "moduloId", "menuPaiId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT v.id, 'seed-modulo-administracao', g."id", v.nome, v.icone, v.rota, v.ordem, true, now(), now()
FROM (VALUES
  ('seed-menu-documentos-fiscais', 'Documentos Fiscais', 'file-text', '/admin/documentos-fiscais', 11),
  ('seed-menu-entregas-config', 'Entregas e Fretes', 'truck', '/admin/entregas', 12)
) AS v(id, nome, icone, rota, ordem)
LEFT JOIN "menus" g ON g."id" = 'seed-grupo-integracoes'
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-administracao')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT v.id, v."menuId", v.nome, v.codigo, true, now(), now()
FROM (VALUES
  ('seed-rotina-documentos-fiscais', 'seed-menu-documentos-fiscais', 'Documentos Fiscais', 'documentos-fiscais'),
  ('seed-rotina-entregas-config', 'seed-menu-entregas-config', 'Entregas e Fretes', 'entregas-config')
) AS v(id, "menuId", nome, codigo)
JOIN "menus" m ON m."id" = v."menuId"
ON CONFLICT ("codigo") DO NOTHING;

INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", a."acao"::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
CROSS JOIN (
  VALUES ('visualizar'), ('cadastrar'), ('editar'), ('excluir'),
         ('importar'), ('exportar'), ('aprovar'), ('cancelar'), ('bloquear')
) AS a("acao")
WHERE r."codigo" IN ('documentos-fiscais', 'entregas-config')
  AND p."sistemaBase" = true
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
