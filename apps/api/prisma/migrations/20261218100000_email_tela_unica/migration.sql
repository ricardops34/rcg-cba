-- E-mail numa tela só (docs/planos/2026-12-17-menu-administracao-grupos.md): os
-- envios automáticos viraram aba de Administração > E-mail. A rotina
-- `resumo-email` continua a mesma, com as permissões já dadas; muda o menu em
-- que ela fica e o nome. O sincronizar-catalogo não altera rotina que já existe.
UPDATE "rotinas"
   SET "menuId" = 'seed-menu-email', "nome" = 'E-mails automáticos', "updatedAt" = now()
 WHERE "codigo" = 'resumo-email'
   AND EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-email');

UPDATE "menus"
   SET "deletedAt" = now(), "ativo" = false, "updatedAt" = now()
 WHERE "id" = 'seed-menu-resumo-email'
   AND "deletedAt" IS NULL
   AND EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-email');
