import { z } from "zod";
import { auditFieldsSchema, booleanQueryParam, paginationQuerySchema } from "./common";
import { vendedorIdsSchema } from "./consultas";
import { situacaoEntregaSchema } from "./nota-saida";

// Cadastro de Transportadoras e tela Entregas
// (docs/planos/2026-12-15-transportadoras-e-entregas.md).

/** Fornecedor (SA2) com o mesmo CNPJ da transportadora. */
const fornecedorLigadoSchema = z.object({
  id: z.string().uuid(),
  codigoErp: z.string().nullable(),
  razaoSocial: z.string(),
});

/** Espelho da SA4; só o prazo de entrega é da plataforma. */
export const transportadoraSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  chave: z.string().nullable(),
  codigoErp: z.string().nullable(),
  nome: z.string(),
  nomeFantasia: z.string().nullable(),
  cnpjCpf: z.string().nullable(),
  inscricaoEstadual: z.string().nullable(),
  contato: z.string().nullable(),
  email: z.string().nullable(),
  telefone: z.string().nullable(),
  endereco: z.string().nullable(),
  bairro: z.string().nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
  cep: z.string().nullable(),
  ativo: z.boolean(),
  /** Dias corridos da emissão da nota até a entrega; nulo usa o histórico. */
  prazoEntregaDias: z.number().int().nullable(),
  /** Calculado na leitura, pelo CNPJ. */
  fornecedor: fornecedorLigadoSchema.nullable(),
  ...auditFieldsSchema.shape,
});
export type Transportadora = z.infer<typeof transportadoraSchema>;

export const transportadoraQuerySchema = paginationQuerySchema.extend({ ativo: booleanQueryParam });
export type TransportadoraQuery = z.infer<typeof transportadoraQuerySchema>;

export const transportadoraPrazoSchema = z.object({
  prazoEntregaDias: z.number().int().min(1).max(120).nullable(),
});
export type TransportadoraPrazo = z.infer<typeof transportadoraPrazoSchema>;

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD");

/** Maior período de uma consulta: a lista vai inteira para a tela. */
export const ENTREGAS_MAX_DIAS = 366;

/** Período de emissão da nota. */
export const entregasQuerySchema = z
  .object({ de: dataIso, ate: dataIso, vendedorIds: vendedorIdsSchema })
  .refine((q) => q.de <= q.ate, { message: "A data inicial é maior que a final", path: ["ate"] })
  .refine((q) => Date.parse(q.ate) - Date.parse(q.de) <= ENTREGAS_MAX_DIAS * 86_400_000, {
    message: "Escolha um período de até um ano",
    path: ["de"],
  });
export type EntregasQuery = z.infer<typeof entregasQuerySchema>;

/**
 * `sem_coleta`: sem CT-e e sem andamento, ninguém informou que a carga saiu.
 * `em_transito`: coletada e não entregue. `ocorrencia` e `entregue`: como a
 * transportadora informou.
 */
export const ENTREGA_FASES = ["sem_coleta", "em_transito", "ocorrencia", "entregue"] as const;
export type EntregaFase = (typeof ENTREGA_FASES)[number];
export const ENTREGA_FASE_LABEL: Record<EntregaFase, string> = {
  sem_coleta: "Sem coleta",
  em_transito: "Em trânsito",
  ocorrencia: "Com ocorrência",
  entregue: "Entregues",
};

export const entregaLinhaSchema = z.object({
  notaId: z.string().uuid(),
  numero: z.string(),
  serie: z.string().nullable(),
  /** Datas civis AAAA-MM-DD. */
  dtEmissao: z.string(),
  cliente: z
    .object({ id: z.string().uuid(), codigoErp: z.string().nullable(), razaoSocial: z.string() })
    .nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
  vendedorNome: z.string().nullable(),
  /** CNPJ ou, sem ele, o nome: o que agrupa a transportadora. */
  transportadoraChave: z.string(),
  transportadoraNome: z.string(),
  ctes: z.array(z.string()),
  situacao: situacaoEntregaSchema,
  fase: z.enum(ENTREGA_FASES),
  /** Emissão do CT-e ou, sem ele, o primeiro andamento: a melhor aproximação. */
  coletaEm: z.string().nullable(),
  entregueEm: z.string().nullable(),
  /** O último andamento que a transportadora informou: na ocorrência, o motivo. */
  andamento: z
    .object({ em: z.string(), descricao: z.string(), cidade: z.string().nullable() })
    .nullable(),
  diasColeta: z.number().int().nullable(),
  /** Da emissão à entrega ou, em aberto, até hoje. */
  dias: z.number().int(),
  prazoDias: z.number().int().nullable(),
  /** Passou do prazo. Sem prazo ou sem andamento, não se afirma atraso. */
  atrasada: z.boolean(),
  vlrNota: z.number(),
  /** Parte da nota no valor do CT-e; nulo sem CT-e ou sem permissão. */
  vlrFrete: z.number().nullable(),
});
export type EntregaLinha = z.infer<typeof entregaLinhaSchema>;

export const entregaTransportadoraSchema = z.object({
  chave: z.string(),
  nome: z.string(),
  documento: z.string().nullable(),
  /** Nulo: está nas notas e não no cadastro de transportadoras. */
  transportadoraId: z.string().uuid().nullable(),
  fornecedor: fornecedorLigadoSchema.nullable(),
  prazoDias: z.number().int().nullable(),
  /** `cadastro` ou `historico` (9 em cada 10 entregas chegaram até esse dia). */
  prazoOrigem: z.enum(["cadastro", "historico"]).nullable(),
  notas: z.number().int(),
  entregues: z.number().int(),
  atrasadas: z.number().int(),
  ocorrencias: z.number().int(),
  mediaColeta: z.number().nullable(),
  mediaEntrega: z.number().nullable(),
  /** Das entregues com prazo conhecido, quantas chegaram nele. */
  percNoPrazo: z.number().nullable(),
  vlrNotas: z.number(),
  vlrFrete: z.number().nullable(),
  /** Frete sobre o valor das notas que têm CT-e. */
  percFrete: z.number().nullable(),
});
export type EntregaTransportadora = z.infer<typeof entregaTransportadoraSchema>;

export interface EntregasResultado {
  linhas: EntregaLinha[];
  transportadoras: EntregaTransportadora[];
  /** O rastreio está ligado? Sem ele não há andamento nem entrega. */
  rastreioAtivo: boolean;
  /** Quem consulta pode ver o valor do frete. */
  mostraFrete: boolean;
}
