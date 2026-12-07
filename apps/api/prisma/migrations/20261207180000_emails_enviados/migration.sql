-- Comercial > E-mails Enviados (docs/planos/2026-12-07-acompanhamento-emails.md):
-- um registro por destinatário dos e-mails a clientes e dos automáticos da
-- equipe. Sem corpo nem anexos.
CREATE TABLE "emails_enviados" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "erro" TEXT,
    "assunto" TEXT NOT NULL,
    "destino" TEXT,
    "messageId" TEXT,
    "clienteId" TEXT,
    "vendedorId" TEXT,
    "usuarioId" TEXT,
    "autorId" TEXT,
    "atividadeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "emails_enviados_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "emails_enviados_empresaId_createdAt_idx" ON "emails_enviados"("empresaId", "createdAt");
CREATE INDEX "emails_enviados_empresaId_vendedorId_createdAt_idx" ON "emails_enviados"("empresaId", "vendedorId", "createdAt");
CREATE INDEX "emails_enviados_empresaId_clienteId_idx" ON "emails_enviados"("empresaId", "clienteId");
CREATE INDEX "emails_enviados_empresaId_messageId_idx" ON "emails_enviados"("empresaId", "messageId");
ALTER TABLE "emails_enviados" ADD CONSTRAINT "emails_enviados_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "emails_enviados" ADD CONSTRAINT "emails_enviados_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "clientes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "emails_enviados" ADD CONSTRAINT "emails_enviados_vendedorId_fkey" FOREIGN KEY ("vendedorId") REFERENCES "vendedores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "emails_enviados_atividadeId_idx" ON "emails_enviados"("atividadeId");
ALTER TABLE "emails_enviados" ADD CONSTRAINT "emails_enviados_atividadeId_fkey" FOREIGN KEY ("atividadeId") REFERENCES "atividades"("id") ON DELETE SET NULL ON UPDATE CASCADE;
GRANT SELECT, INSERT, UPDATE, DELETE ON "emails_enviados" TO plataforma_app;
ALTER TABLE "emails_enviados" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_emails_enviados ON "emails_enviados"
  USING ("empresaId" = current_setting('app.current_empresa_id', true));

-- Menu, rotina e permissão. Ids iguais aos de `catalogo-sistema.ts`;
-- `WHERE EXISTS` protege a base criada do zero.
INSERT INTO "menus" ("id", "moduloId", "nome", "icone", "rota", "ordem", "ativo", "createdAt", "updatedAt")
SELECT 'seed-menu-emails-enviados', 'seed-modulo-comercial', 'E-mails Enviados',
       'mail-check', '/comercial/emails-enviados', 99, true, now(), now()
WHERE EXISTS (SELECT 1 FROM "modulos" WHERE "id" = 'seed-modulo-comercial')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "rotinas" ("id", "menuId", "nome", "codigo", "ativo", "createdAt", "updatedAt")
SELECT 'seed-rotina-emails-enviados', 'seed-menu-emails-enviados',
       'E-mails Enviados', 'emails-enviados', true, now(), now()
WHERE EXISTS (SELECT 1 FROM "menus" WHERE "id" = 'seed-menu-emails-enviados')
ON CONFLICT ("codigo") DO NOTHING;

INSERT INTO "perfil_permissoes" ("id", "perfilId", "rotinaId", "acao", "permitido", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", r."id", 'visualizar'::"Acao", true, now(), now()
FROM "perfis" p
CROSS JOIN "rotinas" r
WHERE r."codigo" = 'emails-enviados'
  AND (p."nome" IN ('Vendedor', 'Supervisor', 'Gerente', 'Diretor', 'Administrativo') OR p."sistemaBase" = true)
  AND p."deletedAt" IS NULL
ON CONFLICT ("perfilId", "rotinaId", "acao") DO NOTHING;
