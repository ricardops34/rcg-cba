-- Comercial > Oportunidades da Carteira (03/12/2026): a lista dos clientes que
-- o resumo por e-mail só conta (LGPD: o nome fica no sistema). Vendedor vê a
-- carteira dele; supervisão, a equipe (o recorte é do servidor). Ids iguais
-- aos de `catalogo-sistema.ts`; `WHERE EXISTS` protege a base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-oportunidades-carteira', 'seed-modulo-comercial', 'Oportunidades da Carteira',
       'target', '/comercial/oportunidades-carteira', 99, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-comercial')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-oportunidades-carteira', 'seed-menu-oportunidades-carteira',
       'Oportunidades da Carteira', 'oportunidades-carteira', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-oportunidades-carteira')
ON CONFLICT ("codigo") DO NOTHING;

INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" = 'oportunidades-carteira'
  AND (p."nome" IN ('Vendedor', 'Supervisor', 'Gerente', 'Diretor') OR p."sistemaBase" = true)
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
