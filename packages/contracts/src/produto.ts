import { z } from "zod";
import {
  auditFieldsSchema,
  booleanQueryParam,
  paginationQuerySchema,
  parcial,
} from "./common";
import { regraDescontoVinculoSchema } from "./regra-desconto";

const opt = (max: number) =>
  z.string().trim().max(max).optional().or(z.literal(""));

export const produtoCreateSchema = z.object({
  codigoErp: z.string().trim().min(1, "Informe o código ERP").max(30),
  descricao: z.string().trim().min(1, "Informe a descrição").max(120),
  unidade: opt(4),
  categoriaId: z.string().uuid().nullable().optional(),
  subCategoriaId: z.string().uuid().nullable().optional(),
  armazemId: z.string().uuid().nullable().optional(),
  marca: opt(40),
  codigoBarras: opt(30),
  codigoFornecedor: opt(60),
  ncm: opt(20),
  qtdEmbalagem: z.coerce.number().min(0).nullable().optional(),
  /** Peso líquido de uma unidade, em kg. */
  peso: z.coerce.number().min(0).nullable().optional(),
  /** Peso bruto de uma unidade, em kg: digitado ou calculado do CT-e. */
  pesoBruto: z.coerce.number().min(0).nullable().optional(),
  ultimoPreco: z.coerce.number().min(0).nullable().optional(),
  observacao: opt(500),
  ativo: z.boolean().default(true),
});
export type ProdutoCreate = z.infer<typeof produtoCreateSchema>;

export const produtoUpdateSchema = parcial(produtoCreateSchema);
export type ProdutoUpdate = z.infer<typeof produtoUpdateSchema>;

export const produtoFotoSchema = z.object({
  id: z.string().uuid(),
  url: z.string(),
  /** Cópia pequena (160 px) para listagens e PDF; nula até ser gerada — use `url`. */
  miniaturaUrl: z.string().nullable().optional(),
  nomeArquivo: z.string(),
  principal: z.boolean(),
  ordem: z.number().int(),
});
export type ProdutoFoto = z.infer<typeof produtoFotoSchema>;

export const produtoFotoCriterioSchema = z.enum([
  "codigo_erp",
  "codigo_fornecedor",
  "manual",
]);
export type ProdutoFotoCriterio = z.infer<typeof produtoFotoCriterioSchema>;

export const produtoFotoVincularSchema = z.object({
  produtoId: z.string().uuid(),
});
export type ProdutoFotoVincular = z.infer<typeof produtoFotoVincularSchema>;

export const produtoFotoImportacaoItemSchema = produtoFotoSchema.extend({
  produtoId: z.string().uuid().nullable(),
  codigoExtraido: z.string().nullable(),
  situacao: z.enum(["vinculada", "sem_correspondencia", "ambiguo", "manual"]),
  produto: z
    .object({
      id: z.string().uuid(),
      codigoErp: z.string(),
      descricao: z.string(),
    })
    .nullable(),
});
export type ProdutoFotoImportacaoItem = z.infer<
  typeof produtoFotoImportacaoItemSchema
>;

export const produtoSchema = produtoCreateSchema.extend({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  // Chave de integração (X2_UNICO). Só leitura: quem a define é o ERP, e é ela
  // que diz de onde o produto veio — com chave, o cadastro é espelho do
  // ERP e a tela não edita os campos que o import sobrescreve; sem chave,
  // o produto nasceu aqui e é editável por inteiro.
  chave: z.string().nullable().optional(),
  /** De qual CT-e o peso bruto foi calculado; nulo = digitado. Só leitura. */
  pesoBrutoOrigem: z.string().nullable().optional(),
  /** Envio do peso bruto ao ERP; nulo = nada a enviar. Só leitura. */
  pesoBrutoErp: z.enum(["pendente", "gravado", "erro"]).nullable().optional(),
  pesoBrutoErro: z.string().nullable().optional(),
  fabricanteId: z.string().uuid().nullable().optional(),
  fabricanteChave: z.string().nullable().optional(),
  codigoFabricante: z.string().nullable().optional(),
  descricaoFabricante: z.string().nullable().optional(),
  codigoNoFabricante: z.string().nullable().optional(),
  descricaoNoFabricante: z.string().nullable().optional(),
  produtoAllia: z.boolean().nullable().optional(),
  // 2ª unidade e conversão (B1_SEGUM, B1_CONV, B1_TIPCONV) — só leitura, do ERP.
  segundaUnidade: z.string().nullable().optional(),
  fatorConversao: z.number().nullable().optional(),
  tipoConversao: z.string().nullable().optional(),
  dadosTecnicos: z.string().nullable().optional(),
  fabricante: z
    .object({
      id: z.string().uuid(),
      razaoSocial: z.string(),
      nomeFantasia: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  fotos: z.array(produtoFotoSchema),
  // Regra de desconto (SZ0): leitura apenas — quem mantém é o ERP, pela API
  // de integração; nem a tela nem o CRUD interno gravam este vínculo.
  regraDescontoId: z.string().uuid().nullable().optional(),
  regraDesconto: regraDescontoVinculoSchema.nullable().optional(),
  ...auditFieldsSchema.shape,
});
export type Produto = z.infer<typeof produtoSchema>;

/**
 * Filtros múltiplos chegam pelo query string como ids separados por vírgula.
 * Também aceitamos parâmetros repetidos para clientes HTTP que usam esse
 * formato. O limite evita montar um `IN` sem tamanho previsível no banco.
 */
const produtoFiltroIdsSchema = z.preprocess(
  (valor) => {
    if (valor === undefined || valor === null || valor === "") return undefined;
    const lista = (Array.isArray(valor) ? valor : [valor])
      .flatMap((v) => String(v).split(","))
      .map((v) => v.trim())
      .filter(Boolean);
    return lista.length > 0 ? lista : undefined;
  },
  z.array(z.string().uuid()).max(100).optional(),
);

export const produtoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  regraDescontoId: z.string().uuid().optional(),
  categoriaIds: produtoFiltroIdsSchema,
  categoriaId: z.string().uuid().optional(),
  fabricanteIds: produtoFiltroIdsSchema,
  subCategoriaId: z.string().uuid().optional(),
  armazemId: z.string().uuid().optional(),
  /**
   * Só produtos de categoria ativa e marcada como usada — o catálogo que se
   * vende (tela Comercial › Produtos, mesmo critério da Consulta de Estoque).
   * O cadastro não liga: mostra tudo. O seletor de produto do orçamento liga
   * desde 2026-11-17.
   */
  categoriaAtiva: booleanQueryParam,
  /**
   * Devolve `saldoEstoque` em cada produto: soma dos armazéns de revenda
   * (disponível, ou saldo quando não há disponível) — o mesmo número da coluna
   * Estoque do orçamento. Usado pelo seletor de produto do orçamento.
   */
  comSaldo: booleanQueryParam,
  /**
   * Só produtos com preço maior que zero nesta tabela de preço. O seletor de
   * produto do orçamento manda a tabela do orçamento: produto sem preço não
   * entra em orçamento (decisão do usuário, 01/12/2026).
   */
  comPrecoNaTabela: z.string().uuid().optional(),
  /**
   * A busca (`search`) olha só código e descrição — sem marca, categoria,
   * código de barras e códigos do fornecedor/fabricante. É a do seletor de
   * produto: achar "366" no código do fabricante parecia resultado errado
   * (decisão do usuário, 04/12/2026). As listagens seguem com a busca larga.
   */
  buscaCodigoDescricao: booleanQueryParam,
});
export type ProdutoQuery = z.infer<typeof produtoQuerySchema>;

export const PRODUTO_EXAMPLE: Produto = {
  id: "c1d2e3f4-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  codigoErp: "11400443",
  descricao: "DETERGENTE NEUTRO 5L",
  unidade: "GL",
  categoriaId: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4",
  subCategoriaId: null,
  armazemId: null,
  marca: "AUDAX",
  codigoBarras: "7898920071234",
  codigoFornecedor: "AUD-5000-N",
  ncm: "34022000",
  qtdEmbalagem: 4,
  peso: 5.2,
  ultimoPreco: 28.9,
  observacao: "",
  fotos: [],
  ativo: true,
  regraDescontoId: null,
  regraDesconto: null,
  createdAt: "2026-07-24T12:00:00.000Z",
  updatedAt: "2026-07-24T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const PRODUTO_CREATE_EXAMPLE: ProdutoCreate = {
  codigoErp: "11400443",
  descricao: "DETERGENTE NEUTRO 5L",
  unidade: "GL",
  categoriaId: null,
  subCategoriaId: null,
  armazemId: null,
  marca: "AUDAX",
  codigoBarras: "7898920071234",
  codigoFornecedor: "AUD-5000-N",
  ncm: "34022000",
  qtdEmbalagem: 4,
  peso: 5.2,
  ultimoPreco: 28.9,
  observacao: "",
  ativo: true,
};
