-- Entrega da nota de compra: a mesma trilha do orçamento
-- (docs/planos/2026-12-13-rastreio-transportadora.md). Colunas na tabela que já
-- existe; a policy de RLS dela vale.
ALTER TABLE "documentos_recebidos"
  ADD COLUMN "modalidadeFrete" TEXT,
  ADD COLUMN "transportadoraNome" TEXT,
  ADD COLUMN "transportadoraDocumento" TEXT,
  ADD COLUMN "entregaSituacao" TEXT,
  ADD COLUMN "entregueEm" TIMESTAMP(3),
  ADD COLUMN "entregaEventos" JSONB,
  ADD COLUMN "rastreioEm" TIMESTAMP(3),
  ADD COLUMN "rastreioErro" TEXT;

-- NF-e que já tem o XML: a transportadora sai dele.
UPDATE "documentos_recebidos" d
   SET "modalidadeFrete" = t.modalidade,
       "transportadoraNome" = NULLIF(TRIM(REPLACE(t.nome, '&amp;', '&')), ''),
       "transportadoraDocumento" = t.documento
  FROM (
    SELECT x."documentoId",
           substring(x."conteudo" from '<modFrete>(\d)</modFrete>') AS modalidade,
           substring(x.transporta from '<xNome>([^<]*)</xNome>') AS nome,
           COALESCE(substring(x.transporta from '<CNPJ>(\d+)</CNPJ>'),
                    substring(x.transporta from '<CPF>(\d+)</CPF>')) AS documento
      FROM (SELECT "documentoId", "conteudo",
                   substring("conteudo" from '<transporta>(.*?)</transporta>') AS transporta
              FROM "documento_recebido_xml") x
  ) t
 WHERE t."documentoId" = d."id" AND d."modelo" = '55';

UPDATE "parametros_empresa"
   SET "descricao" = 'Entregas: consulta sozinha o andamento das notas de venda e de compra que vão por transportadora (true/false). Envia a chave da NF-e ao serviço de rastreio SSW, usado pelas transportadoras'
 WHERE "parametro" = 'RASTREIO_ENTREGA_ATIVO';
