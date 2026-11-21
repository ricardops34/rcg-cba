-- CRM > Mapa de Leads (docs/planos/2026-11-20-prospeccao-leads-receita.md,
-- decisão de 21/11/2026: "o mapa é para todos; a geração de lead e a
-- distribuição não são para os vendedores"). Menu e rotina com os mesmos ids e
-- códigos de `catalogo-sistema.ts`, idempotentes; o `WHERE EXISTS` protege a
-- base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-mapa-leads', 'seed-modulo-crm', 'Mapa de Leads',
       'map-pinned', '/comercial/mapa-leads', 99, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-crm')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-mapa-leads', 'seed-menu-mapa-leads',
       'Mapa de Leads', 'mapa-leads', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-mapa-leads')
ON CONFLICT ("codigo") DO NOTHING;

-- O mapa: Vendedor, Supervisor, Gerente, Diretor e administradores.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" = 'mapa-leads'
  AND (p."nome" IN ('Vendedor', 'Supervisor', 'Gerente', 'Diretor') OR p."sistemaBase" = true)
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;

-- O Vendedor passa a editar os leads dele (assumir, completar dados, descartar).
-- Distribuir continua da supervisão: a API recusa para quem não tem equipe.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'editar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" = 'leads'
  AND p."nome" = 'Vendedor'
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
