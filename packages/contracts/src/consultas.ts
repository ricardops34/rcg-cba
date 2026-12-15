import { z } from "zod";
import { booleanQueryParam } from "./common";

/**
 * Consultas gerenciais de venda (módulo Consultas). Todas têm o mesmo formato
 * de saída — uma linha por entidade (cliente, produto ou vendedor), uma
 * coluna por mês do período e o total — para que tela, PDF e Excel sejam os
 * mesmos em todas.
 *
 * Base de apuração: nota de saída ATIVA e não-comodato (comodato é remessa,
 * não venda), igual à Posição de Cliente.
 */

export const MESES_LABEL = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

/** Teto do período. Acima disso a tabela não cabe na tela sem rolar. */
export const MAX_MESES_CONSULTA = 12;

/**
 * Qual vendedor a consulta credita. O padrão vem do parâmetro de empresa
 * `CONSULTA_VENDAS_BASE_VENDEDOR` (Administração > Parâmetros) e pode ser
 * trocado pontualmente na cortina de parâmetros da consulta:
 *
 * - `nota`   — quem fez a venda (notas_saida.vendedorId): venda de cobertura
 *              conta para quem vendeu;
 * - `cliente` — o titular do cadastro do cliente (clientes.vendedorId): toda
 *              venda do cliente conta para o dono da carteira.
 *
 * Isso é critério de APURAÇÃO. Quem o usuário pode ver é outra coisa, e não
 * muda com esta escolha: a visibilidade é sempre a carteira de clientes que
 * ele alcança (ver escopo hierárquico).
 */
export const baseVendedorSchema = z.enum(["nota", "cliente"]);
export type BaseVendedor = z.infer<typeof baseVendedorSchema>;

export const PARAMETRO_BASE_VENDEDOR = "CONSULTA_VENDAS_BASE_VENDEDOR";

const anoSchema = z.coerce.number().int().min(2000).max(2100);
const mesSchema = z.coerce.number().int().min(1).max(12);

/** Teto de vendedores por consulta — segura o tamanho do IN no SQL. */
export const MAX_VENDEDORES_FILTRO = 50;

/**
 * Filtro de vendedor com seleção múltipla. Chega pela querystring, então
 * aceita as duas formas que um cliente HTTP produz: repetida
 * (`?vendedorIds=a&vendedorIds=b`) e separada por vírgula (`?vendedorIds=a,b`)
 * — esta última é a que o `apiFetch` do web monta.
 *
 * Ausente ou vazio = todos os vendedores do escopo do usuário, que é o padrão
 * da tela ("Todos"). O escopo hierárquico continua valendo por cima disto:
 * pedir um id de fora do time zera o resultado, não o libera.
 */
export const vendedorIdsSchema = z.preprocess(
  (valor) => {
    if (valor === undefined || valor === null || valor === "") return undefined;
    const lista = (Array.isArray(valor) ? valor : [valor])
      .flatMap((v) => String(v).split(","))
      .map((v) => v.trim())
      .filter(Boolean);
    return lista.length > 0 ? lista : undefined;
  },
  z.array(z.string().uuid()).max(MAX_VENDEDORES_FILTRO).optional(),
);

/**
 * `?porVendedor=true` separa cada linha por vendedor (2026-12-15): o mesmo
 * cliente, produto, categoria ou CNAE aparece uma vez por vendedor que o
 * vendeu, com `vendedor` preenchido. As telas pedem sempre; o assistente não,
 * porque quer o total de cada produto ou cliente. A soma geral não muda.
 */
const porVendedorFields = { porVendedor: booleanQueryParam };

export const SEM_VENDEDOR_LABEL = "(Sem vendedor)";

const periodoFields = {
  anoInicial: anoSchema,
  mesInicial: mesSchema,
  anoFinal: anoSchema,
  mesFinal: mesSchema,
};

/** Meses corridos desde o ano 0 — facilita comparar e contar o período. */
export const emMeses = (ano: number, mes: number) => ano * 12 + mes;

/** Quantidade de meses do intervalo, contando as duas pontas. */
export const totalDeMeses = (p: {
  anoInicial: number;
  mesInicial: number;
  anoFinal: number;
  mesFinal: number;
}) =>
  emMeses(p.anoFinal, p.mesFinal) - emMeses(p.anoInicial, p.mesInicial) + 1;

/**
 * Período válido: fim não anterior ao início e no máximo 12 meses. Vale para
 * a API e para a tela — as duas importam esta mesma regra.
 */
export function validarPeriodo(
  p: {
    anoInicial: number;
    mesInicial: number;
    anoFinal: number;
    mesFinal: number;
  },
  ctx: z.RefinementCtx,
) {
  const meses = totalDeMeses(p);
  if (meses < 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["mesFinal"],
      message: "O fim do período não pode ser anterior ao início",
    });
    return;
  }
  if (meses > MAX_MESES_CONSULTA) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["mesFinal"],
      message: `O período não pode passar de ${MAX_MESES_CONSULTA} meses`,
    });
  }
}

export const consultaVendasClienteQuerySchema = z
  .object({
    ...periodoFields,
    ...porVendedorFields,
    vendedorIds: vendedorIdsSchema,
    // Omitido = usa o parâmetro da empresa.
    baseVendedor: baseVendedorSchema.optional(),
  })
  .superRefine(validarPeriodo);
export type ConsultaVendasClienteQuery = z.infer<
  typeof consultaVendasClienteQuerySchema
>;

/** Mesmos filtros da consulta por cliente — muda só o que vai nas linhas. */
export const consultaVendasVendedorQuerySchema =
  consultaVendasClienteQuerySchema;
export type ConsultaVendasVendedorQuery = z.infer<
  typeof consultaVendasVendedorQuerySchema
>;

export const consultaVendasProdutoQuerySchema = z
  .object({
    ...periodoFields,
    ...porVendedorFields,
    vendedorIds: vendedorIdsSchema,
    baseVendedor: baseVendedorSchema.optional(),
    categoriaId: z.string().uuid().optional(),
  })
  .superRefine(validarPeriodo);
export type ConsultaVendasProdutoQuery = z.infer<
  typeof consultaVendasProdutoQuerySchema
>;

/** Uma coluna do relatório: o mês, com o rótulo já pronto ("Jan/26"). */
export const consultaVendasColunaSchema = z.object({
  ano: z.number().int(),
  mes: z.number().int(),
  label: z.string(),
});
export type ConsultaVendasColuna = z.infer<typeof consultaVendasColunaSchema>;

/** Uma linha: `valores` tem o mesmo tamanho e a mesma ordem de `colunas`. */
export const consultaVendasLinhaSchema = z.object({
  id: z.string().uuid(),
  codigo: z.string().nullable().describe("Código ERP do cliente/produto/vendedor"),
  descricao: z.string(),
  vendedor: z
    .object({ id: z.string().uuid().nullable(), nome: z.string() })
    .optional()
    .describe(
      "Vendedor da linha, só com porVendedor=true (nas árvores, só no nível raiz). " +
        "id nulo = venda sem vendedor",
    ),
  valores: z.array(z.number()),
  total: z.number(),
  media: z
    .number()
    .describe(
      "total ÷ meses COM movimento (valor ≠ 0). Mês zerado não entra no divisor: " +
        "quem comprou 2 vezes em 12 meses tem média do que compra quando compra, " +
        "não do período todo. Sem nenhum mês com movimento, 0.",
    ),
  // Detalhe (2026-11-20): só onde a consulta tem item de produto por trás.
  quantidade: z
    .number()
    .optional()
    .describe("Soma da quantidade dos itens (faz sentido no produto; acima dele mistura unidades)"),
  descontoMedio: z
    .number()
    .nullable()
    .optional()
    .describe("Desconto médio (%) sobre a tabela, ponderado pelo valor: desconto ÷ (vendido + desconto)"),
});
export type ConsultaVendasLinha = z.infer<typeof consultaVendasLinhaSchema>;

/** Desconto médio ponderado pelo valor, com uma casa; nulo sem base. */
export function descontoMedioPonderado(desconto: number, vendido: number): number | null {
  return vendido + desconto > 0 ? Math.round((desconto / (vendido + desconto)) * 1000) / 10 : null;
}

export const consultaVendasResultadoSchema = z.object({
  periodo: z.object({
    anoInicial: z.number().int(),
    mesInicial: z.number().int(),
    anoFinal: z.number().int(),
    mesFinal: z.number().int(),
    label: z.string().describe('Ex.: "Jan/26 a Jul/26"'),
  }),
  colunas: z.array(consultaVendasColunaSchema),
  baseVendedor: baseVendedorSchema,
  vendedores: z
    .array(z.object({ id: z.string().uuid(), nome: z.string() }))
    .describe("Vendedores filtrados; lista vazia = todos os do escopo"),
  categoria: z
    .object({ id: z.string().uuid(), descricao: z.string() })
    .nullable()
    .describe("Só na consulta por produto"),
  linhas: z.array(consultaVendasLinhaSchema),
  totais: z.array(z.number()).describe("Total de cada coluna"),
  total: z.number(),
  media: z
    .number()
    .describe("Média do rodapé: total ÷ meses com movimento no consolidado"),
});
export type ConsultaVendasResultado = z.infer<
  typeof consultaVendasResultadoSchema
>;

/** Rótulo curto de uma coluna: "Jan/26". */
export const rotuloMes = (ano: number, mes: number) =>
  `${MESES_LABEL[mes - 1]}/${String(ano).slice(-2)}`;

/** Colunas do período, em ordem cronológica. */
export function colunasDoPeriodo(p: {
  anoInicial: number;
  mesInicial: number;
  anoFinal: number;
  mesFinal: number;
}): ConsultaVendasColuna[] {
  const colunas: ConsultaVendasColuna[] = [];
  let ano = p.anoInicial;
  let mes = p.mesInicial;
  const fim = emMeses(p.anoFinal, p.mesFinal);
  while (emMeses(ano, mes) <= fim) {
    colunas.push({ ano, mes, label: rotuloMes(ano, mes) });
    mes += 1;
    if (mes > 12) {
      mes = 1;
      ano += 1;
    }
  }
  return colunas;
}

// ------------------------------------------------------------------
// Evolução mensal (gráfico) — mesmos filtros das consultas acima, com o
// indicador escolhido na tela.
// ------------------------------------------------------------------

/**
 * O que a consulta de evolução mede, mês a mês, por vendedor:
 *
 * - `vendas`      — faturamento (vlrBruto das notas de venda);
 * - `positivados` — clientes distintos que compraram no mês;
 * - `novos`       — clientes cuja PRIMEIRA compra (em todo o histórico, não só
 *                   no período consultado) caiu no mês;
 * - `inativados`  — clientes cuja data de bloqueio caiu no mês.
 */
export const indicadorEvolucaoSchema = z.enum([
  "vendas",
  "positivados",
  "novos",
  "inativados",
]);
export type IndicadorEvolucao = z.infer<typeof indicadorEvolucaoSchema>;

/** Como o número é lido: dinheiro ou contagem de clientes. */
export const formatoEvolucaoSchema = z.enum(["moeda", "quantidade"]);
export type FormatoEvolucao = z.infer<typeof formatoEvolucaoSchema>;

/**
 * Catálogo dos indicadores — a tela monta as abas a partir daqui e o servidor
 * usa o `formato` na resposta, então as duas pontas concordam sobre o que cada
 * número significa.
 */
export const INDICADORES_EVOLUCAO: {
  valor: IndicadorEvolucao;
  label: string;
  /** Explicação curta, mostrada abaixo do título do gráfico. */
  descricao: string;
  formato: FormatoEvolucao;
  /** Se o total do período é a soma dos meses ou uma contagem sem repetição. */
  totalSomaMeses: boolean;
}[] = [
  {
    valor: "vendas",
    label: "Vendas",
    descricao:
      "Faturamento do mês (nota de venda ativa, não-comodato e do tipo Normal).",
    formato: "moeda",
    totalSomaMeses: true,
  },
  {
    valor: "positivados",
    label: "Clientes positivados",
    descricao:
      "Clientes distintos que compraram no mês. O total do período soma os meses — quem comprou em três meses conta três vezes.",
    formato: "quantidade",
    totalSomaMeses: true,
  },
  {
    valor: "novos",
    label: "Clientes novos",
    descricao:
      "Clientes cuja primeira compra de todo o histórico caiu no mês. Cada cliente aparece uma única vez.",
    formato: "quantidade",
    totalSomaMeses: false,
  },
  {
    valor: "inativados",
    label: "Clientes inativados",
    descricao:
      "Clientes cuja data de bloqueio caiu no mês, creditados ao vendedor do cadastro. Cada cliente aparece uma única vez.",
    formato: "quantidade",
    totalSomaMeses: false,
  },
];

export const consultaEvolucaoQuerySchema = z
  .object({
    ...periodoFields,
    vendedorIds: vendedorIdsSchema,
    // Omitido = usa o parâmetro da empresa. Ignorado em `inativados`, que não
    // parte de nota nenhuma: lá o crédito é sempre do vendedor do cadastro.
    baseVendedor: baseVendedorSchema.optional(),
    indicador: indicadorEvolucaoSchema.default("vendas"),
  })
  .superRefine(validarPeriodo);
export type ConsultaEvolucaoQuery = z.infer<typeof consultaEvolucaoQuerySchema>;

/**
 * Mesma estrutura pivô das outras consultas (uma linha por vendedor, uma
 * coluna por mês) — o gráfico lê cada linha como uma série e cada coluna como
 * um ponto no tempo.
 */
export const consultaEvolucaoResultadoSchema =
  consultaVendasResultadoSchema.extend({
    indicador: indicadorEvolucaoSchema,
    formato: formatoEvolucaoSchema,
  });
export type ConsultaEvolucaoResultado = z.infer<
  typeof consultaEvolucaoResultadoSchema
>;

export const CONSULTA_VENDAS_RESULTADO_EXAMPLE: ConsultaVendasResultado = {
  periodo: {
    anoInicial: 2026,
    mesInicial: 4,
    anoFinal: 2026,
    mesFinal: 7,
    label: "Abr/26 a Jul/26",
  },
  colunas: [
    { ano: 2026, mes: 4, label: "Abr/26" },
    { ano: 2026, mes: 5, label: "Mai/26" },
    { ano: 2026, mes: 6, label: "Jun/26" },
    { ano: 2026, mes: 7, label: "Jul/26" },
  ],
  baseVendedor: "nota",
  vendedores: [
    {
      id: "5f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b8c",
      nome: "CAROLINE DA SILVA DE JESUS",
    },
  ],
  categoria: null,
  linhas: [
    {
      id: "16e942b5-a1f0-40c7-8534-89c287347f09",
      codigo: "00634201",
      descricao: "MATTER CLINICA E DIAGNOSTICOS LTDA",
      valores: [1200.5, 0, 980, 4963.25],
      total: 7143.75,
      // 3 meses com movimento (Mai/26 ficou zerado), não 4.
      media: 2381.25,
    },
  ],
  totais: [1200.5, 0, 980, 4963.25],
  total: 7143.75,
  media: 2381.25,
};

export const CONSULTA_EVOLUCAO_RESULTADO_EXAMPLE: ConsultaEvolucaoResultado = {
  ...CONSULTA_VENDAS_RESULTADO_EXAMPLE,
  linhas: [
    {
      id: "5f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b8c",
      codigo: "000012",
      descricao: "CAROLINE DA SILVA DE JESUS",
      valores: [1200.5, 0, 980, 4963.25],
      total: 7143.75,
      media: 2381.25,
    },
  ],
  indicador: "vendas",
  formato: "moeda",
};

// ------------------------------------------------------------------
// Vendas por categoria/subcategoria — a mesma tabela pivô das consultas
// acima, com as linhas em árvore de três níveis.
// ------------------------------------------------------------------

/**
 * Categoria e subcategoria do produto são opcionais no cadastro, e a venda de
 * um produto sem elas não pode sumir do relatório. Esses produtos caem em
 * linhas próprias, com estes ids sintéticos — não são uuid de nada, existem só
 * para dar chave de agrupamento e `key` de React ao nó.
 */
export const SEM_CATEGORIA_ID = "sem-categoria";
export const SEM_SUBCATEGORIA_ID = "sem-subcategoria";
export const SEM_CATEGORIA_LABEL = "(Sem categoria)";
export const SEM_SUBCATEGORIA_LABEL = "(Sem subcategoria)";

export const consultaVendasCategoriaQuerySchema = z
  .object({
    ...periodoFields,
    ...porVendedorFields,
    vendedorIds: vendedorIdsSchema,
    baseVendedor: baseVendedorSchema.optional(),
    /** Recorta uma categoria raiz; a árvore então nasce só com ela. */
    categoriaId: z.string().uuid().optional(),
    /** Recorta uma subcategoria (`produtos.subCategoriaId`). */
    subCategoriaId: z.string().uuid().optional(),
  })
  .superRefine(validarPeriodo);
export type ConsultaVendasCategoriaQuery = z.infer<
  typeof consultaVendasCategoriaQuerySchema
>;

/**
 * Um nó da árvore. São os mesmos campos de `ConsultaVendasLinha` — o `id`
 * é que deixa de ser uuid, para caber SEM_CATEGORIA_ID/SEM_SUBCATEGORIA_ID.
 */
const noBaseSchema = consultaVendasLinhaSchema.extend({ id: z.string() });

/** Nível 3: o produto. Folha, não expande. */
export const consultaVendasNoProdutoSchema = noBaseSchema;
export type ConsultaVendasNoProduto = z.infer<
  typeof consultaVendasNoProdutoSchema
>;

/** Nível 2: a subcategoria, com os produtos dela. */
export const consultaVendasNoSubcategoriaSchema = noBaseSchema.extend({
  filhos: z.array(consultaVendasNoProdutoSchema),
});
export type ConsultaVendasNoSubcategoria = z.infer<
  typeof consultaVendasNoSubcategoriaSchema
>;

/** Nível 1: a categoria raiz, com as subcategorias dela. */
export const consultaVendasNoCategoriaSchema = noBaseSchema.extend({
  filhos: z.array(consultaVendasNoSubcategoriaSchema),
});
export type ConsultaVendasNoCategoria = z.infer<
  typeof consultaVendasNoCategoriaSchema
>;

/**
 * Mesmo cabeçalho das outras consultas (período, colunas, base, totais) — só
 * `linhas` muda de forma: em vez de uma lista plana, a árvore
 * categoria → subcategoria → produto, cada nó já somado.
 *
 * A soma é feita de baixo para cima: o total de uma subcategoria é o dos seus
 * produtos, e o da categoria o das suas subcategorias. Por isso o rodapé
 * continua batendo com a consulta por produto do mesmo período.
 */
export const consultaVendasCategoriaResultadoSchema =
  consultaVendasResultadoSchema.extend({
    subCategoria: z
      .object({ id: z.string().uuid(), descricao: z.string() })
      .nullable(),
    linhas: z.array(consultaVendasNoCategoriaSchema),
  });
export type ConsultaVendasCategoriaResultado = z.infer<
  typeof consultaVendasCategoriaResultadoSchema
>;

// ------------------------------------------------------------------
// Vendas por CNAE — mesma tabela pivô, árvore de dois níveis (CNAE →
// produto). O CNAE é do CLIENTE (cliente_cnaes), não do produto: uma venda
// entra em tantos CNAEs quanto o cliente tiver vinculado (principal e
// secundários somam juntos, decisão de 2026-11-12) — o total geral desta
// consulta por isso pode superar o da consulta por produto no mesmo
// período, e é esperado.
// ------------------------------------------------------------------

/** Cliente sem CNAE cadastrado cai aqui, em vez de sumir do relatório. */
export const SEM_CNAE_ID = "sem-cnae";
export const SEM_CNAE_LABEL = "(Sem CNAE)";

export const consultaVendasCnaeQuerySchema = z
  .object({
    ...periodoFields,
    ...porVendedorFields,
    vendedorIds: vendedorIdsSchema,
    baseVendedor: baseVendedorSchema.optional(),
    /** Recorta um CNAE; a árvore então nasce só com ele. */
    cnaeId: z.string().uuid().optional(),
  })
  .superRefine(validarPeriodo);
export type ConsultaVendasCnaeQuery = z.infer<
  typeof consultaVendasCnaeQuerySchema
>;

/** Nível 2: o produto. Folha, não expande — mesmo formato da consulta por categoria. */
export const consultaVendasNoProdutoCnaeSchema = noBaseSchema;
export type ConsultaVendasNoProdutoCnae = z.infer<
  typeof consultaVendasNoProdutoCnaeSchema
>;

/** Nível 1: o CNAE raiz, com os produtos vendidos a clientes dele. */
export const consultaVendasNoCnaeSchema = noBaseSchema.extend({
  filhos: z.array(consultaVendasNoProdutoCnaeSchema),
});
export type ConsultaVendasNoCnae = z.infer<typeof consultaVendasNoCnaeSchema>;

export const consultaVendasCnaeResultadoSchema =
  consultaVendasResultadoSchema.extend({
    cnae: z.object({ id: z.string().uuid(), descricao: z.string() }).nullable(),
    linhas: z.array(consultaVendasNoCnaeSchema),
  });
export type ConsultaVendasCnaeResultado = z.infer<
  typeof consultaVendasCnaeResultadoSchema
>;

/**
 * Drill-down de uma célula (CNAE + produto) para o detalhe por cliente/nota
 * — o "dropdown para navegar" pedido pelo usuário: a árvore some até o
 * produto, e daqui para baixo é a lista crua que compõe aquele total.
 */
export const consultaVendasCnaeDetalheQuerySchema = z
  .object({
    ...periodoFields,
    /** Só a venda sem vendedor — o detalhe da linha "(Sem vendedor)". */
    semVendedor: booleanQueryParam,
    vendedorIds: vendedorIdsSchema,
    baseVendedor: baseVendedorSchema.optional(),
    /** SEM_CNAE_ID vale aqui — é o nó "(Sem CNAE)" da árvore. */
    cnaeId: z.string().min(1),
    produtoId: z.string().uuid(),
  })
  .superRefine(validarPeriodo);
export type ConsultaVendasCnaeDetalheQuery = z.infer<
  typeof consultaVendasCnaeDetalheQuerySchema
>;

export const consultaVendasCnaeDetalheLinhaSchema = z.object({
  clienteId: z.string().uuid(),
  clienteCodigo: z.string().nullable(),
  clienteNome: z.string(),
  notaSaidaId: z.string().uuid(),
  notaFiscal: z.string().nullable(),
  emissao: z.string().datetime(),
  quantidade: z.number(),
  vlrItem: z.number(),
});
export type ConsultaVendasCnaeDetalheLinha = z.infer<
  typeof consultaVendasCnaeDetalheLinhaSchema
>;

export const consultaVendasCnaeDetalheResultadoSchema = z.object({
  cnae: z.object({ id: z.string(), descricao: z.string() }),
  produto: z.object({ id: z.string().uuid(), descricao: z.string() }),
  linhas: z.array(consultaVendasCnaeDetalheLinhaSchema),
  quantidadeTotal: z.number(),
  total: z.number(),
});
export type ConsultaVendasCnaeDetalheResultado = z.infer<
  typeof consultaVendasCnaeDetalheResultadoSchema
>;

export const CONSULTA_VENDAS_CNAE_RESULTADO_EXAMPLE: ConsultaVendasCnaeResultado =
  {
    ...CONSULTA_VENDAS_RESULTADO_EXAMPLE,
    cnae: null,
    linhas: [
      {
        id: "d1e2f3a4-5b6c-4d7e-8f9a-0b1c2d3e4f5a",
        codigo: "4729602",
        descricao: "Comércio varejista de produtos alimentícios",
        valores: [1200.5, 0, 980, 4963.25],
        total: 7143.75,
        media: 2381.25,
        filhos: [
          {
            id: "c3d4e5f6-7a8b-4c9d-0e1f-2a3b4c5d6e7f",
            codigo: "PRD-0042",
            descricao: "RAÇÃO CÃO ADULTO 15KG",
            valores: [1200.5, 0, 980, 4963.25],
            total: 7143.75,
            media: 2381.25,
          },
        ],
      },
    ],
  };

export const CONSULTA_VENDAS_CNAE_DETALHE_RESULTADO_EXAMPLE: ConsultaVendasCnaeDetalheResultado =
  {
    cnae: {
      id: "d1e2f3a4-5b6c-4d7e-8f9a-0b1c2d3e4f5a",
      descricao: "Comércio varejista de produtos alimentícios",
    },
    produto: { id: "c3d4e5f6-7a8b-4c9d-0e1f-2a3b4c5d6e7f", descricao: "RAÇÃO CÃO ADULTO 15KG" },
    linhas: [
      {
        clienteId: "5f6a7b8c-9d0e-4f1a-8b2c-3d4e5f6a7b8c",
        clienteCodigo: "004417",
        clienteNome: "MERCADO ANDRADE LTDA",
        notaSaidaId: "a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
        notaFiscal: "000123456",
        emissao: "2026-07-28T00:00:00.000Z",
        quantidade: 10,
        vlrItem: 1200.5,
      },
    ],
    quantidadeTotal: 10,
    total: 1200.5,
  };

export const CONSULTA_VENDAS_CATEGORIA_RESULTADO_EXAMPLE: ConsultaVendasCategoriaResultado =
  {
    ...CONSULTA_VENDAS_RESULTADO_EXAMPLE,
    subCategoria: null,
    linhas: [
      {
        id: "a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
        codigo: "0001",
        descricao: "MEDICAMENTOS",
        valores: [1200.5, 0, 980, 4963.25],
        total: 7143.75,
        media: 2381.25,
        filhos: [
          {
            id: "b2c3d4e5-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
            codigo: "000101",
            descricao: "ANTIBIÓTICOS",
            valores: [1200.5, 0, 980, 4963.25],
            total: 7143.75,
            media: 2381.25,
            filhos: [
              {
                id: "c3d4e5f6-7a8b-4c9d-0e1f-2a3b4c5d6e7f",
                codigo: "PRD-0042",
                descricao: "AMOXICILINA 500MG CX/21",
                valores: [1200.5, 0, 980, 4963.25],
                total: 7143.75,
                media: 2381.25,
              },
            ],
          },
        ],
      },
    ],
  };

// ---------------------------------------------------------------------------
// Comercial > Evolução de Vendas (2026-11-20, docs/planos/2026-11-20-evolucao-vendas-comercial.md)
// ---------------------------------------------------------------------------

export const EVOLUCAO_VENDAS_VISOES = ["categoria", "cliente", "cnae"] as const;
export type EvolucaoVendasVisao = (typeof EVOLUCAO_VENDAS_VISOES)[number];

export const EVOLUCAO_VENDAS_VISAO_ROTULO: Record<EvolucaoVendasVisao, string> = {
  categoria: "Venda × Categoria",
  cliente: "Venda × Cliente",
  cnae: "Venda × CNAE",
};

export const evolucaoVendasQuerySchema = z
  .object({
    ...periodoFields,
    visao: z.enum(EVOLUCAO_VENDAS_VISOES).default("categoria"),
    uf: z.string().trim().length(2).optional(),
    municipio: z.string().trim().max(100).optional(),
    produtoId: z.string().uuid().optional(),
    /** Categoria raiz do produto. */
    categoriaId: z.string().uuid().optional(),
    /** CNAE principal do cliente. */
    cnaeId: z.string().uuid().optional(),
    vendedorIds: vendedorIdsSchema,
    // Omitido = usa o parâmetro da empresa (como nas Consultas).
    baseVendedor: baseVendedorSchema.optional(),
  })
  .superRefine(validarPeriodo);
export type EvolucaoVendasQuery = z.infer<typeof evolucaoVendasQuerySchema>;

export type EvolucaoVendasTipoNo = "categoria" | "cliente" | "cnae" | "produto";

/** Nó da árvore: um grupo, um produto ou um cliente, com o valor de cada mês. */
export interface EvolucaoVendasNo {
  id: string;
  tipo: EvolucaoVendasTipoNo;
  codigo: string | null;
  descricao: string;
  /** Unidade do produto (nó produto). */
  unidade: string | null;
  valores: number[];
  total: number;
  quantidade: number;
  /** Desconto médio (%) ponderado pelo valor; nulo sem base. */
  descontoMedio: number | null;
  filhos: EvolucaoVendasNo[];
}

export interface EvolucaoVendasResultado {
  visao: EvolucaoVendasVisao;
  baseVendedor: BaseVendedor;
  periodo: {
    anoInicial: number;
    mesInicial: number;
    anoFinal: number;
    mesFinal: number;
    label: string;
  };
  colunas: ConsultaVendasColuna[];
  linhas: EvolucaoVendasNo[];
  totais: number[];
  total: number;
  quantidade: number;
}

/** Categorias (raiz) para o filtro — a rotina não exige o cadastro de categorias. */
export interface EvolucaoVendasOpcoes {
  categorias: { id: string; codigo: string | null; descricao: string }[];
}
