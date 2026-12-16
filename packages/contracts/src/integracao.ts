import { z } from "zod";
import {
  auditFieldsSchema,
  booleanQueryParam,
  paginationQuerySchema,
  parcial,
  dataCoagida,
  comoDataNoSwagger,
} from "./common";
import { tipoPessoaSchema } from "./cliente";
import {
  situacaoErpOrcamentoSchema,
  statusOrcamentoSchema,
} from "./orcamento";

// Plano docs/planos/2026-09-22-chave-integracao.md. Todo registro da integração
// é identificado pela `chave`: a chave única do ERP (X2_UNICO), com "-"
// entre os campos. É por ela que a API cadastra, atualiza, exclui e liga os
// registros, e as referências entre registros vão como `…Chave`. O
// `codigoErp` é só informativo (título "Código" na tela) e existe nos
// cadastros e cabeçalhos; itens não têm. Os dois são independentes.
const codigoErpSchema = z
  .string()
  .trim()
  .max(60)
  .nullable()
  .optional()
  .describe('Código no ERP, só informativo (título "Código" na tela)');

function normalizarValorChave(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const chave = value.trim();
  if (!chave || /^-+$/.test(chave) || chave.endsWith("-")) return null;
  return chave;
}

const chaveObrigatoriaSchema = (max = 30) =>
  z.preprocess(normalizarValorChave, z.string().trim().min(1).max(max));

const chaveOpcionalSchema = (max = 30) =>
  z.preprocess(
    normalizarValorChave,
    z.string().trim().max(max).nullable().optional(),
  );

// Campos D do ERP são datas civis, não instantes. O prefixo YYYY-MM-DD é
// preservado mesmo para clientes antigos que ainda enviam um timestamp ISO;
// assim nenhum offset consegue deslocar o registro para o dia anterior/seguinte.
const DATA_CIVIL_ISO =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;

function normalizarDataCivil(value: unknown): unknown {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return value;
    return new Date(
      Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
    );
  }
  if (typeof value !== "string") return value;

  const match = DATA_CIVIL_ISO.exec(value.trim());
  if (!match) return value;

  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    data.getUTCFullYear() !== ano ||
    data.getUTCMonth() !== mes - 1 ||
    data.getUTCDate() !== dia
  ) {
    return value;
  }
  return data;
}

const dataCivilSchema = z.preprocess(normalizarDataCivil, comoDataNoSwagger(z.date()));

// ------------------------------------------------------------------
// Categorias
// ------------------------------------------------------------------

export const integracaoCategoriaCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(120).describe("Nome da categoria"),
  categoriaPaiChave: chaveOpcionalSchema().describe(
    "chave da categoria pai, se esta for uma subcategoria",
  ),
  regraDescontoChave: chaveOpcionalSchema().describe(
    "chave da regra de desconto (Z0_FILIAL-Z0_CODIGO)",
  ),
  ativo: z.boolean().default(true),
});
export type IntegracaoCategoriaCreate = z.infer<
  typeof integracaoCategoriaCreateSchema
>;

export const integracaoCategoriaUpdateSchema = parcial(integracaoCategoriaCreateSchema.omit({ chave: true }));
export type IntegracaoCategoriaUpdate = z.infer<
  typeof integracaoCategoriaUpdateSchema
>;

export const integracaoCategoriaSchema = integracaoCategoriaCreateSchema.extend(
  {
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  },
);
export type IntegracaoCategoria = z.infer<typeof integracaoCategoriaSchema>;

export const integracaoCategoriaQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoCategoriaQuery = z.infer<
  typeof integracaoCategoriaQuerySchema
>;

export const INTEGRACAO_CATEGORIA_CREATE_EXAMPLE: IntegracaoCategoriaCreate = {
  chave: "01-000004",
  codigoErp: "000004",
  descricao: "COZINHA",
  categoriaPaiChave: null,
  regraDescontoChave: null,
  ativo: true,
};

export const INTEGRACAO_CATEGORIA_EXAMPLE: IntegracaoCategoria = {
  ...INTEGRACAO_CATEGORIA_CREATE_EXAMPLE,
  id: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Condições de pagamento
// ------------------------------------------------------------------

export const integracaoCondicaoPagamentoCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(150),
  forma: z
    .string()
    .trim()
    .max(3)
    .nullable()
    .optional()
    .describe("Código da forma de pagamento"),
  ativo: z.boolean().default(true),
  acrescimoFinanceiro: z
    .number()
    .nullable()
    .optional()
    .describe("% Acres.Fin. do ERP (E4_ACRSFIN)"),
  valorMinimo: z
    .number()
    .nullable()
    .optional()
    .describe("Lim.Inferior do ERP (E4_INFER): valor mínimo de venda para a condição"),
});
export type IntegracaoCondicaoPagamentoCreate = z.infer<
  typeof integracaoCondicaoPagamentoCreateSchema
>;

export const integracaoCondicaoPagamentoUpdateSchema =
  parcial(integracaoCondicaoPagamentoCreateSchema.omit({ chave: true }));
export type IntegracaoCondicaoPagamentoUpdate = z.infer<
  typeof integracaoCondicaoPagamentoUpdateSchema
>;

export const integracaoCondicaoPagamentoSchema =
  integracaoCondicaoPagamentoCreateSchema.extend({
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  });
export type IntegracaoCondicaoPagamento = z.infer<
  typeof integracaoCondicaoPagamentoSchema
>;

export const integracaoCondicaoPagamentoQuerySchema =
  paginationQuerySchema.extend({
    ativo: booleanQueryParam,
  });
export type IntegracaoCondicaoPagamentoQuery = z.infer<
  typeof integracaoCondicaoPagamentoQuerySchema
>;

export const INTEGRACAO_CONDICAO_PAGAMENTO_CREATE_EXAMPLE: IntegracaoCondicaoPagamentoCreate =
  {
    chave: "01-001",
    codigoErp: "001",
    descricao: "BOLETO 28 DIAS",
    forma: "BOL",
    ativo: true,
    acrescimoFinanceiro: 0,
    valorMinimo: null,
  };

export const INTEGRACAO_CONDICAO_PAGAMENTO_EXAMPLE: IntegracaoCondicaoPagamento =
  {
    ...INTEGRACAO_CONDICAO_PAGAMENTO_CREATE_EXAMPLE,
    id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    createdAt: "2026-08-04T12:00:00.000Z",
    updatedAt: "2026-08-04T12:00:00.000Z",
    createdBy: null,
    updatedBy: null,
  };

// ------------------------------------------------------------------
// Armazéns
// ------------------------------------------------------------------

export const integracaoArmazemCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(150),
  ativo: z.boolean().default(true),
  revenda: z
    .boolean()
    .default(true)
    .describe(
      "Armazém de revenda (MV_BJAPI16 no ERP). Só o estoque destes conta na plataforma",
    ),
});
export type IntegracaoArmazemCreate = z.infer<
  typeof integracaoArmazemCreateSchema
>;

export const integracaoArmazemUpdateSchema = parcial(integracaoArmazemCreateSchema.omit({ chave: true }));
export type IntegracaoArmazemUpdate = z.infer<
  typeof integracaoArmazemUpdateSchema
>;

export const integracaoArmazemSchema = integracaoArmazemCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoArmazem = z.infer<typeof integracaoArmazemSchema>;

export const integracaoArmazemQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoArmazemQuery = z.infer<
  typeof integracaoArmazemQuerySchema
>;

export const INTEGRACAO_ARMAZEM_CREATE_EXAMPLE: IntegracaoArmazemCreate = {
  chave: "01-001",
  codigoErp: "001",
  descricao: "ARMAZÉM CENTRAL",
  ativo: true,
  revenda: true,
};

export const INTEGRACAO_ARMAZEM_EXAMPLE: IntegracaoArmazem = {
  ...INTEGRACAO_ARMAZEM_CREATE_EXAMPLE,
  id: "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Produtos
// ------------------------------------------------------------------

export const integracaoProdutoCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(120),
  unidade: z
    .string()
    .trim()
    .max(4)
    .nullable()
    .optional()
    .describe("Unidade de medida (ex.: UN, KG, GL)"),
  categoriaChave: chaveOpcionalSchema().describe("chave da categoria"),
  subCategoriaChave: chaveOpcionalSchema().describe("chave da subcategoria"),
  armazemChave: chaveOpcionalSchema().describe("chave do armazém padrão"),
  marca: z.string().trim().max(40).nullable().optional(),
  codigoBarras: z.string().trim().max(30).nullable().optional(),
  codigoFornecedor: z.string().trim().max(60).nullable().optional(),
  ncm: z.string().trim().max(20).nullable().optional(),
  segundaUnidade: z
    .string()
    .trim()
    .max(4)
    .nullable()
    .optional()
    .describe("2ª unidade de medida (B1_SEGUM)"),
  fatorConversao: z.coerce
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe("Fator de conversão entre as unidades (B1_CONV)"),
  tipoConversao: z
    .enum(["M", "D"])
    .nullable()
    .optional()
    .describe("B1_TIPCONV: M = 2ª unidade é a 1ª multiplicada pelo fator; D = dividida"),
  qtdEmbalagem: z.coerce.number().min(0).nullable().optional(),
  peso: z.coerce.number().min(0).nullable().optional().describe("Peso líquido, em kg (B1_PESO)"),
  pesoBruto: z.coerce
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe("Peso bruto, em kg (B1_PESBRU). Zero ou ausente não apaga o da plataforma"),
  ultimoPreco: z.coerce.number().min(0).nullable().optional(),
  observacao: z.string().trim().max(500).nullable().optional(),
  fabricanteChave: chaveOpcionalSchema(60).describe(
    "chave do fabricante/fornecedor (A2_FILIAL-A2_COD-A2_LOJA)",
  ),
  codigoFabricante: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .describe("Código no fornecedor (B1_XFOR, Cod. Fornec)"),
  descricaoFabricante: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .describe("Descrição no fornecedor (B1_XDESFOR)"),
  codigoNoFabricante: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .describe("Código no fabricante (B1_XCOD, Cod. Fabric.)"),
  descricaoNoFabricante: z
    .string()
    .trim()
    .max(250)
    .nullable()
    .optional()
    .describe("Descrição no fabricante (B1_XXDESC, Desc. Fabric)"),
  produtoAllia: z
    .boolean()
    .nullable()
    .optional()
    .describe("Produto Allia (B1_XALLIA: 1=Sim → true, 2=Não → false; vazio → null)"),
  dadosTecnicos: z.string().trim().max(1000).nullable().optional(),
  regraDescontoChave: chaveOpcionalSchema().describe(
    "chave da regra de desconto (Z0_FILIAL-Z0_CODIGO)",
  ),
  ativo: z.boolean().default(true),
});
export type IntegracaoProdutoCreate = z.infer<
  typeof integracaoProdutoCreateSchema
>;

export const integracaoProdutoUpdateSchema = parcial(integracaoProdutoCreateSchema.omit({ chave: true }));
export type IntegracaoProdutoUpdate = z.infer<
  typeof integracaoProdutoUpdateSchema
>;

export const integracaoProdutoSchema = integracaoProdutoCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoProduto = z.infer<typeof integracaoProdutoSchema>;

export const integracaoProdutoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoProdutoQuery = z.infer<
  typeof integracaoProdutoQuerySchema
>;

export const INTEGRACAO_PRODUTO_CREATE_EXAMPLE: IntegracaoProdutoCreate = {
  chave: "01-11400443",
  codigoErp: "11400443",
  descricao: "DETERGENTE NEUTRO 5L",
  unidade: "GL",
  categoriaChave: "01-000004",
  subCategoriaChave: null,
  armazemChave: "01-001",
  marca: "AUDAX",
  codigoBarras: "7898920071234",
  codigoFornecedor: "AUD-5000-N",
  ncm: "34022000",
  segundaUnidade: "CX",
  fatorConversao: 4,
  tipoConversao: "D",
  qtdEmbalagem: 4,
  peso: 5.2,
  ultimoPreco: 28.9,
  observacao: "",
  regraDescontoChave: null,
  ativo: true,
};

export const INTEGRACAO_PRODUTO_EXAMPLE: IntegracaoProduto = {
  ...INTEGRACAO_PRODUTO_CREATE_EXAMPLE,
  id: "c1d2e3f4-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Vendedores
// ------------------------------------------------------------------
// gerente/gerenteId e usuarioId nunca são tocados pelo ERP — são vínculos
// mantidos manualmente na tela (organograma/login), mesmo critério dos
// scripts de import.

export const integracaoVendedorCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  nome: z.string().trim().min(1).max(100),
  nomeReduzido: z.string().trim().max(50).nullable().optional(),
  telefone: z.string().trim().max(15).nullable().optional(),
  email: z.string().trim().max(100).nullable().optional(),
  dataNascimento: dataCivilSchema.nullable().optional(),
  vendedor: z
    .boolean()
    .default(true)
    .describe("true = atua como vendedor de carteira"),
  supervisorChave: chaveOpcionalSchema().describe(
    "chave do vendedor que é supervisor deste",
  ),
  supervisor: z
    .boolean()
    .default(false)
    .describe("true = este vendedor é supervisor de outros"),
  percComissao: z.coerce
    .number()
    .min(0)
    .max(100)
    .nullable()
    .optional()
    .describe("Percentual de comissão do vendedor"),
  ativo: z.boolean().default(true),
  desligado: z.boolean().default(false),
});
export type IntegracaoVendedorCreate = z.infer<
  typeof integracaoVendedorCreateSchema
>;

export const integracaoVendedorUpdateSchema = parcial(integracaoVendedorCreateSchema.omit({ chave: true }));
export type IntegracaoVendedorUpdate = z.infer<
  typeof integracaoVendedorUpdateSchema
>;

export const integracaoVendedorSchema = integracaoVendedorCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoVendedor = z.infer<typeof integracaoVendedorSchema>;

export const integracaoVendedorQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoVendedorQuery = z.infer<
  typeof integracaoVendedorQuerySchema
>;

export const INTEGRACAO_VENDEDOR_CREATE_EXAMPLE: IntegracaoVendedorCreate = {
  chave: "01-000234",
  codigoErp: "000234",
  nome: "FABIANO OLIVEIRA",
  nomeReduzido: "FABIANO",
  telefone: "(67) 3354-9465",
  email: "vendedor@empresa.com.br",
  dataNascimento: null,
  vendedor: true,
  supervisorChave: null,
  supervisor: false,
  percComissao: 4,
  ativo: true,
  desligado: false,
};

export const INTEGRACAO_VENDEDOR_EXAMPLE: IntegracaoVendedor = {
  ...INTEGRACAO_VENDEDOR_CREATE_EXAMPLE,
  id: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Clientes
// ------------------------------------------------------------------
// Coleções filhas (CNAEs/contatos/sócios) ficam fora desta versão — os
// models ainda não existem (ver docs/planos/cadastros-cliente-cnae-contatos-socios.md).

export const integracaoClienteCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  tipoPessoa: tipoPessoaSchema.default("juridica"),
  razaoSocial: z.string().trim().min(1).max(150),
  nomeFantasia: z.string().trim().max(150).nullable().optional(),
  cnpjCpf: z.string().trim().max(20).nullable().optional(),
  inscricaoEstadual: z.string().trim().max(20).nullable().optional(),
  inscricaoMunicipal: z.string().trim().max(20).nullable().optional(),
  contribuinteIcms: z.boolean().nullable().optional(),
  rg: z.string().trim().max(20).nullable().optional(),
  dataNascimento: dataCivilSchema.nullable().optional(),
  contato: z.string().trim().max(100).nullable().optional(),
  email: z.string().trim().max(120).nullable().optional(),
  telefone: z.string().trim().max(20).nullable().optional(),
  celular: z.string().trim().max(20).nullable().optional(),
  contato1Tipo: z.enum(["cliente", "comprador", "financeiro", "geral"]).nullable().optional(),
  contato1Nome: z.string().trim().max(50).nullable().optional(),
  contato1Telefone: z.string().trim().max(15).nullable().optional(),
  contato1Whatsapp: z.boolean().nullable().optional(),
  contato1Email: z.string().trim().max(100).nullable().optional(),
  contato2Tipo: z.enum(["cliente", "comprador", "financeiro", "geral"]).nullable().optional(),
  contato2Nome: z.string().trim().max(50).nullable().optional(),
  contato2Telefone: z.string().trim().max(15).nullable().optional(),
  contato2Whatsapp: z.boolean().nullable().optional(),
  contato2Email: z.string().trim().max(100).nullable().optional(),
  contato3Tipo: z.enum(["cliente", "comprador", "financeiro", "geral"]).nullable().optional(),
  contato3Nome: z.string().trim().max(50).nullable().optional(),
  contato3Telefone: z.string().trim().max(15).nullable().optional(),
  contato3Whatsapp: z.boolean().nullable().optional(),
  contato3Email: z.string().trim().max(100).nullable().optional(),
  contato4Tipo: z.enum(["cliente", "comprador", "financeiro", "geral"]).nullable().optional(),
  contato4Nome: z.string().trim().max(50).nullable().optional(),
  contato4Telefone: z.string().trim().max(15).nullable().optional(),
  contato4Whatsapp: z.boolean().nullable().optional(),
  contato4Email: z.string().trim().max(100).nullable().optional(),
  endereco: z.string().trim().max(150).nullable().optional(),
  complemento: z.string().trim().max(100).nullable().optional(),
  bairro: z.string().trim().max(100).nullable().optional(),
  municipio: z.string().trim().max(100).nullable().optional(),
  uf: z.string().trim().max(2).nullable().optional(),
  cep: z.string().trim().max(10).nullable().optional(),
  latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
  longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
  vendedorChave: chaveOpcionalSchema().describe("chave do vendedor"),
  tabelaPrecoChave: chaveOpcionalSchema().describe("chave da tabela de preço"),
  condicaoPagamentoChave: chaveOpcionalSchema().describe(
    "chave da condição de pagamento padrão",
  ),
  ativo: z.boolean().default(true),
  carteira: z.boolean().nullable().optional(),
  site: z.string().trim().max(150).nullable().optional(),
  limiteCredito: z.coerce.number().min(0).nullable().optional(),
  vencimentoLimite: dataCivilSchema.nullable().optional(),
  observacao: z.string().trim().max(1000).nullable().optional(),
  dataBloqueio: dataCivilSchema.nullable().optional(),
  observacaoBloqueio: z.string().trim().max(500).nullable().optional(),
  dataReativacao: dataCivilSchema.nullable().optional(),
  observacaoReativacao: z.string().trim().max(500).nullable().optional(),
  primeiraCompra: dataCivilSchema.nullable().optional(),
  ultimaVisita: dataCivilSchema.nullable().optional(),
  ultimaCompra: dataCivilSchema.nullable().optional(),
  ultimoAtendimento: dataCivilSchema.nullable().optional(),
  dataConsultaRfb: dataCivilSchema.nullable().optional(),
});
export type IntegracaoClienteCreate = z.infer<
  typeof integracaoClienteCreateSchema
>;

export const integracaoClienteUpdateSchema = parcial(integracaoClienteCreateSchema.omit({ chave: true }));
export type IntegracaoClienteUpdate = z.infer<
  typeof integracaoClienteUpdateSchema
>;

export const integracaoClienteSchema = integracaoClienteCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoCliente = z.infer<typeof integracaoClienteSchema>;

/**
 * Corpo do `PATCH /integracao/clientes/alteracoes/:id/aplicada`. Só importa na
 * **inclusão** (cliente criado na plataforma): o ERP devolve a chave e o código
 * que gravou na SA1, e a plataforma os guarda no cadastro. Na alteração o corpo
 * é ignorado. Os dois são validados no serviço, porque dependem da operação do item.
 */
export const integracaoClienteAplicadaSchema = z.object({
  chave: z.string().trim().min(1).max(30).optional(),
  codigoErp: z.string().trim().min(1).max(60).optional(),
});
export type IntegracaoClienteAplicada = z.infer<
  typeof integracaoClienteAplicadaSchema
>;

export const integracaoClienteQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoClienteQuery = z.infer<
  typeof integracaoClienteQuerySchema
>;

/**
 * Resposta do PUT de cliente. Desde 2026-08-14 o ERP **não grava direto**:
 * a alteração entra na fila de aprovação interna (ver `cliente-alteracao.ts`),
 * então `cliente` é o cadastro **como está agora** — ainda sem as mudanças
 * enviadas —, `pendente` diz se ficou algo aguardando aprovação e
 * `camposPendentes` lista o que mudou em relação ao que já estava gravado.
 *
 * Reenviar o mesmo payload é inofensivo: o diff sai vazio, `pendente` volta
 * `false` e nada é enfileirado.
 */
export const integracaoClienteUpdateResultadoSchema = z.object({
  cliente: integracaoClienteSchema,
  pendente: z.boolean().describe("Há alteração aguardando aprovação interna"),
  camposPendentes: z
    .array(z.string())
    .describe("Campos que diferem do cadastro atual e foram enfileirados"),
});
export type IntegracaoClienteUpdateResultado = z.infer<
  typeof integracaoClienteUpdateResultadoSchema
>;

export const INTEGRACAO_CLIENTE_CREATE_EXAMPLE: IntegracaoClienteCreate = {
  chave: "01-004417-01",
  codigoErp: "00441701",
  tipoPessoa: "juridica",
  razaoSocial: "MERCADO ANDRADE LTDA",
  nomeFantasia: "MERCADO ANDRADE",
  cnpjCpf: "12345678000190",
  inscricaoEstadual: "283456789",
  inscricaoMunicipal: null,
  contribuinteIcms: true,
  rg: null,
  dataNascimento: null,
  contato: "JOSE ANDRADE",
  email: "compras@mercadoandrade.com.br",
  telefone: "(67) 3321-4455",
  celular: "(67) 99911-2233",
  endereco: "RUA MARECHAL RONDON, 1520",
  complemento: null,
  bairro: "CENTRO",
  municipio: "CAMPO GRANDE",
  uf: "MS",
  cep: "79002-201",
  latitude: null,
  longitude: null,
  vendedorChave: "01-000234",
  tabelaPrecoChave: "01-001",
  condicaoPagamentoChave: "01-001",
  ativo: true,
  carteira: true,
  site: null,
  limiteCredito: 15000,
  vencimentoLimite: null,
  observacao: null,
  dataBloqueio: null,
  observacaoBloqueio: null,
  dataReativacao: null,
  observacaoReativacao: null,
  primeiraCompra: new Date("2019-03-12T00:00:00.000Z"),
  ultimaVisita: null,
  ultimaCompra: new Date("2026-06-30T00:00:00.000Z"),
  ultimoAtendimento: null,
  dataConsultaRfb: null,
};

export const INTEGRACAO_CLIENTE_EXAMPLE: IntegracaoCliente = {
  ...INTEGRACAO_CLIENTE_CREATE_EXAMPLE,
  id: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Tabela de preços (mestre-detalhe)
// ------------------------------------------------------------------

export const integracaoTabelaPrecoItemSchema = z.object({
  delete: z
    .boolean()
    .default(false)
    .describe("Quando true, exclui somente este item pela chave"),
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do item no ERP"),
  produtoChave: chaveObrigatoriaSchema().describe("chave do produto"),
  preco: z.coerce.number().min(0),
  regraDescontoChave: chaveOpcionalSchema().describe(
    "chave da regra de desconto (Z0_FILIAL-Z0_CODIGO)",
  ),
  regraDescontoCodigo: z
    .string()
    .trim()
    .max(30)
    .nullable()
    .optional()
    .describe(
      "Compatibilidade: código Z0_CODIGO enviado por versões antigas do integrador",
    ),
  ativo: z.boolean().default(true),
});
export type IntegracaoTabelaPrecoItem = z.infer<
  typeof integracaoTabelaPrecoItemSchema
>;

export const integracaoTabelaPrecoCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(150),
  dtInicio: dataCivilSchema.nullable().optional(),
  dtFim: dataCivilSchema.nullable().optional(),
  ativo: z.boolean().default(true),
  itens: z
    .array(integracaoTabelaPrecoItemSchema)
    .default([])
    .describe("Sincroniza itens; delete=true exclui somente a linha informada"),
});
export type IntegracaoTabelaPrecoCreate = z.infer<
  typeof integracaoTabelaPrecoCreateSchema
>;

export const integracaoTabelaPrecoUpdateSchema =
  parcial(integracaoTabelaPrecoCreateSchema.omit({ chave: true }));
export type IntegracaoTabelaPrecoUpdate = z.infer<
  typeof integracaoTabelaPrecoUpdateSchema
>;

export const integracaoTabelaPrecoSchema =
  integracaoTabelaPrecoCreateSchema.extend({
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  });
export type IntegracaoTabelaPreco = z.infer<typeof integracaoTabelaPrecoSchema>;

export const integracaoTabelaPrecoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoTabelaPrecoQuery = z.infer<
  typeof integracaoTabelaPrecoQuerySchema
>;

export const INTEGRACAO_TABELA_PRECO_CREATE_EXAMPLE: IntegracaoTabelaPrecoCreate =
  {
    chave: "01-001",
    codigoErp: "001",
    descricao: "TABELA PADRAO",
    dtInicio: new Date("2019-07-11T00:00:00.000Z"),
    dtFim: null,
    ativo: true,
    itens: [
      {
        delete: false,
        chave: "01-001-11400443-0001",
        produtoChave: "01-11400443",
        preco: 735.3,
        regraDescontoChave: null,
        ativo: true,
      },
    ],
  };

export const INTEGRACAO_TABELA_PRECO_EXAMPLE: IntegracaoTabelaPreco = {
  ...INTEGRACAO_TABELA_PRECO_CREATE_EXAMPLE,
  id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Estoque — chave composta (produtoChave + armazemChave), sem chave
// próprio.
// ------------------------------------------------------------------

export const integracaoEstoqueCreateSchema = z.object({
  chave: z
    .string()
    .min(1)
    .max(60)
    .describe("Chave de integração do estoque: B2_FILIAL-B2_COD-B2_LOCAL"),
  codigoErp: codigoErpSchema,
  produtoChave: chaveObrigatoriaSchema().describe(
    "chave do produto (parte da chave)",
  ),
  armazemChave: chaveObrigatoriaSchema().describe(
    "chave do armazém (parte da chave)",
  ),
  saldo: z.coerce.number().default(0),
  disponivel: z.coerce
    .number()
    .nullable()
    .optional()
    .describe("Saldo disponível para venda (SaldoSB2 no ERP)"),
  dataEnvio: dataCoagida()
    .describe("Data e hora UTC em que o saldo foi coletado para envio"),
  reserva: z.coerce.number().nullable().optional(),
  custo: z.coerce.number().nullable().optional(),
  ultimoPreco: z.coerce.number().nullable().optional(),
  ultimaCompra: dataCivilSchema.nullable().optional(),
});
export type IntegracaoEstoqueCreate = z.infer<
  typeof integracaoEstoqueCreateSchema
>;

export const integracaoEstoqueUpdateSchema = parcial(integracaoEstoqueCreateSchema.omit({ chave: true, produtoChave: true, armazemChave: true }));
export type IntegracaoEstoqueUpdate = z.infer<
  typeof integracaoEstoqueUpdateSchema
>;

export const integracaoEstoqueSchema = integracaoEstoqueCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoEstoque = z.infer<typeof integracaoEstoqueSchema>;

export const integracaoEstoqueQuerySchema = paginationQuerySchema.extend({
  chave: z.string().optional(),
  produtoChave: chaveOpcionalSchema(),
  armazemChave: chaveOpcionalSchema(),
});
export type IntegracaoEstoqueQuery = z.infer<
  typeof integracaoEstoqueQuerySchema
>;

export const INTEGRACAO_ESTOQUE_CREATE_EXAMPLE: IntegracaoEstoqueCreate = {
  chave: "01-11400443-01",
  codigoErp: "11400443",
  produtoChave: "01-11400443",
  armazemChave: "01-01",
  saldo: 128,
  disponivel: 104,
  dataEnvio: new Date("2026-09-24T12:30:00.000Z"),
  reserva: 12,
  custo: 21.4,
  ultimoPreco: 28.9,
  ultimaCompra: new Date("2026-06-18T00:00:00.000Z"),
};

export const INTEGRACAO_ESTOQUE_EXAMPLE: IntegracaoEstoque = {
  ...INTEGRACAO_ESTOQUE_CREATE_EXAMPLE,
  id: "8b9c0d1e-2f3a-4b4c-5d6e-7f8091a2b3c4",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Objetivos (mestre-detalhe) — identificado pela chave.
// ------------------------------------------------------------------

export const integracaoObjetivoCategoriaSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade da meta por categoria no ERP"),
  categoriaChave: chaveObrigatoriaSchema().describe("chave da categoria"),
  valor: z.coerce.number().min(0),
});
export type IntegracaoObjetivoCategoria = z.infer<
  typeof integracaoObjetivoCategoriaSchema
>;

export const integracaoObjetivoCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do registro no ERP"),
  codigoErp: codigoErpSchema,
  vendedorChave: chaveObrigatoriaSchema(),
  mes: z.coerce.number().int().min(1).max(12),
  ano: z.coerce.number().int().min(2000).max(2100),
  valor: z.coerce.number().min(0).default(0),
  numeroCliente: z.coerce.number().min(0).nullable().optional(),
  novoCliente: z.coerce.number().min(0).nullable().optional(),
  tipo: z.string().trim().max(1).nullable().optional(),
  ativo: z.boolean().default(true),
  categorias: z
    .array(integracaoObjetivoCategoriaSchema)
    .default([])
    .describe(
      "Substitui o conjunto inteiro de metas por categoria a cada PATCH",
    ),
});
export type IntegracaoObjetivoCreate = z.infer<
  typeof integracaoObjetivoCreateSchema
>;

export const integracaoObjetivoUpdateSchema = parcial(integracaoObjetivoCreateSchema.omit({ chave: true }));
export type IntegracaoObjetivoUpdate = z.infer<
  typeof integracaoObjetivoUpdateSchema
>;

export const integracaoObjetivoSchema = integracaoObjetivoCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoObjetivo = z.infer<typeof integracaoObjetivoSchema>;

export const integracaoObjetivoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  ano: z.coerce.number().int().optional(),
  mes: z.coerce.number().int().min(1).max(12).optional(),
});
export type IntegracaoObjetivoQuery = z.infer<
  typeof integracaoObjetivoQuerySchema
>;

export const INTEGRACAO_OBJETIVO_CREATE_EXAMPLE: IntegracaoObjetivoCreate = {
  chave: "01-000234-2026-07",
  codigoErp: null,
  vendedorChave: "01-000234",
  mes: 7,
  ano: 2026,
  valor: 85600,
  numeroCliente: 85,
  novoCliente: null,
  tipo: null,
  ativo: true,
  categorias: [
    {
      chave: "01-000234-2026-07-000004",
      categoriaChave: "01-000004",
      valor: 13805.34,
    },
  ],
};

export const INTEGRACAO_OBJETIVO_EXAMPLE: IntegracaoObjetivo = {
  ...INTEGRACAO_OBJETIVO_CREATE_EXAMPLE,
  id: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Notas de saída (mestre-detalhe) — identificado pela chave.
// ------------------------------------------------------------------
// clienteId/vendedorId/dtEmissao dos itens são denormalizados a partir do
// cabeçalho pelo próprio service — não fazem parte do payload do item.

export const integracaoNotaSaidaItemSchema = z.object({
  delete: z
    .boolean()
    .default(false)
    .describe("Quando true, exclui somente este item pela chave"),
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do item no ERP"),
  produtoChave: chaveOpcionalSchema(),
  item: z.coerce
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Número sequencial do item na nota"),
  cfop: z.string().trim().max(10).nullable().optional(),
  tipo: z.string().trim().max(10).nullable().optional(),
  quantidade: z.coerce.number().default(0),
  vlrUnitario: z.coerce.number().default(0),
  vlrTabela: z.coerce.number().nullable().optional(),
  percDesconto: z.coerce.number().nullable().optional(),
  vlrDesconto: z.coerce.number().default(0),
  vlrTotal: z.coerce.number().default(0),
  quantidadeDev: z.coerce.number().nullable().optional(),
  vlrDev: z.coerce.number().nullable().optional(),
  peso: z.coerce.number().nullable().optional(),
  comodato: z.boolean().default(false),
  percComissao: z.coerce
    .number()
    .min(0)
    .max(100)
    .nullable()
    .optional()
    .describe("Percentual de comissão apurado na linha"),
  regraDescontoChave: chaveOpcionalSchema().describe(
    "chave da regra de desconto (Z0_FILIAL-Z0_CODIGO)",
  ),
  ativo: z.boolean().default(true),
});
export type IntegracaoNotaSaidaItem = z.infer<
  typeof integracaoNotaSaidaItemSchema
>;

export const integracaoNotaSaidaCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do registro no ERP"),
  codigoErp: codigoErpSchema,
  // A SF2 também guarda dois documentos, espelho da SF1: na venda (tipo 'N')
  // o destinatário é cliente; na devolução de compra ('D'), fornecedor. Numa
  // nota 'D' o `clienteChave` é ignorado — o F2_CLIENTE dela é código de SA2.
  clienteChave: chaveOpcionalSchema().describe(
    "chave do cliente — ignorada nas devoluções de compra (tipo 'D')",
  ),
  fornecedorChave: chaveOpcionalSchema().describe(
    "chave do fornecedor — só nas devoluções de compra (tipo 'D')",
  ),
  vendedorChave: chaveOpcionalSchema(),
  condicaoChave: chaveOpcionalSchema(),
  numero: z.string().trim().min(1).max(20),
  serie: z.string().trim().max(5).nullable().optional(),
  especieFiscal: z.string().trim().max(10).nullable().optional(),
  tipo: z.string().trim().max(10).nullable().optional(),
  dtEmissao: dataCivilSchema
    .nullable()
    .optional()
    .describe("ano/mes são derivados desta data"),
  vlrBruto: z.coerce.number().default(0),
  vlrMercadoria: z.coerce.number().default(0),
  vlrItens: z.coerce.number().default(0),
  vlrDesconto: z.coerce.number().default(0),
  vlrIcms: z.coerce.number().default(0),
  vlrIpi: z.coerce.number().default(0),
  vlrFrete: z.coerce.number().default(0),
  vlrDevolucao: z.coerce.number().default(0),
  chaveNfe: z.string().trim().max(44).nullable().optional(),
  dtNfe: dataCivilSchema.nullable().optional(),
  // Mensagem da nota (F2_MENNOTA/F1_MENNOTA é memo no ERP): no banco é
  // texto sem limite. Os 500 de antes recusavam a nota inteira.
  mensagem: z.string().trim().max(10000).nullable().optional(),
  // F2_DUPL. Vazio = a nota não gerou financeiro (comodato, bonificação,
  // transferência) e não conta como venda nas análises. Omitido = a
  // plataforma não sabe, e cai no critério antigo (condição de pagamento).
  duplicata: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .optional()
    .describe(
      "F2_DUPL — número da duplicata gerada; vazio ou null = a nota não gerou financeiro",
    ),
  comodato: z.boolean().default(false),
  ativo: z.boolean().default(true),
  itens: z
    .array(integracaoNotaSaidaItemSchema)
    .default([])
    .describe("Sincroniza itens; delete=true exclui somente a linha informada"),
});
export type IntegracaoNotaSaidaCreate = z.infer<
  typeof integracaoNotaSaidaCreateSchema
>;

export const integracaoNotaSaidaUpdateSchema = parcial(integracaoNotaSaidaCreateSchema.omit({ chave: true }));
export type IntegracaoNotaSaidaUpdate = z.infer<
  typeof integracaoNotaSaidaUpdateSchema
>;

export const integracaoNotaSaidaSchema = integracaoNotaSaidaCreateSchema.extend(
  {
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  },
);
export type IntegracaoNotaSaida = z.infer<typeof integracaoNotaSaidaSchema>;

export const integracaoNotaSaidaQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  /**
   * `semXml=true` lista o que ainda não tem XML autorizado na plataforma —
   * é como o ERP descobre o que falta enviar numa carga retroativa, sem
   * precisar perguntar nota a nota. `semXml=false` traz só as que já têm.
   */
  semXml: booleanQueryParam,
});
export type IntegracaoNotaSaidaQuery = z.infer<
  typeof integracaoNotaSaidaQuerySchema
>;

export const INTEGRACAO_NOTA_SAIDA_CREATE_EXAMPLE: IntegracaoNotaSaidaCreate = {
  chave: "01-000116067-1  -004417-01-N-N",
  codigoErp: "000116067",
  clienteChave: "01-004417-01",
  vendedorChave: "01-000234",
  condicaoChave: "01-001",
  numero: "000116067",
  serie: "1",
  especieFiscal: "SPED",
  tipo: "N",
  dtEmissao: new Date("2026-06-30T00:00:00.000Z"),
  vlrBruto: 1260.5,
  vlrMercadoria: 1200,
  vlrItens: 1200,
  vlrDesconto: 0,
  vlrIcms: 204,
  vlrIpi: 0,
  vlrFrete: 60.5,
  vlrDevolucao: 0,
  chaveNfe: "50260600000000000191550010001160671000116060",
  dtNfe: new Date("2026-06-30T00:00:00.000Z"),
  mensagem: null,
  duplicata: "000116067",
  comodato: false,
  ativo: true,
  itens: [
    {
      delete: false,
      chave: "01-000116067-1  -004417-01-11400443-01",
      produtoChave: "01-11400443",
      item: 1,
      cfop: "5102",
      tipo: "N",
      quantidade: 3,
      vlrUnitario: 42,
      vlrTabela: 42,
      percDesconto: 0,
      vlrDesconto: 0,
      vlrTotal: 126,
      quantidadeDev: null,
      vlrDev: null,
      peso: 15.6,
      comodato: false,
      ativo: true,
    },
  ],
};

export const INTEGRACAO_NOTA_SAIDA_EXAMPLE: IntegracaoNotaSaida = {
  ...INTEGRACAO_NOTA_SAIDA_CREATE_EXAMPLE,
  id: "9c0d1e2f-3a4b-4c5d-6e7f-8091a2b3c4d5",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// XML autorizado da NF-e (insumo do DANFE — 2ª via).
// ------------------------------------------------------------------
// Ver docs/planos/segunda-via-danfe-boleto.md. A plataforma guarda o XML e
// renderiza o DANFE sob demanda; não guarda o PDF.

export const integracaoNfeXmlSchema = z
  .object({
    xml: z
      .string()
      .min(1)
      .optional()
      .describe("Conteúdo do XML autorizado (nfeProc), em texto"),
    xmlBase64: z
      .string()
      .min(1)
      .optional()
      .describe(
        "O mesmo XML em base64 — alternativa para ERP que não escapa texto em JSON",
      ),
  })
  // Um dos dois, nunca os dois: com ambos preenchidos não há como saber qual é
  // o arquivo verdadeiro, e gravar o errado só apareceria na hora da 2ª via.
  .refine((v) => !!v.xml !== !!v.xmlBase64, {
    message: "Envie xml OU xmlBase64 (exatamente um dos dois)",
  });
export type IntegracaoNfeXml = z.infer<typeof integracaoNfeXmlSchema>;

export const INTEGRACAO_NFE_XML_EXAMPLE: IntegracaoNfeXml = {
  xml: '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">...</nfeProc>',
};

/** Resposta do envio do XML: o que a plataforma extraiu e guardou. */
export const integracaoNfeXmlResultadoSchema = z.object({
  chave: z.string(),
  chaveNfe: z.string(),
  numero: z.string().nullable(),
  serie: z.string().nullable(),
  protocolo: z.string().nullable(),
  situacao: z.string(),
  recebidoEm: z.string().datetime(),
});
export type IntegracaoNfeXmlResultado = z.infer<
  typeof integracaoNfeXmlResultadoSchema
>;

export const INTEGRACAO_NFE_XML_RESULTADO_EXAMPLE: IntegracaoNfeXmlResultado = {
  chave: "01-000116067-1  -004417-01-N-N",
  chaveNfe: "50260600000000000191550010001160671000116060",
  numero: "116067",
  serie: "1",
  protocolo: "150260000123456",
  situacao: "autorizada",
  recebidoEm: "2026-08-21T18:12:00.000Z",
};

/**
 * Situação do XML de uma nota, para o ERP conferir o que já entregou.
 *
 * `conteudo` só vem quando pedido explicitamente (`?conteudo=true`): numa
 * varredura de milhares de notas, devolver o arquivo inteiro a cada consulta
 * transformaria a conferência no maior tráfego da integração.
 */
export const integracaoNfeXmlStatusSchema = z.object({
  chave: z.string(),
  temXml: z.boolean(),
  chaveNfe: z.string().nullable(),
  protocolo: z.string().nullable(),
  situacao: z.string().nullable(),
  recebidoEm: z.string().datetime().nullable(),
  tamanhoBytes: z.number().int().nullable(),
  conteudo: z.string().nullable().optional(),
});
export type IntegracaoNfeXmlStatus = z.infer<
  typeof integracaoNfeXmlStatusSchema
>;

export const INTEGRACAO_NFE_XML_STATUS_EXAMPLE: IntegracaoNfeXmlStatus = {
  chave: "01-000116067-1  -004417-01-N-N",
  temXml: true,
  chaveNfe: "50260600000000000191550010001160671000116060",
  protocolo: "150260000123456",
  situacao: "autorizada",
  recebidoEm: "2026-08-21T18:12:00.000Z",
  tamanhoBytes: 7412,
};

// ------------------------------------------------------------------
// Fornecedores — identificado pela chave.
// ------------------------------------------------------------------
// Carregue **antes** das notas de entrada: `fornecedorChave` da nota aponta
// para cá e o registro precisa já existir.

export const integracaoFornecedorCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro"),
  codigoErp: codigoErpSchema,
  tipoPessoa: tipoPessoaSchema.default("juridica"),
  razaoSocial: z.string().trim().min(1).max(150),
  nomeFantasia: z.string().trim().max(150).nullable().optional(),
  cnpjCpf: z.string().trim().max(20).nullable().optional(),
  inscricaoEstadual: z.string().trim().max(20).nullable().optional(),
  inscricaoMunicipal: z.string().trim().max(20).nullable().optional(),
  contato: z.string().trim().max(100).nullable().optional(),
  email: z.string().trim().max(120).nullable().optional(),
  telefone: z.string().trim().max(20).nullable().optional(),
  celular: z.string().trim().max(20).nullable().optional(),
  endereco: z.string().trim().max(150).nullable().optional(),
  complemento: z.string().trim().max(100).nullable().optional(),
  bairro: z.string().trim().max(100).nullable().optional(),
  municipio: z.string().trim().max(100).nullable().optional(),
  uf: z.string().trim().max(2).nullable().optional(),
  cep: z.string().trim().max(10).nullable().optional(),
  observacao: z.string().trim().max(1000).nullable().optional(),
  ativo: z.boolean().default(true),
});
export type IntegracaoFornecedorCreate = z.infer<
  typeof integracaoFornecedorCreateSchema
>;

export const integracaoFornecedorUpdateSchema = parcial(integracaoFornecedorCreateSchema.omit({ chave: true }));
export type IntegracaoFornecedorUpdate = z.infer<
  typeof integracaoFornecedorUpdateSchema
>;

export const integracaoFornecedorSchema =
  integracaoFornecedorCreateSchema.extend({
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  });
export type IntegracaoFornecedor = z.infer<typeof integracaoFornecedorSchema>;

export const integracaoFornecedorQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoFornecedorQuery = z.infer<
  typeof integracaoFornecedorQuerySchema
>;

export const INTEGRACAO_FORNECEDOR_CREATE_EXAMPLE: IntegracaoFornecedorCreate =
  {
    // A2_FILIAL-A2_COD-A2_LOJA
    chave: "01-000042-01",
    codigoErp: "00004201",
    tipoPessoa: "juridica",
    razaoSocial: "Distribuidora Serra Azul Ltda",
    nomeFantasia: "Serra Azul",
    cnpjCpf: "04252011000110",
    inscricaoEstadual: "283910457",
    inscricaoMunicipal: null,
    contato: "Marina Prado",
    email: "compras@serraazul.com.br",
    telefone: "6733214455",
    celular: "67998877665",
    endereco: "Rua das Palmeiras, 1240",
    complemento: "Galpão 3",
    bairro: "Distrito Industrial",
    municipio: "Campo Grande",
    uf: "MS",
    cep: "79108250",
    observacao: null,
    ativo: true,
  };

export const INTEGRACAO_FORNECEDOR_EXAMPLE: IntegracaoFornecedor = {
  ...INTEGRACAO_FORNECEDOR_CREATE_EXAMPLE,
  id: "4f8a1b2c-3d4e-4f50-a617-28394a5b6c7d",
  createdAt: "2026-09-08T12:00:00.000Z",
  updatedAt: "2026-09-08T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Notas de entrada (mestre-detalhe) — identificado pela chave.
// ------------------------------------------------------------------
// Espelho da SF1, irmã da nota de saída, com as mesmas regras de item
// (`delete: true` exclui a linha; item ausente do payload não é excluído).
// fornecedorId/clienteId/dtEmissao/ano/mes dos itens são denormalizados a
// partir do cabeçalho pelo próprio service — não fazem parte do payload do
// item.
//
// **A SF1 guarda dois documentos**, e `tipo` diz qual:
//   'N' compra    → mande `fornecedorChave`
//   'D' devolução → mande `clienteChave`
// O `tipo` decide qual das duas é lida; a outra é ignorada e gravada nula.
// Mandar a errada não é erro, mas o participante fica vazio.
//
// Sem XML: a segunda via do documento de entrada é de quem o emitiu.

export const integracaoNotaEntradaItemSchema = z.object({
  delete: z
    .boolean()
    .default(false)
    .describe("Quando true, exclui somente este item pela chave"),
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do item no ERP"),
  produtoChave: chaveOpcionalSchema(),
  armazemChave: chaveOpcionalSchema().describe(
    "chave do armazém em que a mercadoria entrou",
  ),
  item: z.coerce
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Número sequencial do item na nota"),
  cfop: z.string().trim().max(10).nullable().optional(),
  // Sem `ncm`: ele é do produto (`B1_POSIPI` → `produtos.ncm`), e repetido na
  // linha da nota criaria duas versões do mesmo dado.
  quantidade: z.coerce.number().default(0),
  vlrUnitario: z.coerce.number().default(0),
  vlrDesconto: z.coerce.number().default(0),
  vlrTotal: z.coerce.number().default(0),
  vlrIcms: z.coerce.number().default(0),
  vlrIcmsSt: z.coerce.number().default(0),
  vlrIpi: z.coerce.number().default(0),
  // Alíquotas do item (D1_IPI, D1_PICM): o relatório de Compras as mostra, e
  // calcular pelo valor erra com base reduzida e ST. Opcionais: a integração
  // que ainda não as manda continua aceita.
  aliqIpi: z.coerce.number().nullable().optional().describe("Alíquota de IPI do item (D1_IPI), em %"),
  aliqIcms: z.coerce.number().nullable().optional().describe("Alíquota de ICMS do item (D1_PICM), em %"),
  peso: z.coerce.number().nullable().optional(),
  // Nota de saída que o item devolve: liga o retorno de comodato à remessa
  // (17/11/2026). Opcionais, como as alíquotas.
  notaOrigem: z.string().trim().max(20).nullable().optional().describe("Número da nota de saída devolvida (D1_NFORI)"),
  serieOrigem: z.string().trim().max(5).nullable().optional().describe("Série da nota de saída devolvida (D1_SERIORI)"),
  itemOrigem: z.coerce.number().int().nullable().optional().describe("Item da nota de saída devolvida (D1_ITEMORI)"),
  // Classificação do item (Central de Notas, fase 4, 12/12/2026). Opcionais:
  // a integração que ainda não manda continua aceita.
  tes: z.string().trim().max(5).nullable().optional().describe("TES do item (D1_TES); vazio = não classificado (pré-nota)"),
  centroCusto: z.string().trim().max(20).nullable().optional().describe("Centro de custo (D1_CC)"),
  pedidoCompra: z.string().trim().max(20).nullable().optional().describe("Pedido de compra (D1_PEDIDO)"),
  itemPedidoCompra: z.string().trim().max(10).nullable().optional().describe("Item do pedido de compra (D1_ITEMPC)"),
  ativo: z.boolean().default(true),
});
export type IntegracaoNotaEntradaItem = z.infer<
  typeof integracaoNotaEntradaItemSchema
>;

/** Parcela do contas a pagar gerada pela nota de entrada (SE2). */
export const integracaoNotaEntradaParcelaSchema = z.object({
  parcela: z.string().trim().max(5).default("").describe("E2_PARCELA; vazia na parcela única"),
  vencimento: dataCivilSchema.nullable().optional().describe("E2_VENCTO"),
  vencimentoReal: dataCivilSchema.nullable().optional().describe("E2_VENCREA — em dia útil"),
  valor: z.coerce.number().default(0),
  saldo: z.coerce.number().default(0).describe("Quanto falta pagar; zero = paga"),
  dtBaixa: dataCivilSchema.nullable().optional().describe("Data da última baixa"),
  natureza: z.string().trim().max(20).nullable().optional().describe("Natureza financeira (código)"),
});
export type IntegracaoNotaEntradaParcela = z.infer<typeof integracaoNotaEntradaParcelaSchema>;

export const integracaoNotaEntradaCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do registro no ERP"),
  codigoErp: codigoErpSchema,
  fornecedorChave: chaveOpcionalSchema().describe(
    "chave do fornecedor — nas notas de compra (tipo 'N')",
  ),
  clienteChave: chaveOpcionalSchema().describe(
    "chave do cliente — nas devoluções de venda (tipo 'D')",
  ),
  condicaoChave: chaveOpcionalSchema().describe(
    "chave da condição de pagamento",
  ),
  numero: z.string().trim().min(1).max(20),
  serie: z.string().trim().max(5).nullable().optional(),
  especieFiscal: z.string().trim().max(10).nullable().optional(),
  tipo: z.string().trim().max(10).nullable().optional(),
  dtEmissao: dataCivilSchema
    .nullable()
    .optional()
    .describe("Data do documento do fornecedor; ano/mes são derivados dela"),
  dtEntrada: dataCivilSchema
    .nullable()
    .optional()
    .describe("Quando a mercadoria foi recebida"),
  vlrBruto: z.coerce.number().default(0),
  vlrMercadoria: z.coerce.number().default(0),
  vlrItens: z.coerce.number().default(0),
  vlrDesconto: z.coerce.number().default(0),
  vlrIcms: z.coerce.number().default(0),
  vlrIcmsSt: z.coerce.number().default(0),
  vlrIpi: z.coerce.number().default(0),
  vlrFrete: z.coerce.number().default(0),
  vlrSeguro: z.coerce.number().default(0),
  vlrDespesa: z.coerce.number().default(0),
  chaveNfe: z.string().trim().max(44).nullable().optional(),
  dtNfe: dataCivilSchema.nullable().optional(),
  // Mensagem da nota (F2_MENNOTA/F1_MENNOTA é memo no ERP): no banco é
  // texto sem limite. Os 500 de antes recusavam a nota inteira.
  mensagem: z.string().trim().max(10000).nullable().optional(),
  // Classificação (fase 4): o F1_STATUS como está — vazio vai vazio, e omitido
  // é "a integração ainda não manda". A plataforma decide pré-nota ×
  // classificada pela TES dos itens.
  statusErp: z.string().trim().max(5).nullable().optional().describe("Situação da nota no ERP (F1_STATUS), como está; vazio é aceito"),
  natureza: z.string().trim().max(20).nullable().optional().describe("Natureza financeira (código), se a SF1 tiver o campo"),
  // F1_DUPL: a nota gerou contas a pagar. Mesmo comportamento da saída
  // (F2_DUPL): vazio = não gerou; omitido = a plataforma não sabe.
  duplicata: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .optional()
    .describe(
      "F1_DUPL — número da duplicata gerada; vazio ou null = a nota não gerou financeiro",
    ),
  parcelas: z
    .array(integracaoNotaEntradaParcelaSchema)
    .max(200)
    .nullable()
    .optional()
    .describe("Parcelas do contas a pagar; a lista enviada substitui a anterior. Vazia = sem título"),
  ativo: z.boolean().default(true),
  itens: z
    .array(integracaoNotaEntradaItemSchema)
    .default([])
    .describe("Sincroniza itens; delete=true exclui somente a linha informada"),
});
export type IntegracaoNotaEntradaCreate = z.infer<
  typeof integracaoNotaEntradaCreateSchema
>;

export const integracaoNotaEntradaUpdateSchema =
  parcial(integracaoNotaEntradaCreateSchema.omit({ chave: true }));
export type IntegracaoNotaEntradaUpdate = z.infer<
  typeof integracaoNotaEntradaUpdateSchema
>;

export const integracaoNotaEntradaSchema =
  integracaoNotaEntradaCreateSchema.extend({
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  });
export type IntegracaoNotaEntrada = z.infer<typeof integracaoNotaEntradaSchema>;

export const integracaoNotaEntradaQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  fornecedorChave: chaveOpcionalSchema().describe(
    "Filtra pela chave do fornecedor",
  ),
  clienteChave: chaveOpcionalSchema().describe(
    "Filtra pela chave do cliente (devoluções)",
  ),
  tipo: z
    .string()
    .trim()
    .max(1)
    .optional()
    .describe("'N' compra, 'D' devolução de venda"),
});
export type IntegracaoNotaEntradaQuery = z.infer<
  typeof integracaoNotaEntradaQuerySchema
>;

export const INTEGRACAO_NOTA_ENTRADA_CREATE_EXAMPLE: IntegracaoNotaEntradaCreate =
  {
    // F1_FILIAL-F1_DOC-F1_SERIE-F1_FORNECE-F1_LOJA-F1_FORMUL-F1_TIPO
    chave: "01-000004212-1  -000042-01-N-N",
    codigoErp: "000004212",
    fornecedorChave: "01-000042-01",
    clienteChave: null,
    condicaoChave: "01-001",
    numero: "000004212",
    serie: "1",
    especieFiscal: "SPED",
    tipo: "N",
    dtEmissao: new Date("2026-08-28T00:00:00.000Z"),
    dtEntrada: new Date("2026-09-01T00:00:00.000Z"),
    vlrBruto: 8420.75,
    vlrMercadoria: 7900,
    vlrItens: 7900,
    vlrDesconto: 0,
    vlrIcms: 1343,
    vlrIcmsSt: 210.75,
    vlrIpi: 0,
    vlrFrete: 310,
    vlrSeguro: 0,
    vlrDespesa: 0,
    chaveNfe: "50260800000000000191550010000042121000042120",
    dtNfe: new Date("2026-08-28T00:00:00.000Z"),
    mensagem: null,
    ativo: true,
    itens: [
      {
        delete: false,
        // D1_FILIAL-D1_DOC-D1_SERIE-D1_FORNECE-D1_LOJA-D1_COD-D1_ITEM
        chave: "01-000004212-1  -000042-01-11400443-0001",
        produtoChave: "01-11400443",
        armazemChave: "01-01",
        item: 1,
        cfop: "1102",
        quantidade: 200,
        vlrUnitario: 39.5,
        vlrDesconto: 0,
        vlrTotal: 7900,
        vlrIcms: 1343,
        vlrIcmsSt: 210.75,
        vlrIpi: 0,
        peso: 1040,
        ativo: true,
      },
    ],
  };

export const INTEGRACAO_NOTA_ENTRADA_EXAMPLE: IntegracaoNotaEntrada = {
  ...INTEGRACAO_NOTA_ENTRADA_CREATE_EXAMPLE,
  id: "5e6f7a8b-9c0d-4e1f-a203-4b5c6d7e8f90",
  createdAt: "2026-09-08T12:00:00.000Z",
  updatedAt: "2026-09-08T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Títulos a receber — identificado pela chave.
// ------------------------------------------------------------------

// ------------------------------------------------------------------
// Baixas do título (mestre-detalhe) — o que o cliente pagou de verdade.
// ------------------------------------------------------------------
// Espelho da SE5 do ERP. A plataforma **não cria, não altera e não
// estorna** baixa: ela é ato financeiro do ERP e chega só por aqui.
//
// Vem como lista dentro do título, com as mesmas regras de item das notas:
// `delete: true` exclui a linha pela chave; linha ausente do payload **não** é
// excluída. Um estorno no ERP, portanto, precisa vir como `delete: true` — some
// da coleta não basta, senão a baixa estornada ficaria para sempre na
// plataforma.
//
// Os encargos são sempre positivos: o sinal está no nome do campo. Desconto de
// R$ 10 é `desconto: 10`, nunca `-10`.
export const integracaoTituloReceberBaixaSchema = z.object({
  delete: z
    .boolean()
    .default(false)
    .describe("Quando true, exclui somente esta baixa pela chave"),
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do movimento de baixa no ERP"),
  data: dataCoagida()
    .nullable()
    .optional()
    .describe("Data da baixa (E5_DATA no ERP)"),
  valor: z.coerce
    .number()
    .default(0)
    .describe("Principal do título amortizado nesta baixa, sem encargos"),
  juros: z.coerce.number().default(0).describe("Juros recebidos, em reais"),
  multa: z.coerce.number().default(0).describe("Multa recebida, em reais"),
  desconto: z.coerce
    .number()
    .default(0)
    .describe("Desconto concedido na baixa, em reais e positivo"),
  abatimento: z.coerce
    .number()
    .default(0)
    .describe("Abatimento concedido na baixa, em reais e positivo"),
  impostosRetidos: z.coerce
    .number()
    .default(0)
    .describe(
      "Total retido de impostos na liquidação (IRRF, PIS, COFINS, CSLL, ISS), em reais e positivo",
    ),
  motivo: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .describe("Motivo da baixa no ERP (E5_MOTBX: NOR, CMP, DAC…)"),
  historico: z.string().trim().max(500).nullable().optional(),
  banco: z
    .string()
    .trim()
    .max(10)
    .nullable()
    .optional()
    .describe("Banco em que o dinheiro entrou, não a conta de cobrança"),
  agencia: z.string().trim().max(10).nullable().optional(),
  conta: z.string().trim().max(20).nullable().optional(),
  ativo: z.boolean().default(true),
});
export type IntegracaoTituloReceberBaixa = z.infer<
  typeof integracaoTituloReceberBaixaSchema
>;

export const integracaoTituloReceberCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do registro no ERP"),
  codigoErp: codigoErpSchema,
  clienteChave: chaveOpcionalSchema(),
  vendedorChave: chaveOpcionalSchema(),
  numero: z.string().trim().min(1).max(20),
  parcela: z.string().trim().max(5).nullable().optional(),
  prefixo: z.string().trim().max(10).nullable().optional(),
  tipo: z.string().trim().max(5).nullable().optional(),
  emissao: dataCivilSchema.nullable().optional(),
  vencimento: dataCivilSchema.nullable().optional(),
  vencimentoReal: dataCivilSchema.nullable().optional(),
  valor: z.coerce.number().default(0),
  saldo: z.coerce.number().default(0),
  acrescimo: z.coerce.number().nullable().optional(),
  decrescimo: z.coerce.number().nullable().optional(),
  dtBaixa: dataCivilSchema.nullable().optional(),
  formaPgto: z.string().trim().max(5).nullable().optional(),
  historico: z.string().trim().max(500).nullable().optional(),
  ativo: z.boolean().default(true),

  // Baixas do título. Omitir a lista não mexe nas baixas já gravadas; mandar
  // `[]` também não apaga nada — para excluir, a linha vem com `delete: true`.
  baixas: z
    .array(integracaoTituloReceberBaixaSchema)
    .default([])
    .describe("Sincroniza baixas; delete=true exclui somente a linha informada"),

  // ---- Cobrança bancária: o que a 2ª via de boleto precisa saber ----
  // (ver docs/planos/segunda-via-danfe-boleto.md). Todos opcionais: título de
  // outra forma de pagamento (dinheiro, depósito, PIX) não tem boleto.
  nossoNumero: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .optional()
    .describe(
      "Identificação do boleto no banco, gerada pelo ERP no registro. Sem ela a plataforma não emite 2ª via.",
    ),
  carteira: z
    .string()
    .trim()
    .max(2)
    .nullable()
    .optional()
    .describe(
      "Carteira do título, quando difere da carteira da conta de cobrança",
    ),
  contaBancariaDescricao: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .optional()
    .describe(
      "Conta de cobrança usada no registro, pela descrição cadastrada na plataforma. Omitido = conta padrão da empresa.",
    ),
  codigoBarras: z
    .string()
    .trim()
    .max(44)
    .nullable()
    .optional()
    .describe(
      "Código de barras como o banco registrou (44 dígitos). Quando enviado, prevalece sobre o cálculo da plataforma. Com outro tamanho é ignorado (fica vazio) e o título entra.",
    ),
  linhaDigitavel: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .describe(
      "Linha digitável registrada (47 dígitos). Derivada do código de barras quando omitida.",
    ),

  // ---- Boleto: o título carrega tudo que o PDF precisa ----
  // O ERP manda o desenho inteiro do boleto junto com o título, e a plataforma
  // renderiza sem depender de cadastro de conta de cobrança. É mais campo
  // repetido em cada título, e em troca não existe a classe de erro em que o
  // boleto sai com a conta errada porque um cadastro na plataforma ficou
  // desatualizado em relação ao ERP — quem registra o boleto no banco é o ERP,
  // e é a informação dele que vale.
  //
  // `contaBancariaDescricao` continua servindo para agrupar e exibir; a emissão
  // não depende mais dela.
  //
  // Todos opcionais: título de outra forma de pagamento (dinheiro, depósito,
  // PIX) não tem boleto e não traz nenhum deles.
  banco: z
    .string()
    .trim()
    .max(3)
    .nullable()
    .optional()
    .describe(
      "Código de compensação do banco cobrador (E1_PORTADO no ERP). 237 = Bradesco.",
    ),
  bancoNome: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .describe("Nome do banco, como sai no cabeçalho do boleto."),
  bancoCodigoCompensacao: z
    .string()
    .trim()
    .max(5)
    .nullable()
    .optional()
    .describe(
      'Código de compensação com o dígito, impresso ao lado do logo ("237-2"). Vem pronto do ERP para a plataforma não precisar manter a tabela de dígitos da FEBRABAN.',
    ),
  agencia: z
    .string()
    .trim()
    .max(6)
    .nullable()
    .optional()
    .describe("Agência sem o dígito verificador."),
  agenciaDv: z
    .string()
    .trim()
    .max(1)
    .nullable()
    .optional()
    .describe("Dígito verificador da agência."),
  conta: z
    .string()
    .trim()
    .max(12)
    .nullable()
    .optional()
    .describe("Conta corrente sem o dígito verificador."),
  contaDv: z
    .string()
    .trim()
    .max(1)
    .nullable()
    .optional()
    .describe("Dígito verificador da conta."),
  beneficiarioNome: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .describe(
      "Cedente: razão social da empresa emissora, como aparece no boleto.",
    ),
  beneficiarioDocumento: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .optional()
    .describe("CNPJ do beneficiário, já formatado."),
  beneficiarioEndereco: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .describe("Endereço do beneficiário em uma linha."),
  localPagamento: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .describe(
      'Instrução de onde pagar (ex.: "Pagável preferencialmente em qualquer Agência Bradesco").',
    ),
  aceite: z
    .string()
    .trim()
    .max(3)
    .nullable()
    .optional()
    .describe('Aceite do sacado ("Sim" ou "Não").'),
  especieDocumento: z
    .string()
    .trim()
    .max(5)
    .nullable()
    .optional()
    .describe('Espécie do documento ("DM" = duplicata mercantil).'),
  // Juros, multa e desconto vão em **reais**, não em percentual: quem calcula é
  // o ERP, sobre o saldo e os parâmetros dele. Se os dois lados calculassem,
  // divergiriam — e divergência no valor cobrado vira contestação no caixa.
  nossoNumeroDac: z
    .string()
    .trim()
    .max(2)
    .nullable()
    .optional()
    .describe(
      "Dígito verificador do nosso número, como o ERP o calculou. O Bradesco imprime carteira/nossoNumero-DAC (09/00000001160-8). Omitido, a plataforma recalcula.",
    ),
  jurosValorDia: z.coerce
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe(
      "Juros de mora por dia de atraso, em reais, calculado pelo ERP sobre o saldo.",
    ),
  multaValor: z.coerce
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe("Multa por atraso, em reais, calculada pelo ERP sobre o saldo."),
  descontoValor: z.coerce
    .number()
    .min(0)
    .nullable()
    .optional()
    .describe(
      "Desconto concedido até o vencimento, em reais. Diferente de decrescimo, que é do título.",
    ),
  instrucoes: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .optional()
    .describe(
      "Instruções ao caixa, uma por linha, já com os valores calculados sobre o saldo deste título.",
    ),
});
export type IntegracaoTituloReceberCreate = z.infer<
  typeof integracaoTituloReceberCreateSchema
>;

export const integracaoTituloReceberUpdateSchema =
  parcial(integracaoTituloReceberCreateSchema.omit({ chave: true }));
export type IntegracaoTituloReceberUpdate = z.infer<
  typeof integracaoTituloReceberUpdateSchema
>;

export const integracaoTituloReceberSchema =
  integracaoTituloReceberCreateSchema.extend({
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  });
export type IntegracaoTituloReceber = z.infer<
  typeof integracaoTituloReceberSchema
>;

export const integracaoTituloReceberQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoTituloReceberQuery = z.infer<
  typeof integracaoTituloReceberQuerySchema
>;

export const INTEGRACAO_TITULO_RECEBER_CREATE_EXAMPLE: IntegracaoTituloReceberCreate =
  {
    chave: "01-1  -000116067-A-NF ",
    codigoErp: "000116067",
    clienteChave: "01-004417-01",
    vendedorChave: "01-000234",
    numero: "000116067",
    parcela: "A",
    prefixo: "NF",
    tipo: "NF",
    emissao: new Date("2026-06-30T00:00:00.000Z"),
    vencimento: new Date("2026-07-28T00:00:00.000Z"),
    vencimentoReal: new Date("2026-07-28T00:00:00.000Z"),
    valor: 1260.5,
    saldo: 1260.5,
    acrescimo: null,
    decrescimo: null,
    dtBaixa: null,
    formaPgto: "B",
    historico: null,
    ativo: true,
    // Título em aberto não tem baixa. Quando é baixado, a lista traz um
    // movimento por pagamento — aqui vai o formato:
    // { chave: "01-BCO-000000123", data: …, valor: 1260.5, juros: 8.4,
    //   multa: 25.21, desconto: 0, abatimento: 0, impostosRetidos: 0,
    //   motivo: "NOR", delete: false, ativo: true }
    baixas: [],
    nossoNumero: "00000001160",
    carteira: "09",
    contaBancariaDescricao: "Bradesco 237 — carteira 09",
    codigoBarras: null,
    linhaDigitavel: null,
    banco: "237",
    bancoNome: "BRADESCO",
    bancoCodigoCompensacao: "237-2",
    agencia: "1108",
    agenciaDv: "6",
    conta: "0630524",
    contaDv: "5",
    beneficiarioNome: "EMPRESA EXEMPLO LTDA - 01",
    beneficiarioDocumento: "19.654.062/0001-45",
    beneficiarioEndereco:
      "Rua Capital, 1256 - Centro - Chapadao do Sul/MS - CEP 79560-000",
    localPagamento: "Pagável preferencialmente em qualquer Agência Bradesco",
    aceite: "Sim",
    especieDocumento: "DM",
    nossoNumeroDac: "8",
    jurosValorDia: 0.42,
    multaValor: 25.21,
    descontoValor: null,
    instrucoes: null,
  };

export const INTEGRACAO_TITULO_RECEBER_EXAMPLE: IntegracaoTituloReceber = {
  ...INTEGRACAO_TITULO_RECEBER_CREATE_EXAMPLE,
  id: "1e2f3a4b-5c6d-4e7f-8091-a2b3c4d5e6f7",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Orçamentos (mestre-detalhe) — identificado pela chave.
// ------------------------------------------------------------------
// Sem oportunidadeCodigo: Oportunidade é um recurso interno do CRM (nasce só
// pela tela), sem chave de legado — vínculo a uma oportunidade, se desejado,
// é feito depois manualmente na tela. dataRetorno preenchida (ou alterada)
// gera a mesma Atividade de acompanhamento automática de quando o orçamento
// é criado pela tela.

export const integracaoOrcamentoItemSchema = z.object({
  id: z
    .string()
    .uuid()
    .optional()
    .describe(
      "id do item na plataforma. Só na leitura: é por ele que o ERP devolve a chave do SC6 no PATCH de pendentes",
    ),
  delete: z
    .boolean()
    .default(false)
    .describe("Quando true, exclui somente este item pela chave"),
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do item no ERP"),
  produtoChave: chaveObrigatoriaSchema().describe("chave do produto"),
  quantidade: z.coerce.number().positive(),
  vlrUnitario: z.coerce.number().min(0),
  percComissao: z.coerce
    .number()
    .min(0)
    .max(100)
    .nullable()
    .optional()
    .describe("Percentual de comissão apurado na linha"),
  regraDescontoChave: chaveOpcionalSchema().describe(
    "chave da regra de desconto (Z0_FILIAL-Z0_CODIGO)",
  ),
});
export type IntegracaoOrcamentoItem = z.infer<
  typeof integracaoOrcamentoItemSchema
>;

export const integracaoOrcamentoCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de identidade do registro no ERP"),
  codigoErp: codigoErpSchema,
  clienteChave: chaveObrigatoriaSchema(),
  vendedorChave: chaveObrigatoriaSchema(),
  condicaoPagamentoChave: chaveOpcionalSchema(),
  titulo: z.string().trim().min(1).max(150),
  status: statusOrcamentoSchema.default("rascunho"),
  dataValidade: dataCivilSchema.nullable().optional(),
  dataRetorno: dataCoagida().nullable().optional(),
  observacao: z.string().trim().max(1000).nullable().optional(),
  ativo: z.boolean().default(true),
  itens: z
    .array(integracaoOrcamentoItemSchema)
    .default([])
    .describe("Sincroniza itens; delete=true exclui somente a linha informada"),
});
export type IntegracaoOrcamentoCreate = z.infer<
  typeof integracaoOrcamentoCreateSchema
>;

export const integracaoOrcamentoUpdateSchema = parcial(integracaoOrcamentoCreateSchema.omit({ chave: true }));
export type IntegracaoOrcamentoUpdate = z.infer<
  typeof integracaoOrcamentoUpdateSchema
>;

export const integracaoOrcamentoSchema = integracaoOrcamentoCreateSchema.extend(
  {
    id: z.string().uuid(),
    // Só leitura (2026-11-16): ordem de compra do cliente e vendedor que
    // incluiu o orçamento em carteira alheia, para o pedido no ERP.
    pedidoCompraCliente: z
      .string()
      .nullable()
      .describe(
        "Ordem/pedido de compra do cliente (até 9 caracteres): C6_PEDCLI em cada item e o texto \"Ordem/Pedido de compra n.:\" no C5_XOBSVEN; null quando não informado",
      ),
    vendedorInclusaoChave: z
      .string()
      .nullable()
      .describe(
        "Chave do vendedor de quem incluiu o orçamento, quando não é o vendedor da carteira (C5_XVDMAX); null quando foi o próprio vendedor",
      ),
    // Só leitura: o ERP grava no pedido (C5_XOBSVEN, junto da observação),
    // não envia de volta. Preenchidos só com o desconto autorizado agora.
    descontoSolicitadoPor: z
      .string()
      .nullable()
      .describe(
        "Nome de quem pediu a liberação do desconto; null sem autorização vigente ou quando o superior liberou sem pedido",
      ),
    descontoSolicitacaoMotivo: z
      .string()
      .nullable()
      .describe(
        "Por que o vendedor pediu o desconto; null sem autorização vigente ou quando o superior liberou sem pedido",
      ),
    descontoAutorizadoPor: z
      .string()
      .nullable()
      .describe("Nome de quem liberou o desconto acima do máximo; null sem autorização vigente"),
    descontoAutorizadoEm: z
      .string()
      .nullable()
      .describe(
        "Data e hora da liberação, já no horário local da plataforma: dd/mm/aaaa hh:mm; null sem autorização vigente",
      ),
    descontoJustificativa: z
      .string()
      .nullable()
      .describe(
        "Justificativa de quem liberou o desconto acima do máximo; null sem autorização vigente",
      ),
    ...auditFieldsSchema.shape,
  },
);
export type IntegracaoOrcamento = z.infer<typeof integracaoOrcamentoSchema>;

export const integracaoOrcamentoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  status: statusOrcamentoSchema.optional(),
});
export type IntegracaoOrcamentoQuery = z.infer<
  typeof integracaoOrcamentoQuerySchema
>;

// Vincula um orçamento aprovado criado na plataforma (sem chave) ao pedido
// que o ERP gerou a partir dele — ver GET/PATCH .../pendentes abaixo. Pedido
// e itens voltam juntos: a chave do SC5 e, para cada item do orçamento (pelo
// id que o GET de pendentes expõe), a chave do SC6. Só pode ser feito uma vez
// por orçamento (não pode reatribuir).
export const integracaoOrcamentoVincularSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave de integração do pedido gerado: C5_FILIAL-C5_NUM"),
  codigoErp: codigoErpSchema.describe("Número do pedido (C5_NUM), informativo"),
  itens: z
    .array(
      z.object({
        id: z.string().uuid().describe("id do item do orçamento na plataforma"),
        chave: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .describe(
            "Chave de integração do item do pedido: C6_FILIAL-C6_NUM-C6_ITEM-C6_PRODUTO",
          ),
      }),
    )
    .default([])
    .describe("Chave do SC6 de cada item do orçamento"),
});
export type IntegracaoOrcamentoVincular = z.infer<
  typeof integracaoOrcamentoVincularSchema
>;

export const INTEGRACAO_ORCAMENTO_CREATE_EXAMPLE: IntegracaoOrcamentoCreate = {
  chave: "01-000123",
  codigoErp: "000123",
  clienteChave: "01-004417-01",
  vendedorChave: "01-000234",
  condicaoPagamentoChave: "01-001",
  titulo: "Proposta — reposição de estoque linha de limpeza",
  status: "enviado",
  dataValidade: new Date("2026-08-20T00:00:00.000Z"),
  dataRetorno: new Date("2026-08-11T00:00:00.000Z"),
  observacao: null,
  ativo: true,
  itens: [
    {
      delete: false,
      chave: "01-000123-01-11400443",
      produtoChave: "01-11400443",
      quantidade: 5,
      vlrUnitario: 735.3,
      regraDescontoChave: null,
    },
  ],
};

export const INTEGRACAO_ORCAMENTO_EXAMPLE: IntegracaoOrcamento = {
  ...INTEGRACAO_ORCAMENTO_CREATE_EXAMPLE,
  id: "0d1e2f3a-4b5c-4d6e-7f80-91a2b3c4d5e6",
  pedidoCompraCliente: "OC4512",
  vendedorInclusaoChave: "01-000301",
  descontoSolicitadoPor: "JOAO",
  descontoSolicitacaoMotivo: "Cliente comparou com a concorrência e pediu o mesmo preço",
  descontoAutorizadoPor: "ALEXANDER MARCO DA SILVA VELASQUEZ",
  descontoAutorizadoEm: "10/11/2026 14:32",
  descontoJustificativa: "Cliente fechou volume do trimestre",
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const INTEGRACAO_ORCAMENTO_VINCULAR_EXAMPLE: IntegracaoOrcamentoVincular =
  {
    chave: "01-004512",
    codigoErp: "004512",
    itens: [
      {
        id: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
        chave: "01-004512-01-11400443",
      },
    ],
  };

// O ERP recusou gravar o pedido do orçamento pendente (MATA410). O orçamento
// continua na fila de pendentes e mostra o motivo; o próximo vínculo limpa.
export const integracaoOrcamentoErroSchema = z.object({
  mensagem: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .describe("Motivo da recusa no ERP (log do ExecAuto)"),
});
export type IntegracaoOrcamentoErro = z.infer<
  typeof integracaoOrcamentoErroSchema
>;

export const INTEGRACAO_ORCAMENTO_ERRO_EXAMPLE: IntegracaoOrcamentoErro = {
  mensagem:
    "ExecAuto MATA410: AJUDA:OBRIGAT Um ou mais campos obrigatórios não foram preenchidos. Tp. Venda",
};

// ------------------------------------------------------------------
// Pedidos de venda (SC5/SC6) — situação do pedido gerado de um orçamento.
// ------------------------------------------------------------------
// Acha o orçamento pela chave do pedido (a mesma que o PATCH
// .../pendentes/{id} gravou nele) e atualiza a situação, a quebra e as notas.
// Pedido digitado direto no ERP não tem orçamento: com cliente, vendedor e
// emissão, entra como histórico (orçamento de origem "erp", espelho do
// pedido — docs/planos/2026-09-30-historico-pedidos-erp.md); sem eles, volta
// como erro no relatório do lote. "excluido": true = pedido excluído no ERP →
// situação Cancelado.

export const integracaoPedidoItemSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave do item do pedido: C6_FILIAL-C6_NUM-C6_ITEM-C6_PRODUTO"),
  produtoChave: chaveObrigatoriaSchema().describe("chave do produto"),
  quantidade: z.coerce.number().min(0).describe("C6_QTDVEN"),
  vlrUnitario: z.coerce.number().min(0).describe("C6_PRCVEN"),
  quantidadeEntregue: z.coerce
    .number()
    .min(0)
    .default(0)
    .describe("C6_QTDENT — quanto já foi faturado"),
});
export type IntegracaoPedidoItem = z.infer<typeof integracaoPedidoItemSchema>;

export const integracaoPedidoNotaSchema = z.object({
  numero: z.string().trim().min(1).max(20).describe("F2_DOC"),
  serie: z.string().trim().max(5).default("").describe("F2_SERIE"),
  emissao: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD")
    .describe("F2_EMISSAO, AAAA-MM-DD"),
});

export const integracaoPedidoCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave do pedido: C5_FILIAL-C5_NUM — a do vínculo do orçamento"),
  codigoErp: codigoErpSchema.describe("C5_NUM, informativo"),
  situacao: situacaoErpOrcamentoSchema.describe(
    "Situação calculada no ERP. \"cancelado\" aqui é o pedido encerrado por " +
      "eliminação de resíduo (continua existindo, com as notas); o pedido " +
      "excluído vem como \"excluido\": true ou DELETE",
  ),
  itens: z
    .array(integracaoPedidoItemSchema)
    .default([])
    .describe("Todos os itens ativos do pedido — a quebra é calculada sobre eles"),
  notas: z
    .array(integracaoPedidoNotaSchema)
    .default([])
    .describe("Notas de saída do pedido (SD2 pelo D2_PEDIDO)"),
  // Só usados quando o pedido não tem orçamento (digitado no ERP) e entra
  // como histórico; no pedido da plataforma são ignorados.
  clienteChave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .optional()
    .describe("chave do cliente (SA1) — obrigatório no pedido digitado no ERP"),
  vendedorChave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .optional()
    .describe("chave do vendedor (C5_VEND1) — obrigatório no pedido digitado no ERP"),
  condicaoPagamentoChave: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .describe("chave da condição de pagamento (C5_CONDPAG)"),
  emissao: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD")
    .optional()
    .describe("C5_EMISSAO, AAAA-MM-DD — obrigatório no pedido digitado no ERP"),
  // Pedido que nasceu de um orçamento da plataforma: o ERP grava o id do
  // orçamento no pedido (C5_XIDPLA) e a origem (C5_ORGPED = "P"). Com eles a
  // atualização acha o orçamento de origem mesmo sem o vínculo da chave, e o
  // pedido da plataforma nunca vira histórico novo.
  orcamentoId: z
    .string()
    .uuid()
    .optional()
    .describe("id do orçamento da plataforma gravado no pedido (C5_XIDPLA)"),
  origemPlataforma: z
    .boolean()
    .optional()
    .describe("pedido da plataforma (C5_ORGPED = P): atualiza o orçamento, nunca cria histórico"),
  // Ausente = o ERP ainda não manda o campo (não mexe no que está gravado);
  // null = pedido sem transportadora.
  transportadora: z
    .object({
      nome: z.string().trim().min(1).max(120).describe("A4_NOME"),
      documento: z
        .string()
        .trim()
        .max(20)
        .nullable()
        .optional()
        .describe("A4_CGC, só números"),
    })
    .nullable()
    .optional()
    .describe("Transportadora do pedido (C5_TRANSP), mostrada antes de faturar"),
});
export type IntegracaoPedidoCreate = z.infer<
  typeof integracaoPedidoCreateSchema
>;

// Resposta do POST e do DELETE: o orçamento que o pedido atualizou. O `id` é o
// do orçamento na plataforma — é o que o ERP guarda como chave de destino.
export const integracaoPedidoSchema = z.object({
  id: z.string().uuid().describe("id do orçamento que gerou o pedido"),
  chave: z.string(),
  situacaoErp: situacaoErpOrcamentoSchema.nullable(),
  comQuebra: z.boolean(),
});
export type IntegracaoPedido = z.infer<typeof integracaoPedidoSchema>;

export const INTEGRACAO_PEDIDO_EXAMPLE: IntegracaoPedido = {
  id: "0d1e2f3a-4b5c-4d6e-7f80-91a2b3c4d5e6",
  chave: "01-004512",
  situacaoErp: "faturado_parcial",
  comQuebra: false,
};

export const INTEGRACAO_PEDIDO_CREATE_EXAMPLE: IntegracaoPedidoCreate = {
  chave: "01-004512",
  codigoErp: "004512",
  situacao: "faturado_parcial",
  itens: [
    {
      chave: "01-004512-01-11400443",
      produtoChave: "01-11400443",
      quantidade: 5,
      vlrUnitario: 735.3,
      quantidadeEntregue: 2,
    },
  ],
  notas: [{ numero: "000081234", serie: "1", emissao: "2026-09-29" }],
};

// ------------------------------------------------------------------
// Regras de desconto (mestre-detalhe) — identificado pela chave (Z0_FILIAL-Z0_CODIGO).
// ------------------------------------------------------------------
// As faixas vêm no mesmo corpo. delete=true remove somente a sequência
// informada; as demais são incluídas ou atualizadas.

export const integracaoRegraDescontoFaixaSchema = z.object({
  delete: z
    .boolean()
    .default(false)
    .describe("Quando true, exclui somente esta faixa pela sequencia"),
  sequencia: z.coerce.number().int().min(1).describe("Z0_SEQ"),
  percInicial: z.coerce
    .number()
    .min(0)
    .max(100)
    .describe("Desconto inicial da faixa (Z0_PERCDE)"),
  percFinal: z.coerce
    .number()
    .min(0)
    .max(100)
    .describe("Desconto final da faixa (Z0_PERCATE)"),
  percBaseComissao: z.coerce
    .number()
    .min(0)
    .max(100)
    .describe("% da comissão cheia paga nesta faixa (Z0_BASE)"),
});
export type IntegracaoRegraDescontoFaixa = z.infer<
  typeof integracaoRegraDescontoFaixaSchema
>;

export const integracaoRegraDescontoCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .describe("Chave natural do registro (Z0_CODIGO)"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(120).describe("Z0_DESC"),
  percDescontoAutorizado: z.coerce
    .number()
    .min(0)
    .max(100)
    .default(0)
    .describe("Percentual de desconto autorizado (Z0_DESCAUT)"),
  percDescontoMaximo: z.coerce
    .number()
    .min(0)
    .max(100)
    .default(0)
    .describe("Percentual de desconto máximo (Z0_PERMAX)"),
  percComissao: z.coerce
    .number()
    .min(0)
    .max(100)
    .default(0)
    .describe("Comissão cheia da regra (Z0_COMISS)"),
  padrao: z
    .boolean()
    .default(false)
    .describe("Regra padrão da empresa (Z0_PADRAO)"),
  ativo: z.boolean().default(true),
  faixas: z
    .array(integracaoRegraDescontoFaixaSchema)
    .default([])
    .describe(
      "Sincroniza faixas; delete=true exclui somente a sequência informada",
    ),
});
export type IntegracaoRegraDescontoCreate = z.infer<
  typeof integracaoRegraDescontoCreateSchema
>;

export const integracaoRegraDescontoUpdateSchema =
  parcial(integracaoRegraDescontoCreateSchema.omit({ chave: true }));
export type IntegracaoRegraDescontoUpdate = z.infer<
  typeof integracaoRegraDescontoUpdateSchema
>;

export const integracaoRegraDescontoSchema =
  integracaoRegraDescontoCreateSchema.extend({
    id: z.string().uuid(),
    ...auditFieldsSchema.shape,
  });
export type IntegracaoRegraDesconto = z.infer<
  typeof integracaoRegraDescontoSchema
>;

export const integracaoRegraDescontoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoRegraDescontoQuery = z.infer<
  typeof integracaoRegraDescontoQuerySchema
>;

export const INTEGRACAO_REGRA_DESCONTO_CREATE_EXAMPLE: IntegracaoRegraDescontoCreate =
  {
    chave: "01-000001",
    codigoErp: "000001",
    descricao: "REGRA GERAL",
    percDescontoAutorizado: 35,
    percDescontoMaximo: 30,
    percComissao: 10,
    padrao: true,
    ativo: true,
    faixas: [
      {
        delete: false,
        sequencia: 1,
        percInicial: 0,
        percFinal: 10,
        percBaseComissao: 100,
      },
      {
        delete: false,
        sequencia: 2,
        percInicial: 10.01,
        percFinal: 15,
        percBaseComissao: 90,
      },
    ],
  };

export const INTEGRACAO_REGRA_DESCONTO_EXAMPLE: IntegracaoRegraDesconto = {
  ...INTEGRACAO_REGRA_DESCONTO_CREATE_EXAMPLE,
  id: "5f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b8c",
  createdAt: "2026-08-07T12:00:00.000Z",
  updatedAt: "2026-08-07T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

// ------------------------------------------------------------------
// Lote (PUT /integracao/<entidade>)
// ------------------------------------------------------------------

/**
 * Teto de registros por chamada. Acima disso a API responde 400.
 *
 * O número sai da carga inicial medida na base real: 119.439 registros. Em
 * lotes de 1.000 são ~120 chamadas, folgadas dentro do teto de 60 req/min —
 * contra ~33 horas no CRUD individual, que gastava uma requisição por
 * registro.
 */
export const INTEGRACAO_LOTE_MAX = 1000;

/**
 * Item que falhou, com a posição no array enviado.
 *
 * O ERP precisa do índice para saber **qual** registro reenviar: o
 * `chave` pode vir nulo justamente quando o payload está malformado, que é
 * um dos casos que caem aqui.
 */
export const integracaoLoteErroSchema = z.object({
  indice: z.number().int().min(0),
  chave: z.string().nullable(),
  mensagem: z.string(),
});
export type IntegracaoLoteErro = z.infer<typeof integracaoLoteErroSchema>;

/**
 * Relatório do lote. O lote **não** é tudo-ou-nada: cada registro é aplicado
 * na sua própria transação, e um item inválido não desfaz os que já passaram.
 *
 * É decisão de desenho, não limitação: numa carga de 1.000 notas, um item com
 * `vendedorChave` inexistente não pode obrigar a reenviar os outros 999. Por
 * isso a resposta é sempre 200 com o relatório — quem chama decide o que fazer
 * lendo `erros`, que vem vazio quando tudo passou.
 */
export const integracaoLoteResultadoSchema = z.object({
  processados: z.number().int().min(0),
  criados: z.number().int().min(0),
  atualizados: z.number().int().min(0),
  excluidos: z.number().int().min(0),
  erros: z.array(integracaoLoteErroSchema),
});
export type IntegracaoLoteResultado = z.infer<
  typeof integracaoLoteResultadoSchema
>;

/**
 * Envelope de entrada: `{ registros: [...] }` para qualquer entidade.
 *
 * O campo `excluido: true` num registro é o `DELETE` dentro do lote — era a
 * pendência nº 3 do plano da API. Sem ele, uma carga com inclusões e exclusões
 * misturadas (o caso normal de uma ressincronização) precisaria de duas
 * passadas, e a ordem entre elas mudaria o resultado.
 */
export function integracaoLoteSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    registros: z.array(item).min(1).max(INTEGRACAO_LOTE_MAX),
  });
}

/**
 * Acrescenta `excluido` ao schema de criação da entidade.
 *
 * Excluir exige **só a chave**: obrigar o ERP a remontar o registro inteiro
 * para apagá-lo seria pedir dado que ele já não tem — na origem a linha está
 * marcada como excluída, não preenchida. Já um registro de upsert continua
 * exigindo tudo o que o `create` exige.
 *
 * Por isso a validação é condicional, e não um `partial()` seco: `partial()`
 * deixaria passar uma inclusão sem `descricao`, que só explodiria lá no
 * service. E não é `union` porque a mensagem de erro de union ("nenhuma opção
 * casou") não diz ao ERP qual campo faltou — aqui os `issues` vêm do próprio
 * schema da entidade, com o caminho do campo.
 */
export type IntegracaoLoteItem<C> = Partial<C> & {
  chave: string;
  excluido?: boolean;
};

export function integracaoLoteItemSchema<T extends z.ZodObject>(
  create: T,
): z.ZodType<IntegracaoLoteItem<z.infer<T>>> {
  const schema = parcial(create)
    .extend({
      // Sem espaços nas pontas, como as chaves de referência: tabela
      // compartilhada do ERP manda a filial em branco ("  -01"), e a
      // referência a ela chega aparada ("-01"). Gravada com os espaços, a
      // chave nunca casava — categoria pai, produto, cliente, vendedor.
      chave: z.string().trim().min(1),
      excluido: z.boolean().optional(),
    })
    .superRefine((valor: { excluido?: boolean }, ctx: z.RefinementCtx) => {
      if (valor.excluido) return;
      const conferido = create.safeParse(valor);
      if (!conferido.success) {
        // zod 4: addIssue recebe a issue "crua"; a finalizada tem os mesmos
        // campos (código, caminho relativo à mesma raiz, mensagem).
        for (const issue of conferido.error.issues)
          ctx.addIssue(issue as Parameters<typeof ctx.addIssue>[0]);
      }
    });

  // O tipo inferido de um `parcial(...).extend()` sobre um genérico é
  // `{ [x: string]: any }` — o TS não carrega o shape concreto por essa
  // cadeia. A anotação acima devolve a precisão. É um `as` honesto: o tipo
  // declarado descreve o que o schema aceita, com os campos da entidade
  // opcionais no tipo porque no runtime eles só são exigidos quando
  // `excluido` não é true, e isso o sistema de tipos não expressa.
  return schema as unknown as z.ZodType<IntegracaoLoteItem<z.infer<T>>>;
}

export const INTEGRACAO_LOTE_RESULTADO_EXAMPLE: IntegracaoLoteResultado = {
  processados: 1000,
  criados: 120,
  atualizados: 875,
  excluidos: 4,
  erros: [
    {
      indice: 37,
      chave: "01-004417-01",
      mensagem: "vendedorChave '000999' não encontrado",
    },
  ],
};

// Um par por entidade: o item (payload da entidade + `excluido`) e o envelope.
// A repetição é intencional — cada nome exportado é o que o DTO do Nest
// consome, e um mapa genérico esconderia o schema de quem lê o controller.
export const integracaoCategoriaLoteItemSchema = integracaoLoteItemSchema(
  integracaoCategoriaCreateSchema,
);
export type IntegracaoCategoriaLoteItem = z.infer<
  typeof integracaoCategoriaLoteItemSchema
>;
export const integracaoCategoriaLoteSchema = integracaoLoteSchema(
  integracaoCategoriaLoteItemSchema,
);

export const integracaoCondicaoPagamentoLoteItemSchema =
  integracaoLoteItemSchema(integracaoCondicaoPagamentoCreateSchema);
export type IntegracaoCondicaoPagamentoLoteItem = z.infer<
  typeof integracaoCondicaoPagamentoLoteItemSchema
>;
export const integracaoCondicaoPagamentoLoteSchema = integracaoLoteSchema(
  integracaoCondicaoPagamentoLoteItemSchema,
);

export const integracaoArmazemLoteItemSchema = integracaoLoteItemSchema(
  integracaoArmazemCreateSchema,
);
export type IntegracaoArmazemLoteItem = z.infer<
  typeof integracaoArmazemLoteItemSchema
>;
export const integracaoArmazemLoteSchema = integracaoLoteSchema(
  integracaoArmazemLoteItemSchema,
);

export const integracaoProdutoLoteItemSchema = integracaoLoteItemSchema(
  integracaoProdutoCreateSchema,
);
export type IntegracaoProdutoLoteItem = z.infer<
  typeof integracaoProdutoLoteItemSchema
>;
export const integracaoProdutoLoteSchema = integracaoLoteSchema(
  integracaoProdutoLoteItemSchema,
);

export const integracaoVendedorLoteItemSchema = integracaoLoteItemSchema(
  integracaoVendedorCreateSchema,
);
export type IntegracaoVendedorLoteItem = z.infer<
  typeof integracaoVendedorLoteItemSchema
>;
export const integracaoVendedorLoteSchema = integracaoLoteSchema(
  integracaoVendedorLoteItemSchema,
);

export const integracaoClienteLoteItemSchema = integracaoLoteItemSchema(
  integracaoClienteCreateSchema,
);
export type IntegracaoClienteLoteItem = z.infer<
  typeof integracaoClienteLoteItemSchema
>;
export const integracaoClienteLoteSchema = integracaoLoteSchema(
  integracaoClienteLoteItemSchema,
);

export const integracaoTabelaPrecoLoteItemSchema = integracaoLoteItemSchema(
  integracaoTabelaPrecoCreateSchema,
);
export type IntegracaoTabelaPrecoLoteItem = z.infer<
  typeof integracaoTabelaPrecoLoteItemSchema
>;
export const integracaoTabelaPrecoLoteSchema = integracaoLoteSchema(
  integracaoTabelaPrecoLoteItemSchema,
);

export const integracaoEstoqueLoteItemSchema = integracaoLoteItemSchema(
  integracaoEstoqueCreateSchema,
);
export type IntegracaoEstoqueLoteItem = z.infer<
  typeof integracaoEstoqueLoteItemSchema
>;
export const integracaoEstoqueLoteSchema = integracaoLoteSchema(
  integracaoEstoqueLoteItemSchema,
);

export const integracaoObjetivoLoteItemSchema = integracaoLoteItemSchema(
  integracaoObjetivoCreateSchema,
);
export type IntegracaoObjetivoLoteItem = z.infer<
  typeof integracaoObjetivoLoteItemSchema
>;
export const integracaoObjetivoLoteSchema = integracaoLoteSchema(
  integracaoObjetivoLoteItemSchema,
);

export const integracaoNotaSaidaLoteItemSchema = integracaoLoteItemSchema(
  integracaoNotaSaidaCreateSchema,
);
export type IntegracaoNotaSaidaLoteItem = z.infer<
  typeof integracaoNotaSaidaLoteItemSchema
>;
export const integracaoNotaSaidaLoteSchema = integracaoLoteSchema(
  integracaoNotaSaidaLoteItemSchema,
);

export const integracaoFornecedorLoteItemSchema = integracaoLoteItemSchema(
  integracaoFornecedorCreateSchema,
);
export type IntegracaoFornecedorLoteItem = z.infer<
  typeof integracaoFornecedorLoteItemSchema
>;
export const integracaoFornecedorLoteSchema = integracaoLoteSchema(
  integracaoFornecedorLoteItemSchema,
);

export const integracaoNotaEntradaLoteItemSchema = integracaoLoteItemSchema(
  integracaoNotaEntradaCreateSchema,
);
export type IntegracaoNotaEntradaLoteItem = z.infer<
  typeof integracaoNotaEntradaLoteItemSchema
>;
export const integracaoNotaEntradaLoteSchema = integracaoLoteSchema(
  integracaoNotaEntradaLoteItemSchema,
);

export const integracaoTituloReceberLoteItemSchema = integracaoLoteItemSchema(
  integracaoTituloReceberCreateSchema,
);
export type IntegracaoTituloReceberLoteItem = z.infer<
  typeof integracaoTituloReceberLoteItemSchema
>;
export const integracaoTituloReceberLoteSchema = integracaoLoteSchema(
  integracaoTituloReceberLoteItemSchema,
);

export const integracaoOrcamentoLoteItemSchema = integracaoLoteItemSchema(
  integracaoOrcamentoCreateSchema,
);
export type IntegracaoOrcamentoLoteItem = z.infer<
  typeof integracaoOrcamentoLoteItemSchema
>;
export const integracaoOrcamentoLoteSchema = integracaoLoteSchema(
  integracaoOrcamentoLoteItemSchema,
);

export const integracaoPedidoLoteItemSchema = integracaoLoteItemSchema(
  integracaoPedidoCreateSchema,
);
export type IntegracaoPedidoLoteItem = z.infer<
  typeof integracaoPedidoLoteItemSchema
>;
export const integracaoPedidoLoteSchema = integracaoLoteSchema(
  integracaoPedidoLoteItemSchema,
);

export const integracaoRegraDescontoLoteItemSchema = integracaoLoteItemSchema(
  integracaoRegraDescontoCreateSchema,
);
export type IntegracaoRegraDescontoLoteItem = z.infer<
  typeof integracaoRegraDescontoLoteItemSchema
>;
export const integracaoRegraDescontoLoteSchema = integracaoLoteSchema(
  integracaoRegraDescontoLoteItemSchema,
);

// ------------------------------------------------------------------
// Cadastros fiscais da Central de Notas — TES (SF4), natureza (SED) e centro
// de custo (CTT). Espelhos do ERP, identificados pela chave (X2_UNICO).
// Ver docs/planos/2026-12-10-central-de-notas.md.
// ------------------------------------------------------------------

export const integracaoTesCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro (F4_FILIAL-F4_CODIGO)"),
  codigoErp: codigoErpSchema,
  tipo: z.enum(["E", "S"]).describe("F4_TIPO: E entrada, S saída"),
  descricao: z.string().trim().min(1).max(120).describe("F4_TEXTO"),
  cfop: z.string().trim().max(10).nullable().optional().describe("F4_CF"),
  finalidade: z.string().trim().max(250).nullable().optional().describe("F4_FINALID"),
  calculaIcms: z.boolean().nullable().optional().describe("F4_ICM = S"),
  calculaIpi: z.boolean().nullable().optional().describe("F4_IPI = S"),
  creditaIcms: z.boolean().nullable().optional().describe("F4_CREDICM = S"),
  creditaIpi: z.boolean().nullable().optional().describe("F4_CREDIPI = S"),
  geraDuplicata: z.boolean().nullable().optional().describe("F4_DUPLIC = S"),
  atualizaEstoque: z.boolean().nullable().optional().describe("F4_ESTOQUE = S"),
  poderTerceiros: z
    .enum(["R", "D", "N"])
    .nullable()
    .optional()
    .describe("F4_PODER3: R remessa, D devolução, N não controla"),
  ativo: z.boolean().default(true).describe("F4_MSBLQL <> 1"),
});
export type IntegracaoTesCreate = z.infer<typeof integracaoTesCreateSchema>;
export const integracaoTesSchema = integracaoTesCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoTes = z.infer<typeof integracaoTesSchema>;

export const integracaoNaturezaCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro (ED_FILIAL-ED_CODIGO)"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(120).describe("ED_DESCRIC"),
  tipo: z.enum(["R", "D"]).nullable().optional().describe("ED_COND: R receita, D despesa"),
  ativo: z.boolean().default(true).describe("ED_MSBLQL <> 1"),
});
export type IntegracaoNaturezaCreate = z.infer<typeof integracaoNaturezaCreateSchema>;
export const integracaoNaturezaSchema = integracaoNaturezaCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoNatureza = z.infer<typeof integracaoNaturezaSchema>;

export const integracaoCentroCustoCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro (CTT_FILIAL-CTT_CUSTO)"),
  codigoErp: codigoErpSchema,
  descricao: z.string().trim().min(1).max(120).describe("CTT_DESC01"),
  classe: z.enum(["1", "2"]).nullable().optional().describe("CTT_CLASSE: 1 sintético, 2 analítico"),
  ativo: z.boolean().default(true).describe("CTT_BLOQ <> 1"),
});
export type IntegracaoCentroCustoCreate = z.infer<typeof integracaoCentroCustoCreateSchema>;
export const integracaoCentroCustoSchema = integracaoCentroCustoCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoCentroCusto = z.infer<typeof integracaoCentroCustoSchema>;

/**
 * Transportadora (SA4) — docs/planos/2026-12-15-transportadoras-e-entregas.md.
 * O prazo de entrega não faz parte: é mantido só na plataforma.
 */
export const integracaoTransportadoraCreateSchema = z.object({
  chave: z.string().trim().min(1).max(30).describe("Chave natural do registro (A4_FILIAL-A4_COD)"),
  codigoErp: codigoErpSchema,
  nome: z.string().trim().min(1).max(150).describe("A4_NOME"),
  nomeFantasia: z.string().trim().max(150).nullable().optional().describe("A4_NREDUZ"),
  cnpjCpf: z.string().trim().max(20).nullable().optional().describe("A4_CGC"),
  inscricaoEstadual: z.string().trim().max(20).nullable().optional().describe("A4_INSEST"),
  contato: z.string().trim().max(100).nullable().optional().describe("A4_CONTATO"),
  email: z.string().trim().max(120).nullable().optional().describe("A4_EMAIL"),
  telefone: z.string().trim().max(20).nullable().optional().describe("A4_DDD + A4_TEL"),
  endereco: z.string().trim().max(150).nullable().optional().describe("A4_END"),
  bairro: z.string().trim().max(100).nullable().optional().describe("A4_BAIRRO"),
  municipio: z.string().trim().max(100).nullable().optional().describe("A4_MUN"),
  uf: z.string().trim().max(2).nullable().optional().describe("A4_EST"),
  cep: z.string().trim().max(10).nullable().optional().describe("A4_CEP"),
  ativo: z.boolean().default(true).describe("A4_MSBLQL <> 1"),
});
export type IntegracaoTransportadoraCreate = z.infer<typeof integracaoTransportadoraCreateSchema>;
export const integracaoTransportadoraSchema = integracaoTransportadoraCreateSchema.extend({
  id: z.string().uuid(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoTransportadora = z.infer<typeof integracaoTransportadoraSchema>;

/** Consulta destas rotas: paginada, com filtro de ativo. */
export const integracaoCadastroFiscalQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type IntegracaoCadastroFiscalQuery = z.infer<
  typeof integracaoCadastroFiscalQuerySchema
>;

export const integracaoTesLoteItemSchema = integracaoLoteItemSchema(integracaoTesCreateSchema);
export type IntegracaoTesLoteItem = z.infer<typeof integracaoTesLoteItemSchema>;
export const integracaoTesLoteSchema = integracaoLoteSchema(integracaoTesLoteItemSchema);

export const integracaoNaturezaLoteItemSchema = integracaoLoteItemSchema(integracaoNaturezaCreateSchema);
export type IntegracaoNaturezaLoteItem = z.infer<typeof integracaoNaturezaLoteItemSchema>;
export const integracaoNaturezaLoteSchema = integracaoLoteSchema(integracaoNaturezaLoteItemSchema);

export const integracaoCentroCustoLoteItemSchema = integracaoLoteItemSchema(integracaoCentroCustoCreateSchema);
export type IntegracaoCentroCustoLoteItem = z.infer<typeof integracaoCentroCustoLoteItemSchema>;
export const integracaoCentroCustoLoteSchema = integracaoLoteSchema(integracaoCentroCustoLoteItemSchema);

export const integracaoTransportadoraLoteItemSchema = integracaoLoteItemSchema(integracaoTransportadoraCreateSchema);
export type IntegracaoTransportadoraLoteItem = z.infer<typeof integracaoTransportadoraLoteItemSchema>;
export const integracaoTransportadoraLoteSchema = integracaoLoteSchema(integracaoTransportadoraLoteItemSchema);

export const INTEGRACAO_TRANSPORTADORA_CREATE_EXAMPLE: IntegracaoTransportadoraCreate = {
  chave: "01-000007",
  codigoErp: "000007",
  nome: "Expresso Serra Azul Transportes Ltda",
  nomeFantasia: "Expresso Serra Azul",
  cnpjCpf: "04252011000110",
  inscricaoEstadual: "283910457",
  contato: "Marina Prado",
  email: "coleta@serraazul.com.br",
  telefone: "6733214455",
  endereco: "Rodovia BR-163, km 480",
  bairro: "Distrito Industrial",
  municipio: "Campo Grande",
  uf: "MS",
  cep: "79108250",
  ativo: true,
};

export const INTEGRACAO_TES_CREATE_EXAMPLE: IntegracaoTesCreate = {
  chave: "01-101",
  codigoErp: "101",
  tipo: "E",
  descricao: "COMPRA PARA REVENDA",
  cfop: "1102",
  finalidade: "Compra de mercadoria para revenda com crédito de ICMS",
  calculaIcms: true,
  calculaIpi: false,
  creditaIcms: true,
  creditaIpi: false,
  geraDuplicata: true,
  atualizaEstoque: true,
  poderTerceiros: "N",
  ativo: true,
};
export const INTEGRACAO_NATUREZA_CREATE_EXAMPLE: IntegracaoNaturezaCreate = {
  chave: "-2010001",
  codigoErp: "2010001",
  descricao: "COMPRA DE MERCADORIAS",
  tipo: "D",
  ativo: true,
};
export const INTEGRACAO_CENTRO_CUSTO_CREATE_EXAMPLE: IntegracaoCentroCustoCreate = {
  chave: "-110",
  codigoErp: "110",
  descricao: "ADMINISTRATIVO",
  classe: "2",
  ativo: true,
};

// ------------------------------------------------------------------
// Amarração de produtos da Central de Notas — SA5 (produto × fornecedor) e
// SA7 (produto × cliente). O ERP manda pela varredura; a tela edita, e o que
// ela muda volta ao ERP pela fila `.../pendentes`.
// Ver docs/planos/2026-12-10-central-de-notas.md.
// ------------------------------------------------------------------

export const integracaoProdutoFornecedorCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe(
      "Chave natural (X2_UNICO): A5_FILIAL-A5_FORNECE-A5_LOJA-A5_PRODUTO-A5_FABR-A5_FALOJA-A5_REFGRD-A5_CODPRF, cada parte sem espaços",
    ),
  fornecedorChave: z.string().trim().min(1).max(30).describe("Chave do fornecedor (SA2)"),
  produtoChave: z.string().trim().min(1).max(30).describe("Chave do produto (SB1)"),
  codigoFornecedor: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("A5_CODPRF — o código do produto no fornecedor (cProd do XML)"),
  descricao: z.string().trim().max(250).nullable().optional().describe("A5_NOMPROD"),
  unidadeNfe: z
    .enum(["1", "2"])
    .nullable()
    .optional()
    .describe("A5_UMNFE: em qual unidade do produto o fornecedor fatura (1 = 1ª, 2 = 2ª)"),
  ativo: z.boolean().default(true),
});
export type IntegracaoProdutoFornecedorCreate = z.infer<
  typeof integracaoProdutoFornecedorCreateSchema
>;

export const integracaoProdutoClienteCreateSchema = z.object({
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave natural do registro (A7_FILIAL-A7_CLIENTE-A7_LOJA-A7_PRODUTO)"),
  clienteChave: z.string().trim().min(1).max(30).describe("Chave do cliente (SA1)"),
  produtoChave: z.string().trim().min(1).max(30).describe("Chave do produto (SB1)"),
  codigoCliente: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("A7_CODCLI — o código do produto no cliente (cProd do XML de devolução)"),
  descricao: z.string().trim().max(250).nullable().optional().describe("A7_DESCCLI"),
  ativo: z.boolean().default(true),
});
export type IntegracaoProdutoClienteCreate = z.infer<
  typeof integracaoProdutoClienteCreateSchema
>;

/** Consulta das duas rotas: paginada, com filtro de ativo e de parceiro. */
export const integracaoAmarracaoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  parceiroChave: z
    .string()
    .trim()
    .optional()
    .describe("Chave do fornecedor (produtos-fornecedor) ou do cliente (produtos-cliente)"),
});
export type IntegracaoAmarracaoQuery = z.infer<typeof integracaoAmarracaoQuerySchema>;

export const integracaoProdutoFornecedorLoteItemSchema = integracaoLoteItemSchema(
  integracaoProdutoFornecedorCreateSchema,
);
export type IntegracaoProdutoFornecedorLoteItem = z.infer<
  typeof integracaoProdutoFornecedorLoteItemSchema
>;
export const integracaoProdutoFornecedorLoteSchema = integracaoLoteSchema(
  integracaoProdutoFornecedorLoteItemSchema,
);

export const integracaoProdutoClienteLoteItemSchema = integracaoLoteItemSchema(
  integracaoProdutoClienteCreateSchema,
);
export type IntegracaoProdutoClienteLoteItem = z.infer<
  typeof integracaoProdutoClienteLoteItemSchema
>;
export const integracaoProdutoClienteLoteSchema = integracaoLoteSchema(
  integracaoProdutoClienteLoteItemSchema,
);

/**
 * Corpo de `PATCH .../pendentes/{id}`: o ERP gravou a amarração na SA5/SA7.
 * `alteradoEm` é a versão lida no GET (mudou depois, 409); `chave` é a chave
 * do registro no ERP, que a plataforma passa a usar.
 */
export const integracaoAmarracaoConfirmadaSchema = z.object({
  alteradoEm: z.string().datetime(),
  chave: z.string().trim().min(1).max(120),
});
export type IntegracaoAmarracaoConfirmada = z.infer<
  typeof integracaoAmarracaoConfirmadaSchema
>;

/**
 * Corpo de `PATCH /integracao/fornecedores/pendentes/{id}`: o ERP incluiu na
 * SA2 o fornecedor cadastrado pela Central de Notas. `chave` =
 * A2_FILIAL-A2_COD-A2_LOJA (a mesma da varredura); `codigoErp` = código +
 * loja, como o mapeador da SA2 manda.
 */
export const integracaoFornecedorConfirmadoSchema = integracaoAmarracaoConfirmadaSchema.extend({
  codigoErp: z.string().trim().min(1).max(40),
});
export type IntegracaoFornecedorConfirmado = z.infer<typeof integracaoFornecedorConfirmadoSchema>;

/**
 * Corpo de `PATCH /integracao/produtos/pesos/pendentes/{id}`: `pesoBruto` é o
 * que ficou no ERP, que pode ser o que já estava lá.
 */
export const integracaoPesoConfirmadoSchema = z.object({
  alteradoEm: z.string().datetime(),
  pesoBruto: z.coerce.number().positive(),
});
export type IntegracaoPesoConfirmado = z.infer<typeof integracaoPesoConfirmadoSchema>;

/** Corpo de `PATCH .../pendentes/{id}/erro`: o ERP recusou a gravação. */
export const integracaoAmarracaoErroSchema = z.object({
  alteradoEm: z.string().datetime(),
  mensagem: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .describe("Motivo da recusa no ERP (log do ExecAuto)"),
});
export type IntegracaoAmarracaoErro = z.infer<typeof integracaoAmarracaoErroSchema>;

export const INTEGRACAO_PRODUTO_FORNECEDOR_CREATE_EXAMPLE: IntegracaoProdutoFornecedorCreate = {
  chave: "-000123-01-000000000000456----ABC-1020",
  fornecedorChave: "-000123-01",
  produtoChave: "-000000000000456",
  codigoFornecedor: "ABC-1020",
  descricao: "DETERGENTE NEUTRO 5L CX 4",
  unidadeNfe: "2",
  ativo: true,
};
export const INTEGRACAO_PRODUTO_CLIENTE_CREATE_EXAMPLE: IntegracaoProdutoClienteCreate = {
  chave: "-001953-01-000000000000456",
  clienteChave: "-001953-01",
  produtoChave: "-000000000000456",
  codigoCliente: "7788",
  descricao: "DETERGENTE NEUTRO 5L",
  ativo: true,
};

// ------------------------------------------------------------------
// Pedido de compra (SC7) — Central de Notas, fase 1c. Espelho do ERP,
// mestre-detalhe: a SC7 tem cabeçalho e item na mesma linha, e o mapeador
// agrupa por C7_NUM. Ver docs/planos/2026-12-10-central-de-notas.md.
// ------------------------------------------------------------------

export const integracaoPedidoCompraItemSchema = z.object({
  delete: z.boolean().default(false).describe("true exclui só este item"),
  chave: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe("Chave do item (C7_FILIAL-C7_NUM-C7_ITEM-C7_SEQUEN-C7_ITEMGRD)"),
  item: z.string().trim().max(10).nullable().optional().describe("C7_ITEM"),
  produtoChave: chaveOpcionalSchema().describe("Chave do produto (SB1)"),
  armazemChave: chaveOpcionalSchema().describe("Chave do armazém (C7_LOCAL)"),
  centroCustoChave: chaveOpcionalSchema().describe("Chave do centro de custo (C7_CC)"),
  quantidade: z.coerce.number().default(0).describe("C7_QUANT"),
  quantidadeEntregue: z.coerce.number().default(0).describe("C7_QUJE — já entregue por nota"),
  precoUnitario: z.coerce.number().default(0).describe("C7_PRECO"),
  vlrTotal: z.coerce.number().default(0).describe("C7_TOTAL"),
  dtEntrega: dataCivilSchema.nullable().optional().describe("C7_DATPRF"),
  residuo: z.boolean().default(false).describe("C7_RESIDUO = 'S'"),
  encerrado: z.boolean().default(false).describe("C7_ENCER = 'E'"),
  ativo: z.boolean().default(true),
});
export type IntegracaoPedidoCompraItem = z.infer<typeof integracaoPedidoCompraItemSchema>;

export const integracaoPedidoCompraCreateSchema = z.object({
  chave: z.string().trim().min(1).max(60).describe("Chave do pedido (C7_FILIAL-C7_NUM)"),
  codigoErp: codigoErpSchema,
  numero: z.string().trim().min(1).max(20).describe("C7_NUM"),
  fornecedorChave: chaveOpcionalSchema().describe("Chave do fornecedor (SA2)"),
  condicaoChave: chaveOpcionalSchema().describe("Chave da condição de pagamento (C7_COND)"),
  dtEmissao: dataCivilSchema.nullable().optional().describe("C7_EMISSAO"),
  liberado: z
    .boolean()
    .nullable()
    .optional()
    .describe("C7_CONAPRO: true liberado, false bloqueado; null sem controle de alçada"),
  observacao: z.string().trim().max(2000).nullable().optional().describe("C7_OBS do primeiro item"),
  ativo: z.boolean().default(true),
  itens: z
    .array(integracaoPedidoCompraItemSchema)
    .default([])
    .describe("Sincroniza itens; delete=true exclui somente a linha informada"),
});
export type IntegracaoPedidoCompraCreate = z.infer<typeof integracaoPedidoCompraCreateSchema>;

export const integracaoPedidoCompraSchema = integracaoPedidoCompraCreateSchema.extend({
  id: z.string().uuid(),
  situacao: z.enum(["aberto", "parcial", "atendido"]),
  vlrTotal: z.number(),
  ...auditFieldsSchema.shape,
});
export type IntegracaoPedidoCompra = z.infer<typeof integracaoPedidoCompraSchema>;

export const integracaoPedidoCompraQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  fornecedorChave: chaveOpcionalSchema().describe("Filtra pela chave do fornecedor"),
});
export type IntegracaoPedidoCompraQuery = z.infer<typeof integracaoPedidoCompraQuerySchema>;

export const integracaoPedidoCompraLoteItemSchema = integracaoLoteItemSchema(
  integracaoPedidoCompraCreateSchema,
);
export type IntegracaoPedidoCompraLoteItem = z.infer<typeof integracaoPedidoCompraLoteItemSchema>;
export const integracaoPedidoCompraLoteSchema = integracaoLoteSchema(
  integracaoPedidoCompraLoteItemSchema,
);

export const INTEGRACAO_PEDIDO_COMPRA_CREATE_EXAMPLE: IntegracaoPedidoCompraCreate = {
  chave: "01-000815",
  codigoErp: "000815",
  numero: "000815",
  fornecedorChave: "-000123-01",
  condicaoChave: "-001",
  dtEmissao: new Date("2026-12-02T00:00:00.000Z"),
  liberado: true,
  observacao: null,
  ativo: true,
  itens: [
    {
      delete: false,
      chave: "01-000815-0001-0001-",
      item: "0001",
      produtoChave: "-000000000000456",
      armazemChave: "01-01",
      centroCustoChave: null,
      quantidade: 40,
      quantidadeEntregue: 16,
      precoUnitario: 52.3,
      vlrTotal: 2092,
      dtEntrega: new Date("2026-12-15T00:00:00.000Z"),
      residuo: false,
      encerrado: false,
      ativo: true,
    },
  ],
};

// ---------------------------------------------------------------------------
// Documentos recebidos (Central de Notas, fase 2b): o XML de NF-e/CT-e que a
// rotina de importação do ERP guardou (SDS + arquivo em disco). A chave da
// rota é a chave de acesso (44 dígitos).
// ---------------------------------------------------------------------------

/** Quando o ERP não acha o arquivo: o que a SDS sabe do documento. */
export const integracaoDocumentoRecebidoResumoSchema = z.object({
  modelo: z.enum(["55", "57", "67"]).describe("DS_XMOD: 1 = NF-e (55), 2 = CT-e (57)"),
  numero: z.string().trim().max(20).optional().describe("DS_DOC"),
  serie: z.string().trim().max(5).optional().describe("DS_SERIE"),
  dtEmissao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("DS_EMISSA (AAAA-MM-DD)"),
  emitenteDocumento: z.string().regex(/^\d{11,14}$/).optional().describe("DS_CNPJ do emitente"),
  emitenteNome: z.string().trim().max(200).optional().describe("DS_XNOME"),
  motivo: z.string().trim().max(500).describe("Por que o XML não foi enviado (ex.: arquivo não encontrado)"),
});
export type IntegracaoDocumentoRecebidoResumo = z.infer<typeof integracaoDocumentoRecebidoResumoSchema>;

export const integracaoDocumentoRecebidoXmlSchema = z
  .object({
    xml: z.string().min(1).optional().describe("Conteúdo do XML (nfeProc/cteProc), em texto"),
    xmlBase64: z.string().min(1).optional().describe("O mesmo XML em base64"),
    resumo: integracaoDocumentoRecebidoResumoSchema
      .optional()
      .describe("Sem o arquivo: o documento entra só com a chave e o que a SDS sabe"),
  })
  .refine((v) => [v.xml, v.xmlBase64, v.resumo].filter(Boolean).length === 1, {
    message: "Envie xml, xmlBase64 ou resumo (exatamente um dos três)",
  });
export type IntegracaoDocumentoRecebidoXml = z.infer<typeof integracaoDocumentoRecebidoXmlSchema>;

export const INTEGRACAO_DOCUMENTO_RECEBIDO_XML_EXAMPLE: IntegracaoDocumentoRecebidoXml = {
  xmlBase64: "PD94bWwgdmVyc2lvbj0iMS4wIj8+PG5mZVByb2M+Li4uPC9uZmVQcm9jPg==",
};

/** Corpo de `PATCH .../documentos-recebidos/pendentes/{id}`: o ERP gravou o documento. */
export const integracaoDocumentoRecebidoGravadoSchema = z.object({
  alteradoEm: z.string().datetime(),
  mensagem: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .describe("Como ficou no ERP (ex.: gravado com item sem amarração); aparece na Central"),
});
export type IntegracaoDocumentoRecebidoGravado = z.infer<typeof integracaoDocumentoRecebidoGravadoSchema>;

export const integracaoDocumentoRecebidoResultadoSchema = z.object({
  chave: z.string(),
  situacao: z.enum(["incluido", "completado", "ja_existia", "sem_xml"]),
  mensagem: z.string(),
});
export type IntegracaoDocumentoRecebidoResultado = z.infer<typeof integracaoDocumentoRecebidoResultadoSchema>;
