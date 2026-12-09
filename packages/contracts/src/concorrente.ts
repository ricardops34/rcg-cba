import { z } from "zod";
import { auditFieldsSchema, booleanQueryParam, paginationQuerySchema, parcial } from "./common";

/**
 * Concorrente que atende clientes da empresa (Gerencial > Concorrentes,
 * 2026-12-09 — docs/planos/2026-12-09-concorrentes-contatos-vendedor.md).
 * No cliente: "Atendido por concorrente" + qual. Da plataforma: não vai ao ERP.
 */

export const concorrenteSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  nome: z.string(),
  cnpj: z.string().nullable(),
  observacao: z.string().nullable(),
  ativo: z.boolean(),
  /** Clientes marcados com este concorrente (só na listagem). */
  totalClientes: z.number().int().optional(),
  ...auditFieldsSchema.shape,
});
export type Concorrente = z.infer<typeof concorrenteSchema>;

export const concorrenteCreateSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome").max(120).describe("Nome do concorrente"),
  cnpj: z.string().trim().max(20).nullish().describe("CNPJ, se souber"),
  observacao: z.string().trim().max(1000).nullish(),
  ativo: z.boolean().default(true),
});
export type ConcorrenteCreate = z.infer<typeof concorrenteCreateSchema>;

export const concorrenteUpdateSchema = parcial(concorrenteCreateSchema);
export type ConcorrenteUpdate = z.infer<typeof concorrenteUpdateSchema>;

/** Cadastro na hora, de dentro do cliente: só o nome. */
export const concorrenteRapidoSchema = z.object({
  nome: concorrenteCreateSchema.shape.nome,
});
export type ConcorrenteRapido = z.infer<typeof concorrenteRapidoSchema>;

export const concorrenteQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam.optional(),
});
export type ConcorrenteQuery = z.infer<typeof concorrenteQuerySchema>;

/** Opção do seletor no cliente. */
export const concorrenteOpcaoSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
});
export type ConcorrenteOpcao = z.infer<typeof concorrenteOpcaoSchema>;
