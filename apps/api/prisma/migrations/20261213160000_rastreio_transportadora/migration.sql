-- Acompanhamento da entrega (docs/planos/2026-12-13-rastreio-transportadora.md).
-- Colunas na nota e no orçamento; as policies de RLS das tabelas já valem.
ALTER TABLE "notas_saida"
  ADD COLUMN "modalidadeFrete" TEXT,
  ADD COLUMN "transportadoraNome" TEXT,
  ADD COLUMN "transportadoraDocumento" TEXT,
  ADD COLUMN "entregaSituacao" TEXT,
  ADD COLUMN "entregueEm" TIMESTAMP(3),
  ADD COLUMN "entregaEventos" JSONB,
  ADD COLUMN "rastreioEm" TIMESTAMP(3),
  ADD COLUMN "rastreioErro" TEXT;

CREATE INDEX "notas_saida_empresaId_entregaSituacao_dtEmissao_idx"
  ON "notas_saida" ("empresaId", "entregaSituacao", "dtEmissao");

ALTER TABLE "orcamentos"
  ADD COLUMN "transportadoraNome" TEXT,
  ADD COLUMN "transportadoraDocumento" TEXT;

-- Notas que já têm o XML: a transportadora sai dele, sem reenvio do ERP. A
-- situação da entrega é preenchida pela API, que conhece os parâmetros.
UPDATE "notas_saida" n
   SET "modalidadeFrete" = t.modalidade,
       "transportadoraNome" = NULLIF(TRIM(REPLACE(t.nome, '&amp;', '&')), ''),
       "transportadoraDocumento" = t.documento
  FROM (
    SELECT x."notaSaidaId",
           substring(x."conteudo" from '<modFrete>(\d)</modFrete>') AS modalidade,
           substring(x.transporta from '<xNome>([^<]*)</xNome>') AS nome,
           COALESCE(substring(x.transporta from '<CNPJ>(\d+)</CNPJ>'),
                    substring(x.transporta from '<CPF>(\d+)</CPF>')) AS documento
      FROM (SELECT "notaSaidaId", "conteudo",
                   substring("conteudo" from '<transporta>(.*?)</transporta>') AS transporta
              FROM "nota_saida_xml") x
  ) t
 WHERE t."notaSaidaId" = n."id";

INSERT INTO "parametros_empresa" ("id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao", "ativo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", p."parametro", p."tipo"::"TipoParametro", p."tamanho", p."conteudo", p."descricao", true, now(), now()
FROM "empresas" e
CROSS JOIN (VALUES
  ('RASTREIO_ENTREGA_ATIVO', 'booleano', NULL::integer, 'false',
   'Entregas: consulta sozinha o andamento das notas que saem por transportadora (true/false). Envia a chave da NF-e ao serviço de rastreio SSW, usado pelas transportadoras'),
  ('RASTREIO_ENTREGA_DIAS', 'numero', NULL::integer, '30',
   'Entregas: por quantos dias, a partir da emissão, a nota ainda não entregue continua sendo consultada'),
  ('ENTREGA_PROPRIA_NOMES', 'texto', 500, 'NOSSO CARRO;VEICULO PROPRIO;CARRO PROPRIO',
   'Entregas: nomes de transportadora que significam entrega própria, separados por ponto e vírgula. Transportadora com o CNPJ de uma empresa do grupo já conta como entrega própria')
) AS p("parametro", "tipo", "tamanho", "conteudo", "descricao")
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
