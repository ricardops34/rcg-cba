import { z } from "zod";
import { booleanQueryParam, paginationQuerySchema } from "./common";

// Amarração de produtos da Central de Notas (docs/planos/2026-12-10-central-de-notas.md):
// SA5 (produto × fornecedor) e SA7 (produto × cliente). O ERP manda; a tela
// cria e altera, e a mudança fica pendente até o ERP gravar e confirmar.

export const amarracaoTipoSchema = z.enum(["fornecedor", "cliente"]);
export type AmarracaoTipo = z.infer<typeof amarracaoTipoSchema>;

export const amarracaoSituacaoErpSchema = z.enum(["sincronizada", "pendente", "erro"]);
export type AmarracaoSituacaoErp = z.infer<typeof amarracaoSituacaoErpSchema>;

const parceiroSchema = z.object({
  id: z.string().uuid(),
  codigoErp: z.string().nullable(),
  razaoSocial: z.string(),
  nomeFantasia: z.string().nullable(),
});

export const amarracaoProdutoSchema = z.object({
  id: z.string().uuid(),
  tipo: amarracaoTipoSchema,
  chave: z.string().nullable(),
  fornecedor: parceiroSchema.nullable(),
  cliente: parceiroSchema.nullable(),
  produto: z.object({
    id: z.string().uuid(),
    codigoErp: z.string().nullable(),
    descricao: z.string(),
    unidade: z.string().nullable(),
    segundaUnidade: z.string().nullable(),
  }),
  codigoParceiro: z.string(),
  descricaoParceiro: z.string().nullable(),
  unidadeNfe: z.enum(["1", "2"]).nullable(),
  ativo: z.boolean(),
  origem: z.enum(["erp", "plataforma"]),
  situacaoErp: amarracaoSituacaoErpSchema,
  erroErp: z.string().nullable(),
  alteradoEm: z.string(),
  enviadoEm: z.string().nullable(),
  updatedAt: z.string(),
});
export type AmarracaoProduto = z.infer<typeof amarracaoProdutoSchema>;

export const amarracaoProdutoQuerySchema = paginationQuerySchema.extend({
  tipo: amarracaoTipoSchema.optional(),
  fornecedorId: z.string().uuid().optional(),
  clienteId: z.string().uuid().optional(),
  produtoId: z.string().uuid().optional(),
  situacaoErp: amarracaoSituacaoErpSchema.optional(),
  ativo: booleanQueryParam,
});
export type AmarracaoProdutoQuery = z.infer<typeof amarracaoProdutoQuerySchema>;

const codigoParceiroSchema = z.string().trim().min(1, "Informe o código do parceiro").max(60);
const descricaoParceiroSchema = z.string().trim().max(250).nullable().optional();
const unidadeNfeSchema = z.enum(["1", "2"]).nullable().optional();

/**
 * Amarração nova, feita na tela. Fornecedor só com `tipo = fornecedor`,
 * cliente só com `tipo = cliente`; `unidadeNfe` só existe na SA5.
 */
export const amarracaoProdutoCreateSchema = z
  .object({
    tipo: amarracaoTipoSchema,
    fornecedorId: z.string().uuid().nullable().optional(),
    clienteId: z.string().uuid().nullable().optional(),
    produtoId: z.string().uuid({ message: "Escolha o produto" }),
    codigoParceiro: codigoParceiroSchema,
    descricaoParceiro: descricaoParceiroSchema,
    unidadeNfe: unidadeNfeSchema,
  })
  .refine((v) => (v.tipo === "fornecedor" ? !!v.fornecedorId && !v.clienteId : !!v.clienteId && !v.fornecedorId), {
    message: "Informe o fornecedor (SA5) ou o cliente (SA7), conforme o tipo",
    path: ["fornecedorId"],
  })
  .refine((v) => v.tipo === "fornecedor" || !v.unidadeNfe, {
    message: "Unidade da NF-e só vale para amarração com fornecedor",
    path: ["unidadeNfe"],
  });
export type AmarracaoProdutoCreate = z.infer<typeof amarracaoProdutoCreateSchema>;

/**
 * Alteração na tela: só o lado do parceiro. Trocar produto ou parceiro muda a
 * chave no ERP — isso é excluir lá e criar outra.
 */
export const amarracaoProdutoUpdateSchema = z.object({
  codigoParceiro: codigoParceiroSchema.optional(),
  descricaoParceiro: descricaoParceiroSchema,
  unidadeNfe: unidadeNfeSchema,
});
export type AmarracaoProdutoUpdate = z.infer<typeof amarracaoProdutoUpdateSchema>;
