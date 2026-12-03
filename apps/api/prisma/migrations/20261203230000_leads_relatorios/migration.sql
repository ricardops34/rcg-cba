-- CRM > Relatórios de Leads (docs/planos/2026-12-03-trabalhar-o-lead.md, Fase 4).
-- Decisão do usuário (03/12/2026): relatórios gerenciais só para supervisores e
-- gerentes — o Vendedor não recebe. A API confere também que quem pede
-- distribui (tem equipe ou não tem limite de carteira). Menu e rotina com os
-- mesmos ids e códigos de `catalogo-sistema.ts`; o `WHERE EXISTS` protege a
-- base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-leads-relatorios', 'seed-modulo-crm', 'Relatórios de Leads',
       'chart-column', '/comercial/leads/relatorios', 100, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-crm')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-leads-relatorios', 'seed-menu-leads-relatorios',
       'Relatórios de Leads', 'leads-relatorios', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-leads-relatorios')
ON CONFLICT ("codigo") DO NOTHING;

-- Supervisor, Gerente, Diretor e administradores (perfil base).
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" = 'leads-relatorios'
  AND (p."nome" IN ('Supervisor', 'Gerente', 'Diretor') OR p."sistemaBase" = true)
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
