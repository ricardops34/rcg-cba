-- Documento da Central cancelado na SEFAZ que já foi ao ERP: aviso no sino e
-- por e-mail, e lembrete diário enquanto seguir classificado (usuário, 17/12/2026).
ALTER TYPE "NotificacaoTipo" ADD VALUE IF NOT EXISTS 'documento_cancelado_erp';

ALTER TABLE "documentos_recebidos" ADD COLUMN "canceladoAvisoEm" TIMESTAMP(3);

-- Os cancelados de antes não viram aviso de uma vez. Os que seguem
-- classificados no ERP entram no lembrete diário do mesmo jeito.
UPDATE "documentos_recebidos" SET "canceladoAvisoEm" = now()
WHERE "situacaoSefaz" IN ('cancelada', 'substituida', 'denegada');

-- Nasce ligado, para quem já recebe algum e-mail da Central. Sem ninguém
-- escolhido, nada sai, e o que for cancelado espera a escolha.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'RESUMO_CENTRAL_CANCELADAS_ATIVO', 'booleano'::"TipoParametro", NULL, 'true',
       'Central de Notas: avisa no sino e por e-mail o documento cancelado na SEFAZ que já foi ao ERP, e repete por dia útil enquanto estiver classificado', true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;

INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'RESUMO_CENTRAL_USUARIOS_CANCELADAS', 'texto'::"TipoParametro", NULL,
       coalesce((
         SELECT string_agg(DISTINCT btrim(u.id), ',')
         FROM "parametros_empresa" p
         CROSS JOIN LATERAL unnest(string_to_array(p."conteudo", ',')) AS u(id)
         WHERE p."empresaId" = e."id"
           AND p."deletedAt" IS NULL
           AND p."parametro" IN ('RESUMO_CENTRAL_USUARIOS', 'RESUMO_CENTRAL_USUARIOS_NFE', 'RESUMO_CENTRAL_USUARIOS_CTE', 'RESUMO_CENTRAL_USUARIOS_NFSE')
           AND btrim(u.id) <> ''
       ), ''),
       'Central de Notas: quem é avisado do documento cancelado já enviado ao ERP (escolha em Administração > Resumo por e-mail)', true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
