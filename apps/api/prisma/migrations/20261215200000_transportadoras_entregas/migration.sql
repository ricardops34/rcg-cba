-- Cadastro de Transportadoras e tela Entregas
-- (docs/planos/2026-12-15-transportadoras-e-entregas.md). Tabela nova
-- autorizada pelo usuário em 15/12/2026: é o espelho da SA4. `prazoEntregaDias`
-- é da plataforma; a integração nunca o toca.

CREATE TABLE "transportadoras" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT,
    "codigoErp" TEXT,
    "nome" TEXT NOT NULL,
    "nomeFantasia" TEXT,
    "cnpjCpf" TEXT,
    "inscricaoEstadual" TEXT,
    "contato" TEXT,
    "email" TEXT,
    "telefone" TEXT,
    "endereco" TEXT,
    "bairro" TEXT,
    "municipio" TEXT,
    "uf" TEXT,
    "cep" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "prazoEntregaDias" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedBy" TEXT,

    CONSTRAINT "transportadoras_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "transportadoras_empresaId_chave_key" ON "transportadoras"("empresaId", "chave");
CREATE INDEX "transportadoras_empresaId_codigoErp_idx" ON "transportadoras"("empresaId", "codigoErp");
CREATE INDEX "transportadoras_empresaId_cnpjCpf_idx" ON "transportadoras"("empresaId", "cnpjCpf");

ALTER TABLE "transportadoras" ADD CONSTRAINT "transportadoras_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "transportadoras" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_transportadoras ON "transportadoras"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Menus, rotinas e permissões (espelham prisma/catalogo-sistema.ts).
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT m.id, m.modulo, m.nome, m.icone, m.rota,
       (SELECT COALESCE(MAX(x."ordem"), 0) FROM "menus" x WHERE x."moduloId" = m.modulo) + 1,
       true, now(), now()
FROM (VALUES
  ('seed-menu-transportadoras', 'seed-modulo-cadastros', 'Transportadoras', 'truck', '/cadastros/transportadoras'),
  ('seed-menu-entregas', 'seed-modulo-comercial', 'Entregas', 'truck', '/comercial/entregas')
) AS m(id, modulo, nome, icone, rota)
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = m.modulo)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT r.id, r.menu, r.nome, r.codigo, true, now(), now()
FROM (VALUES
  ('seed-rotina-transportadoras', 'seed-menu-transportadoras', 'Transportadoras', 'transportadoras'),
  ('seed-rotina-entregas', 'seed-menu-entregas', 'Entregas', 'entregas')
) AS r(id, menu, nome, codigo)
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = r.menu)
ON CONFLICT ("codigo") DO NOTHING;

-- Entregas: todos, cada um na sua carteira. Transportadoras: a retaguarda, que
-- também define o prazo.
INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", v.acao::"Acao", true, now(), now()
FROM (VALUES
  ('entregas', 'visualizar', true),
  ('transportadoras', 'visualizar', false),
  ('transportadoras', 'editar', false)
) AS v(codigo, acao, vendas)
JOIN "rotinas" r ON r."codigo" = v.codigo
JOIN "perfis" p ON p."deletedAt" IS NULL
  AND (
    p."nome" IN ('Administrador', 'Administrador da Plataforma', 'Administrador Empresa', 'Diretor', 'Administrativo')
    OR (v.vendas AND p."nome" IN ('Vendedor', 'Supervisor', 'Gerente'))
  )
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;

-- E-mail mensal da Central de Notas: no primeiro dia útil, os documentos do mês
-- anterior sem lançamento no ERP. Hora e quem recebe são os do e-mail diário.
INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'RESUMO_CENTRAL_MENSAL_ATIVO', 'booleano'::"TipoParametro", NULL, 'false',
       'E-mail da Central de Notas: no primeiro dia útil do mês, os documentos do mês anterior sem lançamento no ERP', true, now(), now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
