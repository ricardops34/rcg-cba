-- Documentos Fiscais e Entregas e Fretes (páginas de configuração de
-- Administração, 17/12/2026) foram criados só pelo catálogo, e o catálogo não
-- mexe em plano. Em plano que lista menu a menu, menu que não está na lista
-- some até do administrador — foi o que aconteceu na produção (18/12/2026).
-- Acompanham a tela Integração, do mesmo grupo: quem tem uma, tem as outras.
-- O JOIN em "menus" deixa a migration inofensiva numa base onde o catálogo
-- ainda não criou os dois. Plano sem lista não esconde nada e não muda.
INSERT INTO "plano_menus" ("planoId", "menuId")
SELECT pm."planoId", m."id"
FROM "plano_menus" pm
JOIN "menus" m ON m."id" IN ('seed-menu-documentos-fiscais', 'seed-menu-entregas-config')
WHERE pm."menuId" = 'seed-menu-integracao'
ON CONFLICT DO NOTHING;
