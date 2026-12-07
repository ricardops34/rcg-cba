import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import { booleanQueryParam, paginationQuerySchema } from "./common";

/**
 * Sugestão de compra: produtos que clientes semelhantes compram e o alvo não.
 *
 * **Só entre clientes da mesma atividade** (decisão do usuário, 2026-10-07):
 * os comparáveis são os clientes cujo CNAE principal é o ramo do alvo, e só
 * CNPJ com CNAE recebe sugestão. Comparar com a base toda sugeria produto sem
 * ligação com a atividade do cliente. Dentro do ramo, a semelhança tem dois
 * eixos somados:
 *
 * - **cesta** — Jaccard entre os conjuntos de produtos comprados.
 * - **CNAE** — afinidade dos demais CNAEs (`cliente_cnaes`, carregado da
 *   Receita).
 *
 * A evidência volta junto de propósito: sem saber *quais* clientes semelhantes
 * compram o produto e quanto, a lista é indistinguível de palpite, e o vendedor
 * não usa.
 */

export const baseSemelhancaSchema = z.enum(["ambos", "cesta", "cnae"]);
export type BaseSemelhanca = z.infer<typeof baseSemelhancaSchema>;

/**
 * Como comparar o CNAE de dois clientes.
 *
 * - **exata** — só conta quando a subclasse é idêntica. Era a regra única até
 *   2026-08-25, e continua disponível para comparar resultados.
 * - **hierarquica** — usa os níveis do código (classe, grupo, divisão), que já
 *   estão decompostos na tabela `cnaes`.
 *
 * A diferença não é acadêmica. `5611201` (restaurantes) e `5611203`
 * (lanchonetes) são o mesmo comprador e, na regra exata, contavam como zero
 * afinidade. Medido numa base real: 68.876 pares de clientes compartilham
 * subclasse, mas 159.357 compartilham classe — 90 mil pares de mesmo ramo que
 * o motor simplesmente não enxergava.
 */
export const afinidadeCnaeSchema = z.enum(["hierarquica", "exata"]);
export type AfinidadeCnae = z.infer<typeof afinidadeCnaeSchema>;

/**
 * Peso de cada nível de parentesco entre CNAEs, do mais próximo ao mais
 * distante. Subclasse igual continua valendo 1, então a regra hierárquica
 * **não rebaixa** nenhum par que a regra exata já reconhecia: ela só acrescenta
 * sinal onde antes havia zero.
 *
 * A divisão para em 0,2 de propósito — dois clientes na mesma divisão
 * ("alimentação") podem ser um restaurante e uma fábrica de sorvete, que não
 * compram a mesma coisa. Abaixo disso (seção) não entra: seria quase todo mundo.
 */
export const PESO_NIVEL_CNAE = {
  subclasse: 1,
  classe: 0.7,
  grupo: 0.4,
  divisao: 0.2,
} as const;

export const sugestaoCompraQuerySchema = z.object({
  meses: z.coerce
    .number()
    .int()
    .min(1)
    .max(60)
    .default(12)
    .describe("Janela de histórico considerada, em meses"),
  limite: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(10)
    .describe("Quantos produtos sugerir"),
  semelhantes: z.coerce
    .number()
    .int()
    .min(3)
    .max(100)
    .default(30)
    .describe("Quantos clientes semelhantes considerar (top-K)"),
  baseSemelhanca: baseSemelhancaSchema
    .default("ambos")
    .describe("Eixo da semelhança: cesta de compras, CNAE ou os dois"),
  afinidadeCnae: afinidadeCnaeSchema
    .default("hierarquica")
    .describe(
      "Como comparar CNAE: só o código idêntico, ou também ramos vizinhos",
    ),
});
export type SugestaoCompraQuery = z.infer<typeof sugestaoCompraQuerySchema>;

export const clienteSemelhanteSchema = z.object({
  // Vazio quando o comparável está fora da carteira: ele entrou no cálculo,
  // mas não pode ser identificado nem aberto. Por isso não é uuid().
  clienteId: z.string(),
  razaoSocial: z.string(),
  codigoErp: z.string().nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
  score: z.number().describe("Semelhança combinada, 0 a 1"),
  indiceCesta: z.number().describe("Jaccard entre as cestas de produtos"),
  cnaesEmComum: z.number().int().describe("CNAEs com subclasse idêntica"),
  /**
   * Parentesco mais próximo encontrado entre os CNAEs dos dois clientes. Vai
   * junto na evidência porque "mesmo ramo" e "ramo vizinho" mudam o quanto o
   * vendedor confia na sugestão.
   */
  nivelCnae: z
    .enum(["subclasse", "classe", "grupo", "divisao"])
    .nullable()
    .default(null),
  /**
   * O comparável está na carteira que este usuário alcança?
   *
   * A comparação roda sobre a **base inteira** — o ramo diz muito mais com 800
   * clientes do que com os 60 de uma carteira, e o que se entrega são produtos,
   * não clientes. Quem está fora volta sem identificação: contribuiu para o
   * padrão, mas não pode ser nomeado.
   */
  naCarteira: z.boolean().default(true),
  mesmoCnaePrincipal: z.boolean(),
  mesmaRegiao: z.boolean(),
  produtosEmComum: z.number().int(),
});
export type ClienteSemelhante = z.infer<typeof clienteSemelhanteSchema>;

export const produtoSugeridoSchema = z.object({
  produtoId: z.string().uuid(),
  codigoErp: z.string(),
  descricao: z.string(),
  score: z.number(),
  semelhantesQueCompram: z.number().int(),
  totalSemelhantes: z.number().int(),
  cobertura: z.number().describe("semelhantesQueCompram / totalSemelhantes"),
  valorMedio: z.number().describe("Ticket médio do produto entre os semelhantes"),
  ultimaCompraNoGrupo: z.string().datetime().nullable(),
  precoTabelaCliente: z
    .number()
    .nullable()
    .describe("Preço vigente na tabela do cliente-alvo, quando resolvível"),
  // Nomes dos semelhantes que compram — é o que o vendedor usa como argumento.
  evidencia: z.array(z.string()),
});
export type ProdutoSugerido = z.infer<typeof produtoSugeridoSchema>;

export const sugestaoCompraResultadoSchema = z.object({
  clienteId: z.string().uuid(),
  razaoSocial: z.string(),
  produtosNaCesta: z.number().int().describe("Tamanho da cesta do cliente-alvo"),
  cnaes: z.array(z.string()).describe("CNAEs do alvo (código — descrição)"),
  clientesSemelhantes: z.array(clienteSemelhanteSchema),
  sugestoes: z.array(produtoSugeridoSchema),
  // Diagnóstico honesto quando não dá para sugerir, em vez de lista vazia sem
  // explicação: cliente sem compras, sem semelhantes, ou já compra tudo.
  aviso: z.string().nullable(),
});
export type SugestaoCompraResultado = z.infer<typeof sugestaoCompraResultadoSchema>;

export const SUGESTAO_COMPRA_EXAMPLE: SugestaoCompraResultado = {
  clienteId: "9c8d7e6f-5a4b-4c3d-2e1f-0a9b8c7d6e5f",
  razaoSocial: "RESTAURANTE DO CENTRO LTDA",
  produtosNaCesta: 42,
  cnaes: ["5611201 — RESTAURANTES E SIMILARES"],
  clientesSemelhantes: [
    {
      clienteId: "1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9",
      razaoSocial: "CANTINA DA PRACA LTDA",
      codigoErp: "004417",
      municipio: "Campo Grande",
      uf: "MS",
      score: 0.62,
      indiceCesta: 0.48,
      cnaesEmComum: 1,
      nivelCnae: "subclasse",
      naCarteira: true,
      mesmoCnaePrincipal: true,
      mesmaRegiao: true,
      produtosEmComum: 27,
    },
  ],
  sugestoes: [
    {
      produtoId: "5f6a7b8c-9d0e-4f12-8a3b-4c5d6e7f8091",
      codigoErp: "PROD-118",
      descricao: "OLEO DE SOJA 900ML CX/20",
      score: 0.81,
      semelhantesQueCompram: 24,
      totalSemelhantes: 30,
      cobertura: 0.8,
      valorMedio: 3420.5,
      ultimaCompraNoGrupo: "2026-08-02T00:00:00.000Z",
      precoTabelaCliente: 168.9,
      evidencia: ["CANTINA DA PRACA LTDA", "RESTAURANTE SABOR CASEIRO"],
    },
  ],
  aviso: null,
};

/**
 * Listagem administrativa: um cliente por linha, com quando a sugestão dele
 * foi calculada pela última vez — em vez do resultado ao vivo de um cliente
 * só (`paraCliente`, acima). Alimenta a tela de Sugestão de Compra e as ações
 * de gerar/visualizar por cliente.
 */
export const sugestaoCompraListRowSchema = z.object({
  id: z.string().uuid(),
  codigoErp: z.string().nullable(),
  razaoSocial: z.string(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
  ativo: z.boolean(),
  bloqueado: z
    .boolean()
    .describe("dataBloqueio preenchida sem reativação posterior — mesma regra da Posição de Cliente"),
  ultimoCalculo: z
    .string()
    .datetime()
    .nullable()
    .describe("Quando a sugestão deste cliente foi gravada pela última vez (qualquer origem); null se nunca foi calculada"),
  qtdSugestoes: z.number().int().describe("Quantos produtos estão sugeridos hoje para este cliente"),
});
export type SugestaoCompraListRow = z.infer<typeof sugestaoCompraListRowSchema>;

export const sugestaoCompraListQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  uf: z.string().trim().length(2).optional(),
  municipio: z.string().trim().optional(),
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  bloqueado: booleanQueryParam,
});
export type SugestaoCompraListQuery = z.infer<typeof sugestaoCompraListQuerySchema>;

export const SUGESTAO_COMPRA_LIST_ROW_EXAMPLE: SugestaoCompraListRow = {
  id: "9c8d7e6f-5a4b-4c3d-2e1f-0a9b8c7d6e5f",
  codigoErp: "004417",
  razaoSocial: "RESTAURANTE DO CENTRO LTDA",
  municipio: "Campo Grande",
  uf: "MS",
  ativo: true,
  bloqueado: false,
  ultimoCalculo: "2026-09-08T03:00:00.000Z",
  qtdSugestoes: 8,
};

/** Item já gravado em `sugestoes_compra` — o que a listagem/aba "Visualizar" mostra, não um cálculo ao vivo. */
export const sugestaoCompraCalculadaItemSchema = z.object({
  produtoId: z.string().uuid(),
  codigoErp: z.string(),
  descricao: z.string(),
  ordem: z.number().int(),
  score: z.number().nullable(),
  motivo: z.string().nullable(),
  origem: z.enum(["local", "ia"]),
  geradaEm: z.string().datetime(),
  precoTabelaCliente: z
    .number()
    .nullable()
    .default(null)
    .describe(
      "Preço atual na tabela do cliente (mesma regra do orçamento); null se o produto não está na tabela",
    ),
});
export type SugestaoCompraCalculadaItem = z.infer<typeof sugestaoCompraCalculadaItemSchema>;

export const sugestaoCompraCalculadaSchema = z.object({
  clienteId: z.string().uuid(),
  razaoSocial: z.string(),
  ultimoCalculo: z.string().datetime().nullable(),
  itens: z.array(sugestaoCompraCalculadaItemSchema),
  /**
   * Sem itens: por que (CPF, sem CNAE, ainda não calculada). A tela mostra no
   * lugar da lista vazia (20/11/2026).
   */
  aviso: z.string().nullable(),
});
export type SugestaoCompraCalculada = z.infer<typeof sugestaoCompraCalculadaSchema>;

export const SUGESTAO_COMPRA_CALCULADA_EXAMPLE: SugestaoCompraCalculada = {
  clienteId: "9c8d7e6f-5a4b-4c3d-2e1f-0a9b8c7d6e5f",
  razaoSocial: "RESTAURANTE DO CENTRO LTDA",
  ultimoCalculo: "2026-09-08T03:00:00.000Z",
  itens: [
    {
      produtoId: "5f6a7b8c-9d0e-4f12-8a3b-4c5d6e7f8091",
      codigoErp: "PROD-118",
      descricao: "OLEO DE SOJA 900ML CX/20",
      ordem: 1,
      score: 0.8,
      motivo: "24 de 30 clientes parecidos compram este produto",
      origem: "local",
      geradaEm: "2026-09-08T03:00:00.000Z",
      precoTabelaCliente: 168.9,
    },
  ],
  aviso: null,
};

/**
 * O que oferecer a um lead, pelos CNAEs dele (`GET /leads/:id/sugestao`).
 * Calculado na hora. `base` diz se o produto veio da atividade principal ou
 * de uma secundária; o preço é o da tabela padrão da praça do lead.
 */
export const leadSugestaoItemSchema = sugestaoCompraCalculadaItemSchema.extend({
  base: z.enum(["principal", "secundaria"]),
});
export type LeadSugestaoItem = z.infer<typeof leadSugestaoItemSchema>;

export const leadSugestaoSchema = z.object({
  leadId: z.string().uuid(),
  itens: z.array(leadSugestaoItemSchema),
  /** Sem itens: por quê (lead sem CNAE, ninguém do ramo com compras). */
  aviso: z.string().nullable(),
});
export type LeadSugestao = z.infer<typeof leadSugestaoSchema>;

/** Corpo de `POST /sugestao-compra/cliente/:id/gerar` — recálculo de um único cliente. */
export const sugestaoCompraGerarClienteBodySchema = z.object({
  meses: z.coerce
    .number()
    .int()
    .min(1)
    .max(60)
    .optional()
    .describe("Período de referência; sem informar, usa o parâmetro da empresa (padrão 12 meses)"),
});
export type SugestaoCompraGerarClienteBody = z.infer<typeof sugestaoCompraGerarClienteBodySchema>;

/** Corpo de `POST /sugestao-compra/gerar` — lote sobre a base (ou uma faixa de código de cliente). */
export const sugestaoCompraGerarLoteBodySchema = z.object({
  meses: z.coerce.number().int().min(1).max(60).optional(),
  clienteCodigoDe: z
    .string()
    .trim()
    .optional()
    .describe("Código ERP inicial da faixa (inclusive). Sem informar, não limita por baixo"),
  clienteCodigoAte: z
    .string()
    .trim()
    .optional()
    .describe("Código ERP final da faixa (inclusive). Sem informar, não limita por cima"),
});
export type SugestaoCompraGerarLoteBody = z.infer<typeof sugestaoCompraGerarLoteBodySchema>;

/**
 * Corpo de `POST /sugestao-compra/excluir` — exclui o cálculo gravado de uma
 * faixa de código de cliente (sem faixa, de todo o escopo do usuário).
 */
export const sugestaoCompraExcluirBodySchema = sugestaoCompraGerarLoteBodySchema.omit({
  meses: true,
});
export type SugestaoCompraExcluirBody = z.infer<typeof sugestaoCompraExcluirBodySchema>;

export const sugestaoCompraExcluirResultadoSchema = z.object({
  clientes: z.number().int().describe("Clientes que tinham sugestão calculada"),
  sugestoesExcluidas: z.number().int(),
});
export type SugestaoCompraExcluirResultado = z.infer<typeof sugestaoCompraExcluirResultadoSchema>;

export const sugestaoCompraGerarResultadoSchema = z.object({
  loteId: z.string().uuid(),
  clientesProcessados: z
    .number()
    .int()
    .describe("Clientes elegíveis (ativos, não bloqueados, dentro do escopo/faixa) considerados"),
  clientesComSugestao: z.number().int().describe("Quantos, dentre os processados, ganharam ao menos uma sugestão"),
  sugestoesGravadas: z.number().int().describe("Total de linhas gravadas em sugestoes_compra"),
  aviso: z
    .string()
    .nullable()
    .optional()
    .describe("Por que o cliente não recebe sugestão (CPF, sem CNAE) — só no cálculo de um cliente"),
});
export type SugestaoCompraGerarResultado = z.infer<typeof sugestaoCompraGerarResultadoSchema>;

/**
 * Execução do "Calcular" em lote, que corre em segundo plano: o POST devolve a
 * execução na hora e a tela acompanha pela última execução da empresa.
 */
export const sugestaoCompraExecucaoSchema = z.object({
  id: z.string().uuid(),
  situacao: z.enum(["rodando", "concluida", "falhou"]),
  iniciadaEm: z.string().datetime(),
  concluidaEm: z.string().datetime().nullable(),
  usuarioNome: z.string().nullable().describe("Quem pediu o cálculo"),
  resultado: sugestaoCompraGerarResultadoSchema.omit({ loteId: true }).nullable(),
  erro: z.string().nullable(),
});
export type SugestaoCompraExecucao = z.infer<typeof sugestaoCompraExecucaoSchema>;
