-- O menu Comercial > E-mails Enviados saiu (decisão do usuário, 07/12/2026): a
-- lista virou a aba E-mails da Posição de Cliente. A tabela `emails_enviados`
-- continua. Só apaga, então a base criada do zero passa sem efeito.
DELETE FROM "perfil_permissoes" WHERE "rotinaId" IN (SELECT "id" FROM "rotinas" WHERE "codigo" = 'emails-enviados');
DELETE FROM "empresa_rotinas" WHERE "rotinaId" IN (SELECT "id" FROM "rotinas" WHERE "codigo" = 'emails-enviados');
DELETE FROM "rotinas" WHERE "codigo" = 'emails-enviados';
DELETE FROM "empresa_menus" WHERE "menuId" = 'seed-menu-emails-enviados';
DELETE FROM "menus" WHERE "id" = 'seed-menu-emails-enviados';

-- Avisos do sino já gravados abriam a tela que saiu.
UPDATE "notificacoes" n
SET "rota" = '/comercial/posicao-cliente/' || e."clienteId" || '?aba=emails'
FROM "emails_enviados" e
WHERE n."rota" = '/comercial/emails-enviados'
  AND e."id" = n."referenciaId"
  AND e."clienteId" IS NOT NULL;
