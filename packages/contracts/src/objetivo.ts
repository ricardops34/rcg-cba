import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import { auditFieldsSchema, booleanQueryParam, paginationQuerySchema, parcial } from "./common";

// Linha de meta por categoria — input de create/update (o server substitui o
// conjunto inteiro de linhas a cada save, sem endpoint por linha).
export const objetivoVendedorCategoriaLinhaSchema = z.object({
  categoriaId: z.string().uuid(),
  valor: z.coerce.number().min(0),
});
export type ObjetivoVendedorCategoriaLinha = z.infer<typeof objetivoVendedorCategoriaLinhaSchema>;

export const objetivoVendedorMesCreateSchema = z.object({
  vendedorId: z.string().uuid(),
  mes: z.coerce.number().int().min(1).max(12),
  ano: z.coerce.number().int().min(2000).max(2100),
  valor: z.coerce.number().min(0).default(0),
  numeroCliente: z.coerce.number().min(0).nullable().optional(),
  novoCliente: z.coerce.number().min(0).nullable().optional(),
  tipo: z.string().trim().max(1).optional().or(z.literal("")),
  ativo: z.boolean().default(true),
  categorias: z.array(objetivoVendedorCategoriaLinhaSchema).default([]),
});
export type ObjetivoVendedorMesCreate = z.infer<typeof objetivoVendedorMesCreateSchema>;

export const objetivoVendedorMesUpdateSchema = parcial(objetivoVendedorMesCreateSchema);
export type ObjetivoVendedorMesUpdate = z.infer<typeof objetivoVendedorMesUpdateSchema>;

// Linha de meta por categoria — leitura, com a categoria embutida (evita um
// segundo fetch no form/tabela).
export const objetivoVendedorCategoriaSchema = z.object({
  id: z.string().uuid(),
  categoriaId: z.string().uuid(),
  valor: z.number(),
  categoria: z.object({
    codigoErp: z.string(),
    descricao: z.string(),
  }),
});
export type ObjetivoVendedorCategoria = z.infer<typeof objetivoVendedorCategoriaSchema>;

// ------------------------------------------------------------------
// Origem do objetivo (quem calculou, como e com quais parâmetros)
// ------------------------------------------------------------------
export const OBJETIVO_ORIGENS = [
  "manual",
  "copia",
  "realizado",
  "automatico",
  "integracao",
] as const;
export type ObjetivoOrigem = (typeof OBJETIVO_ORIGENS)[number];

/**
 * Parâmetros do cálculo, gravados na criação e nunca alterados. Os campos
 * dependem da origem: cópia e automático trazem o período de origem e o
 * reajuste; realizado traz o período base, o modo e o incremento.
 */
export const objetivoOrigemParametrosSchema = z.object({
  mesOrigem: z.number().int().describe("Mês copiado, ou mês base do realizado"),
  anoOrigem: z.number().int(),
  percentual: z.number().describe("Reajuste da cópia ou incremento sobre o realizado"),
  modo: z.enum(["geral", "categoria"]).optional().describe("Só no cálculo pelo realizado"),
  valorOrigem: z.number().describe("Meta copiada, ou realizado do vendedor no período base"),
  valorCalculado: z.number().describe("Meta gravada na criação, antes de qualquer edição"),
});
export type ObjetivoOrigemParametros = z.infer<typeof objetivoOrigemParametrosSchema>;

export const objetivoVendedorMesSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  vendedorId: z.string().uuid(),
  mes: z.number().int(),
  ano: z.number().int(),
  valor: z.number(),
  numeroCliente: z.number().nullable(),
  novoCliente: z.number().nullable(),
  tipo: z.string().nullable(),
  ativo: z.boolean(),
  vendedor: z.object({
    id: z.string().uuid(),
    nome: z.string(),
    nomeReduzido: z.string().nullable(),
  }),
  categorias: z.array(objetivoVendedorCategoriaSchema),
  // Texto livre na leitura: registro antigo tem nulo.
  origem: z.enum(OBJETIVO_ORIGENS).nullable(),
  origemParametros: objetivoOrigemParametrosSchema.nullable(),
  criadoPorNome: z.string().nullable().describe("Quem criou; nulo quando não foi um usuário"),
  alteradoPorNome: z
    .string()
    .nullable()
    .describe("Quem fez a última alteração depois da criação; nulo se nunca foi alterado"),
  alteradoEm: z.string().nullable().describe("Última alteração depois da criação"),
  ...auditFieldsSchema.shape,
});
export type ObjetivoVendedorMes = z.infer<typeof objetivoVendedorMesSchema>;

export const objetivoVendedorMesQuerySchema = paginationQuerySchema.extend({
  ano: z.coerce.number().int().optional(),
  mes: z.coerce.number().int().min(1).max(12).optional(),
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  ativo: booleanQueryParam,
  origem: z.enum(OBJETIVO_ORIGENS).optional().describe("Como o objetivo foi criado"),
});
export type ObjetivoVendedorMesQuery = z.infer<typeof objetivoVendedorMesQuerySchema>;

export const OBJETIVO_VENDEDOR_MES_EXAMPLE: ObjetivoVendedorMes = {
  id: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  mes: 7,
  ano: 2026,
  valor: 85600,
  numeroCliente: 85,
  novoCliente: null,
  tipo: null,
  ativo: true,
  vendedor: { id: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10", nome: "CARLOS SILVA", nomeReduzido: "CARLOS" },
  categorias: [
    {
      id: "c1d2e3f4-5a6b-4708-9a0b-1c2d3e4f5a6c",
      categoriaId: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4",
      valor: 13805.34,
      categoria: { codigoErp: "02", descricao: "COZINHA" },
    },
  ],
  origem: "copia",
  origemParametros: {
    mesOrigem: 6,
    anoOrigem: 2026,
    percentual: 7,
    valorOrigem: 80000,
    valorCalculado: 85600,
  },
  criadoPorNome: "MARIA SOUZA",
  alteradoPorNome: null,
  alteradoEm: null,
  createdAt: "2026-07-24T12:00:00.000Z",
  updatedAt: "2026-07-24T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const OBJETIVO_VENDEDOR_MES_CREATE_EXAMPLE: ObjetivoVendedorMesCreate = {
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  mes: 7,
  ano: 2026,
  valor: 85600,
  numeroCliente: 85,
  novoCliente: null,
  tipo: "",
  ativo: true,
  categorias: [{ categoriaId: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4", valor: 13805.34 }],
};

// ------------------------------------------------------------------
// Cópia de período
// ------------------------------------------------------------------
// Replica os objetivos de um mês/ano para outro, aplicando um percentual de
// reajuste (positivo) ou redução (negativo) sobre os valores em R$ — meta do
// mês e linhas por categoria, na mesma proporção. Metas de quantidade (nº de
// clientes, novos clientes) são copiadas como estão: reajustar geraria
// fração de cliente.

export const objetivoCopiarPeriodoSchema = z
  .object({
    mesOrigem: z.coerce.number().int().min(1).max(12),
    anoOrigem: z.coerce.number().int().min(2000).max(2100),
    mesDestino: z.coerce.number().int().min(1).max(12),
    anoDestino: z.coerce.number().int().min(2000).max(2100),
    percReajuste: z.coerce
      .number()
      .min(-100, "A redução não pode passar de 100%")
      .max(1000)
      .default(0)
      .describe("Percentual aplicado sobre os valores copiados; negativo reduz"),
  })
  .refine(
    (v) => v.mesOrigem !== v.mesDestino || v.anoOrigem !== v.anoDestino,
    { message: "O período de destino deve ser diferente da origem", path: ["mesDestino"] },
  );
export type ObjetivoCopiarPeriodo = z.infer<typeof objetivoCopiarPeriodoSchema>;

export const objetivoCopiarPeriodoResultadoSchema = z.object({
  copiados: z.number().int().describe("Objetivos criados no período de destino"),
  // Vendedor que já tinha objetivo no destino é preservado, nunca sobrescrito.
  pulados: z.number().int().describe("Vendedores que já tinham objetivo no destino"),
  vendedoresPulados: z.array(z.string()).describe("Nomes dos vendedores pulados"),
});
export type ObjetivoCopiarPeriodoResultado = z.infer<typeof objetivoCopiarPeriodoResultadoSchema>;

export const OBJETIVO_COPIAR_PERIODO_EXAMPLE: ObjetivoCopiarPeriodo = {
  mesOrigem: 7,
  anoOrigem: 2026,
  mesDestino: 8,
  anoDestino: 2026,
  percReajuste: 8,
};

// ------------------------------------------------------------------
// Exclusão em lote (correção de lançamentos errados)
// ------------------------------------------------------------------
export const objetivoExcluirLoteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Selecione ao menos um objetivo").max(500),
});
export type ObjetivoExcluirLote = z.infer<typeof objetivoExcluirLoteSchema>;

export const objetivoExcluirLoteResultadoSchema = z.object({
  excluidos: z.number().int(),
  ignorados: z.number().int().describe("Já excluídos ou fora do seu escopo"),
});
export type ObjetivoExcluirLoteResultado = z.infer<typeof objetivoExcluirLoteResultadoSchema>;

// ------------------------------------------------------------------
// Geração de objetivos a partir do realizado
// ------------------------------------------------------------------
// Propõe a meta de um mês a partir do que cada vendedor **vendeu** num período
// anterior (mesma base das Consultas), acrescida de um percentual. Dois modos:
// "geral" grava só o valor do mês; "categoria" grava também uma linha por
// categoria, cada uma com o realizado da categoria + o percentual. Com
// `simular` nada é gravado — a tela mostra a proposta antes de confirmar.

export const OBJETIVO_GERAR_MODOS = ["geral", "categoria"] as const;

export const objetivoGerarSchema = z
  .object({
    mesBase: z.coerce.number().int().min(1).max(12),
    anoBase: z.coerce.number().int().min(2000).max(2100),
    mesDestino: z.coerce.number().int().min(1).max(12),
    anoDestino: z.coerce.number().int().min(2000).max(2100),
    modo: z.enum(OBJETIVO_GERAR_MODOS).default("geral"),
    percIncremento: z.coerce
      .number()
      .min(-100, "A redução não pode passar de 100%")
      .max(1000)
      .default(0)
      .describe("Percentual somado ao realizado do período base; negativo reduz"),
    simular: z.boolean().default(false).describe("Só calcula a proposta, sem gravar"),
  })
  .refine((v) => v.mesBase !== v.mesDestino || v.anoBase !== v.anoDestino, {
    message: "O período de destino deve ser diferente do período base",
    path: ["mesDestino"],
  });
export type ObjetivoGerar = z.infer<typeof objetivoGerarSchema>;

export const objetivoGerarLinhaSchema = z.object({
  vendedorId: z.string().uuid(),
  nome: z.string(),
  realizadoBase: z.number().describe("Vendido pelo vendedor no período base (líquido)"),
  valor: z.number().describe("Meta proposta para o mês de destino"),
  jaExiste: z.boolean().describe("Já tem objetivo no destino — é pulado, nunca sobrescrito"),
  categorias: z.array(
    z.object({
      categoriaId: z.string().uuid(),
      codigoErp: z.string(),
      descricao: z.string(),
      valor: z.number(),
    }),
  ),
});
export type ObjetivoGerarLinha = z.infer<typeof objetivoGerarLinhaSchema>;

export const objetivoGerarResultadoSchema = z.object({
  simulado: z.boolean(),
  gerados: z.number().int().describe("Objetivos criados (0 numa simulação)"),
  pulados: z.number().int().describe("Vendedores que já tinham objetivo no destino"),
  totalBase: z.number().describe("Soma do realizado dos vendedores considerados"),
  totalProposto: z.number().describe("Soma das metas propostas, sem os pulados"),
  linhas: z.array(objetivoGerarLinhaSchema),
});
export type ObjetivoGerarResultado = z.infer<typeof objetivoGerarResultadoSchema>;
