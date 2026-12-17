-- Integração com as transportadoras (docs/planos/2026-12-17-transportadora-integracao.md).
-- Só colunas em tabelas que já existem; a policy de RLS delas vale.

-- `integracao`: o que está ligado e os dados de acesso que não são segredo.
-- As senhas e o token vão cifrados; o token é procurado pelo hash.
ALTER TABLE "transportadoras"
  ADD COLUMN "integracao" JSONB,
  ADD COLUMN "acessoSenhaCifrada" TEXT,
  ADD COLUMN "rastreioSenhaCifrada" TEXT,
  ADD COLUMN "avisoTokenHash" TEXT,
  ADD COLUMN "avisoTokenCifrado" TEXT,
  ADD COLUMN "avisosRecebidos" JSONB;
CREATE UNIQUE INDEX "transportadoras_avisoTokenHash_key" ON "transportadoras"("avisoTokenHash");

ALTER TABLE "notas_saida"
  ADD COLUMN "entregaCanhoto" TEXT,
  ADD COLUMN "entregaAgendadaEm" TIMESTAMP(3),
  ADD COLUMN "coletaPedidaEm" TIMESTAMP(3),
  ADD COLUMN "coletaNumero" TEXT,
  ADD COLUMN "envioTransportadoraEm" TIMESTAMP(3),
  ADD COLUMN "envioTransportadoraProtocolo" TEXT;

ALTER TABLE "documentos_recebidos"
  ADD COLUMN "entregaCanhoto" TEXT,
  ADD COLUMN "entregaAgendadaEm" TIMESTAMP(3),
  ADD COLUMN "faturaFrete" JSONB;
