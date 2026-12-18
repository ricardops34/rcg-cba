import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import { regraDescontoVinculoFields } from "./regra-desconto";
import { auditFieldsSchema, booleanQueryParam, paginationQuerySchema } from "./common";

// Espelhos read-only do ERP: sem create/update — os dados entram só pelo
// import (e no futuro pela API externa de manutenção).

// Entrega da nota (docs/planos/2026-12-13-rastreio-transportadora.md).
export const situacaoEntregaSchema = z.enum([
  "propria",
  "retira",
  "aguardando",
  "em_transito",
  "saiu_entrega",
  "ocorrencia",
  "entregue",
]);
export type SituacaoEntrega = z.infer<typeof situacaoEntregaSchema>;

export const SITUACAO_ENTREGA_LABEL: Record<SituacaoEntrega, string> = {
  propria: "Entrega própria",
  retira: "Cliente retira",
  aguardando: "Com a transportadora",
  em_transito: "Em trânsito",
  saiu_entrega: "Saiu para entrega",
  ocorrencia: "Ocorrência",
  entregue: "Entregue",
};

/** Com a transportadora e ainda não entregue. */
export const ENTREGA_EM_ABERTO: SituacaoEntrega[] = [
  "aguardando",
  "em_transito",
  "saiu_entrega",
  "ocorrencia",
];

/** Do que mais pede atenção ao que já está resolvido (pedido com várias notas). */
export const ORDEM_ATENCAO_ENTREGA: SituacaoEntrega[] = [
  "ocorrencia",
  "aguardando",
  "em_transito",
  "saiu_entrega",
  "propria",
  "retira",
  "entregue",
];

export const eventoEntregaSchema = z.object({
  /** AAAA-MM-DDTHH:mm:ss, na hora local da transportadora (sem fuso). */
  em: z.string(),
  tipo: z.string().nullable(),
  descricao: z.string(),
  cidade: z.string().nullable(),
  recebedor: z.string().nullable(),
  /** Link https do comprovante de entrega, quando a transportadora manda. */
  comprovante: z.string().nullish(),
  /** `aviso`: a transportadora mandou; sem isto, veio da consulta. */
  origem: z.literal("aviso").nullish(),
});
export type EventoEntrega = z.infer<typeof eventoEntregaSchema>;

/** CT-e recebido que transporta a nota (Central de Notas). */
export const cteEntregaSchema = z.object({
  chave: z.string(),
  numero: z.string().nullable(),
  dtEmissao: z.string().datetime().nullable(),
  emitenteNome: z.string().nullable(),
});
export type CteEntrega = z.infer<typeof cteEntregaSchema>;

const entregaFields = {
  transportadoraNome: z.string().nullable(),
  transportadoraDocumento: z.string().nullable(),
  entregaSituacao: situacaoEntregaSchema.nullable(),
  /** Hora local da transportadora, gravada como UTC: mostrar em UTC. */
  entregueEm: z.string().datetime().nullable(),
  rastreioEm: z.string().datetime().nullable(),
  rastreioErro: z.string().nullable(),
  /** Só no detalhe; a listagem não traz. */
  entregaEventos: z.array(eventoEntregaSchema).nullish(),
  /** Foto do canhoto: caminho em /uploads, já com o link assinado. */
  entregaCanhoto: z.string().nullish(),
  /** Hora local da transportadora, gravada como UTC: mostrar em UTC. */
  entregaAgendadaEm: z.string().datetime().nullish(),
  /** Só no detalhe (não é coluna). */
  ctes: z.array(cteEntregaSchema).nullish(),
};

/** Filtro de entrega: uma situação, ou `em_aberto` (ver ENTREGA_EM_ABERTO). */
export const filtroEntregaSchema = z.enum([
  "em_aberto",
  ...situacaoEntregaSchema.options,
]);
export type FiltroEntrega = z.infer<typeof filtroEntregaSchema>;

/** Entrega do pedido inteiro, na listagem de orçamentos. */
export const entregaPedidoSchema = z.object({
  /** Nula = ainda não faturado: só se sabe a transportadora do pedido. */
  situacao: situacaoEntregaSchema.nullable(),
  transportadora: z.string().nullable(),
});
export type EntregaPedido = z.infer<typeof entregaPedidoSchema>;

/** Entrega de uma nota do orçamento. */
export const entregaNotaSchema = z.object({
  id: z.string().uuid(),
  numero: z.string(),
  serie: z.string().nullable(),
  dtEmissao: z.string().datetime().nullable(),
  /** AAAA-MM-DDTHH:mm:ss do XML, na hora local do emitente; nula sem XML. */
  emitidaEm: z.string().nullable(),
  /** Em aberto e mais antiga que o período do rastreio: não é mais consultada. */
  foraDoRastreio: z.boolean(),
  ...entregaFields,
});
export type EntregaNota = z.infer<typeof entregaNotaSchema>;

/** GET /orcamentos/{id}/entregas. */
export const entregasOrcamentoSchema = z.object({
  /** Mostra a trilha: rastreio ligado e transportadora informada que não é própria. */
  acompanhar: z.boolean(),
  /** Até quantos dias da emissão o rastreio consulta (RASTREIO_ENTREGA_DIAS). */
  rastreioDias: z.number().int(),
  notas: z.array(entregaNotaSchema),
});
export type EntregasOrcamento = z.infer<typeof entregasOrcamentoSchema>;

/**
 * Entrega da nota de compra — GET /central-notas/{id}/entrega e
 * /notas-entrada/{id}/entrega. `notas` tem no máximo uma.
 */
export const entregaCompraSchema = entregasOrcamentoSchema.extend({
  /** Nota lançada no ERP (a pré-nota não conta) e a data da entrada. */
  entrada: z.object({ em: z.string().datetime().nullable() }).nullable(),
});
export type EntregaCompra = z.infer<typeof entregaCompraSchema>;

export const notaSaidaSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  codigoErp: z.string().nullable(),
  clienteId: z.string().uuid().nullable(),
  vendedorId: z.string().uuid().nullable(),
  condicaoPagamentoId: z.string().uuid().nullable(),
  numero: z.string(),
  serie: z.string().nullable(),
  especieFiscal: z.string().nullable(),
  tipo: z.string().nullable(),
  dtEmissao: z.string().datetime().nullable(),
  ano: z.number().int().nullable(),
  mes: z.number().int().nullable(),
  vlrBruto: z.number(),
  vlrMercadoria: z.number(),
  vlrItens: z.number(),
  vlrDesconto: z.number(),
  vlrIcms: z.number(),
  vlrIpi: z.number(),
  vlrFrete: z.number(),
  vlrDevolucao: z.number(),
  chaveNfe: z.string().nullable(),
  dtNfe: z.string().datetime().nullable(),
  mensagem: z.string().nullable(),
  comodato: z.boolean(),
  ativo: z.boolean(),

  // 2ª via de DANFE (ver docs/planos/segunda-via-danfe-boleto.md).
  // "autorizada" | "cancelada" | "denegada", como veio do ERP.
  situacaoNfe: z.string().nullable(),
  protocoloNfe: z.string().nullable(),
  xmlRecebidoEm: z.string().datetime().nullable(),
  // O XML autorizado chegou e está em disco — é o que habilita DANFE e o
  // download do próprio XML. O nome do arquivo não sai da API: é detalhe do
  // servidor, e expor caminho de arquivo só dá superfície para adivinhação.
  temXml: z.boolean(),
  modalidadeFrete: z.string().nullable(),
  ...entregaFields,

  ...auditFieldsSchema.shape,
});
export type NotaSaida = z.infer<typeof notaSaidaSchema>;

export const notaSaidaQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  clienteId: z.string().uuid().optional(),
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  comodato: booleanQueryParam,
  tipo: z.string().trim().max(10).optional(),
  /**
   * `true` = só as devoluções de compra (tipo D, destinatário é fornecedor);
   * `false` = as demais. Ausente = todas.
   */
  devolucao: booleanQueryParam,
  ano: z.coerce.number().int().optional(),
  mes: z.coerce.number().int().min(1).max(12).optional(),
  /** Uma situação, ou `em_aberto` = com a transportadora e não entregue. */
  entrega: filtroEntregaSchema.optional(),
  /** `true` = só as que já têm o XML autorizado (Central de Notas, emitidas). */
  comXml: booleanQueryParam,
  emissaoDe: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD").optional(),
  emissaoAte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD").optional(),
});
export type NotaSaidaQuery = z.infer<typeof notaSaidaQuerySchema>;

/**
 * Central de Notas, "Emitidas pela empresa" (17/12/2026): as NF-e de saída e
 * as de entrada de formulário próprio (devolução de venda etc.) que têm o XML
 * na plataforma, numa lista só.
 */
export const centralEmitidasQuerySchema = paginationQuerySchema.extend({
  emissaoDe: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD").optional(),
  emissaoAte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD").optional(),
});
export type CentralEmitidasQuery = z.infer<typeof centralEmitidasQuerySchema>;

export type NotaEmitidaOrigem = "saida" | "entrada";

export interface NotaEmitida {
  id: string;
  /** De qual tabela veio: Nota de Saída ou Nota de Entrada (formulário próprio). */
  origem: NotaEmitidaOrigem;
  dtEmissao: string | null;
  numero: string;
  serie: string | null;
  chaveNfe: string | null;
  /** Tipo do ERP (N, D, C...). */
  tipo: string | null;
  situacaoNfe: string | null;
  vlrBruto: number;
  /** Só na saída: a situação da entrega. */
  entregaSituacao: z.infer<typeof situacaoEntregaSchema> | null;
  participante: {
    codigoErp: string | null;
    razaoSocial: string;
    nomeFantasia: string | null;
    fornecedor: boolean;
  } | null;
}

export const notaSaidaItemSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  notaSaidaId: z.string().uuid(),
  codigoErp: z.string().nullable(),
  clienteId: z.string().uuid().nullable(),
  vendedorId: z.string().uuid().nullable(),
  produtoId: z.string().uuid().nullable(),
  item: z.number().int().nullable(),
  dtEmissao: z.string().datetime().nullable(),
  ano: z.number().int().nullable(),
  mes: z.number().int().nullable(),
  cfop: z.string().nullable(),
  tipo: z.string().nullable(),
  quantidade: z.number(),
  vlrUnitario: z.number(),
  vlrTabela: z.number().nullable(),
  percDesconto: z.number().nullable(),
  vlrDesconto: z.number(),
  vlrTotal: z.number(),
  quantidadeDev: z.number().nullable(),
  vlrDev: z.number().nullable(),
  peso: z.number().nullable(),
  comodato: z.boolean(),
  ativo: z.boolean(),
  // Percentual de comissão apurado na linha (resultado da regra de desconto).
  // Nulo = ainda não apurado — o cálculo não existe por enquanto.
  percComissao: z.number().nullable().optional(),
  ...regraDescontoVinculoFields,
  ...auditFieldsSchema.shape,
});
export type NotaSaidaItem = z.infer<typeof notaSaidaItemSchema>;

export const NOTA_SAIDA_EXAMPLE: NotaSaida = {
  id: "9c0d1e2f-3a4b-4c5d-6e7f-8091a2b3c4d5",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  codigoErp: "000116067-1",
  clienteId: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  condicaoPagamentoId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  numero: "000116067",
  serie: "1",
  especieFiscal: "SPED",
  tipo: "N",
  dtEmissao: "2026-06-30T00:00:00.000Z",
  ano: 2026,
  mes: 6,
  vlrBruto: 1260.5,
  vlrMercadoria: 1200,
  vlrItens: 1200,
  vlrDesconto: 0,
  vlrIcms: 204,
  vlrIpi: 0,
  vlrFrete: 60.5,
  vlrDevolucao: 0,
  chaveNfe: "50260600000000000191550010001160671000116060",
  dtNfe: "2026-06-30T00:00:00.000Z",
  mensagem: null,
  comodato: false,
  ativo: true,
  situacaoNfe: "autorizada",
  protocoloNfe: "150260000123456",
  xmlRecebidoEm: "2026-06-30T18:12:00.000Z",
  temXml: true,
  modalidadeFrete: "0",
  transportadoraNome: "TRANSPORTADORA EXEMPLO LTDA",
  transportadoraDocumento: "00000000000191",
  entregaSituacao: "entregue",
  entregueEm: "2026-07-02T15:19:00.000Z",
  rastreioEm: "2026-07-02T21:00:00.000Z",
  rastreioErro: null,
  createdAt: "2026-07-24T12:00:00.000Z",
  updatedAt: "2026-07-24T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const NOTA_SAIDA_ITEM_EXAMPLE: NotaSaidaItem = {
  id: "0d1e2f3a-4b5c-4d6e-7f80-91a2b3c4d5e6",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  notaSaidaId: "9c0d1e2f-3a4b-4c5d-6e7f-8091a2b3c4d5",
  codigoErp: "000116067-1-0001",
  clienteId: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  produtoId: "c1d2e3f4-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  item: 1,
  dtEmissao: "2026-06-30T00:00:00.000Z",
  ano: 2026,
  mes: 6,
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
  createdAt: "2026-07-24T12:00:00.000Z",
  updatedAt: "2026-07-24T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};
