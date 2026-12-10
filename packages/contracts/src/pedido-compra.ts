import { z } from "zod";
import { booleanQueryParam, paginationQuerySchema } from "./common";

// Pedido de compra (SC7) na tela — Central de Notas, fase 1c. Espelho
// read-only do ERP; entra e sai por /integracao/pedidos-compra.

export const pedidoCompraSituacaoSchema = z.enum(["aberto", "parcial", "atendido"]);
export type PedidoCompraSituacao = z.infer<typeof pedidoCompraSituacaoSchema>;

export const pedidoCompraItemSchema = z.object({
  id: z.string().uuid(),
  item: z.string().nullable(),
  produto: z
    .object({
      id: z.string().uuid(),
      codigoErp: z.string().nullable(),
      descricao: z.string(),
      unidade: z.string().nullable(),
    })
    .nullable(),
  armazem: z.object({ codigoErp: z.string().nullable(), descricao: z.string() }).nullable(),
  centroCusto: z.object({ codigoErp: z.string().nullable(), descricao: z.string() }).nullable(),
  quantidade: z.number(),
  quantidadeEntregue: z.number(),
  saldo: z.number(),
  precoUnitario: z.number(),
  vlrTotal: z.number(),
  dtEntrega: z.string().nullable(),
  residuo: z.boolean(),
  encerrado: z.boolean(),
});
export type PedidoCompraItem = z.infer<typeof pedidoCompraItemSchema>;

export const pedidoCompraSchema = z.object({
  id: z.string().uuid(),
  chave: z.string().nullable(),
  numero: z.string(),
  fornecedor: z
    .object({
      id: z.string().uuid(),
      codigoErp: z.string().nullable(),
      razaoSocial: z.string(),
    })
    .nullable(),
  condicaoPagamento: z.object({ codigoErp: z.string().nullable(), descricao: z.string() }).nullable(),
  dtEmissao: z.string().nullable(),
  liberado: z.boolean().nullable(),
  vlrTotal: z.number(),
  situacao: pedidoCompraSituacaoSchema,
  observacao: z.string().nullable(),
  ativo: z.boolean(),
  /** Só no detalhe. */
  itens: z.array(pedidoCompraItemSchema).optional(),
});
export type PedidoCompra = z.infer<typeof pedidoCompraSchema>;

export const pedidoCompraQuerySchema = paginationQuerySchema.extend({
  fornecedorId: z.string().uuid().optional(),
  situacao: pedidoCompraSituacaoSchema.optional(),
  ativo: booleanQueryParam,
});
export type PedidoCompraQuery = z.infer<typeof pedidoCompraQuerySchema>;
