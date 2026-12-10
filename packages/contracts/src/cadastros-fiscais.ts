import { z } from "zod";
import { auditFieldsSchema, booleanQueryParam, paginationQuerySchema } from "./common";

// Cadastros fiscais da Central de Notas (docs/planos/2026-12-10-central-de-notas.md).
// Espelhos read-only do ERP: sem create/update na tela — entram e saem só por
// /integracao/tes, /integracao/naturezas e /integracao/centros-custo.

export const tesSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  chave: z.string().nullable(),
  codigoErp: z.string().nullable(),
  tipo: z.string(),
  descricao: z.string(),
  cfop: z.string().nullable(),
  finalidade: z.string().nullable(),
  calculaIcms: z.boolean().nullable(),
  calculaIpi: z.boolean().nullable(),
  creditaIcms: z.boolean().nullable(),
  creditaIpi: z.boolean().nullable(),
  geraDuplicata: z.boolean().nullable(),
  atualizaEstoque: z.boolean().nullable(),
  poderTerceiros: z.string().nullable(),
  ativo: z.boolean(),
  ...auditFieldsSchema.shape,
});
export type Tes = z.infer<typeof tesSchema>;

export const tesQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  tipo: z.enum(["E", "S"]).optional(),
});
export type TesQuery = z.infer<typeof tesQuerySchema>;

export const naturezaSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  chave: z.string().nullable(),
  codigoErp: z.string().nullable(),
  descricao: z.string(),
  tipo: z.string().nullable(),
  ativo: z.boolean(),
  ...auditFieldsSchema.shape,
});
export type Natureza = z.infer<typeof naturezaSchema>;

export const centroCustoSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  chave: z.string().nullable(),
  codigoErp: z.string().nullable(),
  descricao: z.string(),
  classe: z.string().nullable(),
  ativo: z.boolean(),
  ...auditFieldsSchema.shape,
});
export type CentroCusto = z.infer<typeof centroCustoSchema>;

/** Consulta de natureza e centro de custo: paginada, com filtro de ativo. */
export const cadastroFiscalQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
});
export type CadastroFiscalQuery = z.infer<typeof cadastroFiscalQuerySchema>;
