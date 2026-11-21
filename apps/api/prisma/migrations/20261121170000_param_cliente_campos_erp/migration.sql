-- Campos do cliente que a inclusão no ERP exige (decisão do usuário, 21/11/2026:
-- orçamento de lead só é efetivado com o cadastro completo para o ERP). Padrão
-- tirado do BJIncluiCliente (BJPLA004) e do dicionário padrão da SA1; cada
-- empresa ajusta em Administração > Parâmetros. O seed não roda em produção,
-- então a linha entra aqui nas empresas existentes.
INSERT INTO "parametros_empresa" (
  "id", "empresaId", "parametro", "tipo", "tamanho", "conteudo", "descricao",
  "ativo", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  e."id",
  'CLIENTE_CAMPOS_OBRIGATORIOS_ERP',
  'texto'::"TipoParametro",
  500,
  'razaoSocial,nomeFantasia,cnpjCpf,endereco,municipio,uf',
  'Campos que a inclusão do cliente no ERP exige (separados por vírgula); conferidos ao efetivar orçamento de cliente que ainda não está no ERP. Aceita: razaoSocial, nomeFantasia, cnpjCpf, inscricaoEstadual, inscricaoMunicipal, endereco, complemento, bairro, municipio, uf, cep, contato, email, telefone, celular, vendedorId, tabelaPrecoId, condicaoPagamentoId',
  true,
  now(),
  now()
FROM "empresas" e
WHERE e."deletedAt" IS NULL
ON CONFLICT ("empresaId", "parametro") DO NOTHING;
