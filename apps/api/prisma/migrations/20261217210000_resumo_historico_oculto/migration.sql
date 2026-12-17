-- Historico dos e-mails automaticos (usuario, 16/12/2026;
-- docs/planos/2026-12-03-resumo-por-email.md): o envio de hoje tambem se exclui.
-- A linha some da tela e fica so como trava contra reenvio ate o dia seguinte.
ALTER TABLE "resumo_email_envios" ADD COLUMN "ocultoEm" TIMESTAMP(3);

-- O controle de leitura so virava parametro ao salvar a tela de e-mail. Nasce
-- desligado, que e o padrao do codigo.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'EMAIL_ABERTURA_EQUIPE', 'booleano'::"TipoParametro", NULL::integer, 'false',
       'Registra data e hora de abertura dos e-mails da equipe, por uma imagem no e-mail (true/false)', true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
