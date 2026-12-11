import { z } from "zod";
import { paginationQuerySchema } from "./common";

// Central de Notas, fase 2 (docs/planos/2026-12-10-central-de-notas.md):
// documento fiscal eletrônico emitido contra a empresa — NF-e e CT-e.

export const documentoRecebidoModeloSchema = z.enum(["55", "57", "67"]);
export type DocumentoRecebidoModelo = z.infer<typeof documentoRecebidoModeloSchema>;

/**
 * Grupo do acompanhamento, derivado (não gravado):
 * - `nao_lancado`: autorizado e sem nota de entrada com a chave;
 * - `lancado`: a nota de entrada com a chave existe;
 * - `cancelado`: a SEFAZ cancelou ou denegou (com ou sem nota no ERP);
 * - `ignorado`: alguém marcou que não entra, com o motivo.
 * A divergência (XML × nota) entra na fase 3.
 */
export const documentoRecebidoGrupoSchema = z.enum(["nao_lancado", "lancado", "cancelado", "ignorado"]);
export type DocumentoRecebidoGrupo = z.infer<typeof documentoRecebidoGrupoSchema>;

export const documentoRecebidoOrigemSchema = z.enum(["upload", "erp", "sefaz"]);
export type DocumentoRecebidoOrigem = z.infer<typeof documentoRecebidoOrigemSchema>;

const participanteSchema = z
  .object({ id: z.string().uuid(), codigoErp: z.string().nullable(), nome: z.string() })
  .nullable();

export const documentoRecebidoItemSchema = z.object({
  id: z.string().uuid(),
  numeroItem: z.number().int(),
  codigo: z.string().nullable(),
  descricao: z.string().nullable(),
  ean: z.string().nullable(),
  ncm: z.string().nullable(),
  cfop: z.string().nullable(),
  cst: z.string().nullable(),
  unidade: z.string().nullable(),
  quantidade: z.number(),
  valorUnitario: z.number(),
  valorTotal: z.number(),
  valorDesconto: z.number(),
  valorIcms: z.number(),
  valorIcmsSt: z.number(),
  valorIpi: z.number(),
  pedidoNumero: z.string().nullable(),
  pedidoItem: z.string().nullable(),
  /** O nosso produto pela amarração (SA5/SA7) do participante; null = sem amarração. */
  produto: z
    .object({
      id: z.string().uuid(),
      codigoErp: z.string().nullable(),
      descricao: z.string(),
      unidade: z.string().nullable(),
    })
    .nullable(),
});
export type DocumentoRecebidoItem = z.infer<typeof documentoRecebidoItemSchema>;

/** Uma parte do CT-e (remetente, destinatário, expedidor, recebedor, tomador). */
export const documentoRecebidoParteSchema = z.object({
  papel: z.string(),
  documento: z.string().nullable(),
  nome: z.string().nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
});
export type DocumentoRecebidoParte = z.infer<typeof documentoRecebidoParteSchema>;

export const documentoRecebidoSchema = z.object({
  id: z.string().uuid(),
  chave: z.string(),
  modelo: documentoRecebidoModeloSchema,
  numero: z.string().nullable(),
  serie: z.string().nullable(),
  dtEmissao: z.string().nullable(),
  /** Dias desde a emissão — quanto mais velho e não lançado, mais grave. */
  idadeDias: z.number().int().nullable(),
  emitenteDocumento: z.string().nullable(),
  emitenteNome: z.string().nullable(),
  emitenteUf: z.string().nullable(),
  fornecedor: participanteSchema,
  cliente: participanteSchema,
  destinatarioDocumento: z.string().nullable(),
  destinatarioNome: z.string().nullable(),
  naturezaOperacao: z.string().nullable(),
  cfop: z.string().nullable(),
  valorTotal: z.number(),
  protocolo: z.string().nullable(),
  situacaoSefaz: z.enum(["autorizada", "cancelada", "denegada"]).nullable(),
  grupo: documentoRecebidoGrupoSchema,
  motivoIgnorado: z.string().nullable(),
  origem: documentoRecebidoOrigemSchema,
  temXml: z.boolean(),
  /** Sem XML: o motivo (ex.: o ERP não achou o arquivo). */
  motivoSemXml: z.string().nullable(),
  papelFrete: z.enum(["compra", "venda"]).nullable(),
  notaEntrada: z.object({ id: z.string().uuid(), numero: z.string(), serie: z.string().nullable() }).nullable(),
  createdAt: z.string(),
  /** Só no detalhe. */
  detalhe: z
    .object({
      valorProdutos: z.number(),
      valorDesconto: z.number(),
      valorFrete: z.number(),
      valorIcms: z.number(),
      valorIcmsSt: z.number(),
      valorIpi: z.number(),
      itens: z.array(documentoRecebidoItemSchema),
      /** CT-e: as partes e as NF-e transportadas. */
      partes: z.array(documentoRecebidoParteSchema),
      documentosReferenciados: z.array(z.string()),
      duplicatas: z.array(z.object({ numero: z.string().nullable(), vencimento: z.string().nullable(), valor: z.number() })),
      informacoesComplementares: z.string().nullable(),
    })
    .optional(),
});
export type DocumentoRecebido = z.infer<typeof documentoRecebidoSchema>;

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data no formato AAAA-MM-DD");

export const documentoRecebidoQuerySchema = paginationQuerySchema.extend({
  grupo: documentoRecebidoGrupoSchema.optional(),
  modelo: documentoRecebidoModeloSchema.optional(),
  fornecedorId: z.string().uuid().optional(),
  emissaoDe: dataIso.optional(),
  emissaoAte: dataIso.optional(),
});
export type DocumentoRecebidoQuery = z.infer<typeof documentoRecebidoQuerySchema>;

/** Contadores do topo: quantidade e valor por grupo, com os filtros de período/modelo/emitente. */
export const documentoRecebidoResumoSchema = z.object({
  grupos: z.array(z.object({ grupo: documentoRecebidoGrupoSchema, quantidade: z.number().int(), valor: z.number() })),
  /** Cancelado na SEFAZ e lançado no ERP: alerta (estornar). */
  canceladosLancados: z.number().int(),
});
export type DocumentoRecebidoResumo = z.infer<typeof documentoRecebidoResumoSchema>;

/** Resultado do envio de XML, um por arquivo. */
export const documentoRecebidoUploadResultadoSchema = z.object({
  arquivo: z.string(),
  situacao: z.enum(["incluido", "completado", "ja_existia", "recusado"]),
  mensagem: z.string(),
  documentoId: z.string().uuid().nullable(),
  chave: z.string().nullable(),
});
export type DocumentoRecebidoUploadResultado = z.infer<typeof documentoRecebidoUploadResultadoSchema>;

export const documentoRecebidoIgnorarSchema = z.object({
  motivo: z.string().trim().min(3, "Informe o motivo").max(500),
});
export type DocumentoRecebidoIgnorar = z.infer<typeof documentoRecebidoIgnorarSchema>;
