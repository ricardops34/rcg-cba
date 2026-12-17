-- Grupo Econômico virou aba de Administração > Empresas
-- (docs/planos/2026-12-17-menu-administracao-grupos.md). A rotina e as
-- permissões continuam; muda só o menu em que ela fica.
UPDATE "rotinas"
   SET "menuId" = 'seed-menu-empresas', "updatedAt" = now()
 WHERE "codigo" = 'grupo-economico'
   AND EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-empresas');

UPDATE "menus"
   SET "deletedAt" = now(), "ativo" = false, "updatedAt" = now()
 WHERE "id" = 'seed-menu-grupo-economico'
   AND "deletedAt" IS NULL
   AND EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-empresas');
