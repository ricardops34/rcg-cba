-- Resumo comercial por e-mail (docs/planos/2026-12-03-resumo-por-email.md):
-- histórico de envios, parâmetros por empresa e a tela Administração >
-- Resumo por e-mail.

CREATE TABLE "resumo_email_envios" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "vendedorId" TEXT,
    "publico" TEXT NOT NULL,
    "periodo" TEXT NOT NULL,
    "destino" TEXT,
    "status" TEXT NOT NULL,
    "erro" TEXT,
    "teste" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "resumo_email_envios_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "resumo_email_envios_empresaId_publico_usuarioId_periodo_key" ON "resumo_email_envios"("empresaId", "publico", "usuarioId", "periodo");
CREATE INDEX "resumo_email_envios_empresaId_createdAt_idx" ON "resumo_email_envios"("empresaId", "createdAt");
ALTER TABLE "resumo_email_envios" ADD CONSTRAINT "resumo_email_envios_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
GRANT SELECT, INSERT, UPDATE, DELETE ON "resumo_email_envios" TO plataforma_app;
ALTER TABLE "resumo_email_envios" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_resumo_email_envios ON "resumo_email_envios"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Parâmetros (o seed não roda em produção: entram aqui nas empresas
-- existentes). O envio nasce DESLIGADO: ligar é decisão de cada empresa.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p.parametro, p.tipo::"TipoParametro", p.tamanho, p.conteudo, p.descricao, true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RESUMO_EMAIL_ATIVO', 'booleano', NULL::int, 'false', 'Envia o resumo comercial por e-mail (Administração > Resumo por e-mail)'),
  ('RESUMO_VENDEDOR_ATIVO', 'booleano', NULL::int, 'true', 'Resumo por e-mail: envia ao vendedor o resumo da carteira dele'),
  ('RESUMO_SUPERVISOR_ATIVO', 'booleano', NULL::int, 'true', 'Resumo por e-mail: envia ao supervisor o resumo da equipe'),
  ('RESUMO_GERENTE_ATIVO', 'booleano', NULL::int, 'true', 'Resumo por e-mail: envia ao gerente o resumo da equipe'),
  ('RESUMO_DIRETORIA_ATIVO', 'booleano', NULL::int, 'false', 'Resumo por e-mail: envia o resumo da empresa a quem tem carteira completa e não é vendedor (diretoria)'),
  ('RESUMO_VENDEDOR_PERIODICIDADE', 'texto', 10, 'semanal', 'Resumo por e-mail do vendedor: diaria, semanal ou mensal'),
  ('RESUMO_VENDEDOR_DIA', 'numero', NULL::int, '1', 'Resumo por e-mail do vendedor: dia da semana (1 = segunda ... 7 = domingo) ou do mês (1 a 28)'),
  ('RESUMO_EQUIPE_PERIODICIDADE', 'texto', 10, 'semanal', 'Resumo por e-mail da equipe (supervisor, gerente, diretoria): diaria, semanal ou mensal'),
  ('RESUMO_EQUIPE_DIA', 'numero', NULL::int, '1', 'Resumo por e-mail da equipe: dia da semana (1 = segunda ... 7 = domingo) ou do mês (1 a 28)'),
  ('RESUMO_HORA', 'texto', 5, '07:00', 'Resumo por e-mail: hora do envio (HH:MM)'),
  ('RESUMO_SO_DIAS_UTEIS', 'booleano', NULL::int, 'true', 'Resumo por e-mail diário: não envia em fim de semana e feriado'),
  ('RESUMO_VENDEDOR_ITENS', 'texto', 200, 'metas,cobertura,leads,orcamentos,agenda', 'Resumo por e-mail do vendedor: itens (metas, cobertura, leads, orcamentos, atendimento, agenda)'),
  ('RESUMO_EQUIPE_ITENS', 'texto', 200, 'metas,cobertura,leads,orcamentos,atendimento', 'Resumo por e-mail da equipe: itens (metas, cobertura, leads, orcamentos, atendimento, agenda)'),
  ('RESUMO_COBERTURA_DIAS', 'numero', NULL::int, '30', 'Resumo por e-mail: janela da cobertura de carteira, em dias')
) AS p(parametro, tipo, tamanho, conteudo, descricao)
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;

-- Administração > Resumo por e-mail: só administradores (como Administração >
-- E-mail). Ids iguais aos de `catalogo-sistema.ts`; `WHERE EXISTS` protege a
-- base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-resumo-email', 'seed-modulo-administracao', 'Resumo por e-mail',
       'mail-check', '/admin/resumo-email', 99, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-administracao')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-resumo-email', 'seed-menu-resumo-email',
       'Resumo por e-mail', 'resumo-email', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-resumo-email')
ON CONFLICT ("codigo") DO NOTHING;

INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", a.acao::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
CROSS JOIN (VALUES ('visualizar'), ('editar')) AS a(acao)
WHERE r."codigo" = 'resumo-email'
  AND p."sistemaBase" = true
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
