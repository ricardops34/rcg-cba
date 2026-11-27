-- Cliente novo do ERP aguardando o preparo em segundo plano: CNAE pela
-- Receita e cálculo da sugestão de compra (ClientesNovosErpService).
-- Coluna em tabela que já tem RLS: nenhuma policy nova.
ALTER TABLE "clientes" ADD COLUMN "preparoErpPendente" BOOLEAN NOT NULL DEFAULT false;
