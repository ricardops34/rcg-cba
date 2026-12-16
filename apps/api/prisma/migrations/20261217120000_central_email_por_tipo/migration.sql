-- E-mail da Central de Notas, um por tipo de documento (usuário, 16/12/2026;
-- docs/planos/2026-12-15-resumo-email-central.md): cada tipo tem os seus
-- destinatários. Só parâmetros novos. NF-e e CT-e começam com quem já recebia;
-- a NFS-e, que não ia no e-mail, começa sem ninguém. RESUMO_CENTRAL_USUARIOS
-- segue valendo para o e-mail mensal. `updatedAt` copiado: a data da alteração
-- decide se o envio do dia sai, e a migration não é alteração de ninguém.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), u."empresaId", p.parametro, 'texto'::"TipoParametro", NULL,
       CASE WHEN p.herda THEN u."conteudo" ELSE '' END, p.descricao, true, now(), u."updatedAt"
FROM "parametros_empresa" u
CROSS JOIN (VALUES
  ('RESUMO_CENTRAL_USUARIOS_NFE', true, 'E-mail da Central de Notas: quem recebe o das NF-e (escolha em Administração > Resumo por e-mail)'),
  ('RESUMO_CENTRAL_USUARIOS_CTE', true, 'E-mail da Central de Notas: quem recebe o dos CT-e (escolha em Administração > Resumo por e-mail)'),
  ('RESUMO_CENTRAL_USUARIOS_NFSE', false, 'E-mail da Central de Notas: quem recebe o das NFS-e (escolha em Administração > Resumo por e-mail)')
) AS p(parametro, herda, descricao)
WHERE u."parametro" = 'RESUMO_CENTRAL_USUARIOS' AND u."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;

UPDATE "parametros_empresa" SET "descricao" = 'E-mail da Central de Notas: NF-e, CT-e e NFS-e recebidos desde o último dia útil, um e-mail por tipo, com o impresso e o XML'
WHERE "parametro" = 'RESUMO_CENTRAL_ATIVO';
UPDATE "parametros_empresa" SET "descricao" = 'E-mail mensal da Central de Notas (sem lançamento no ERP): quem recebe (escolha em Administração > Resumo por e-mail)'
WHERE "parametro" = 'RESUMO_CENTRAL_USUARIOS';
