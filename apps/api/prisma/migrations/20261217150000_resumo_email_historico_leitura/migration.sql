-- Historico dos e-mails automaticos (usuario, 16/12/2026;
-- docs/planos/2026-12-03-resumo-por-email.md): quanto tempo guardar e a leitura.
-- `emailEnviadoId` liga a linha ao registro do envio (`emails_enviados`), onde a
-- abertura da imagem e gravada; sem FK, porque cada um tem a sua limpeza.
-- `comLeitura` = saiu com a imagem: sem ela, nao aberto nao quer dizer nada.
ALTER TABLE "resumo_email_envios" ADD COLUMN "emailEnviadoId" TEXT;
ALTER TABLE "resumo_email_envios" ADD COLUMN "comLeitura" BOOLEAN NOT NULL DEFAULT false;

INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'RESUMO_HISTORICO_MESES', 'numero'::"TipoParametro", 2, '6',
       'Resumo por e-mail: meses de histórico de envios guardados (1 a 60); o mais antigo é apagado', true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
