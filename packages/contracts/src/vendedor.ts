import { z } from "zod";
import {
  auditFieldsSchema,
  booleanQueryParam,
  paginationQuerySchema,
  parcial,
  dataCoagida,
} from "./common";

const opt = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

/**
 * Papel do vendedor na hierarquia comercial — um só por cadastro (antes eram
 * três booleanos independentes, que aceitavam combinações sem sentido).
 * Define o alcance no escopo: gerente vê o time todo, supervisor vê os
 * vendedores abaixo dele, vendedor vê a própria carteira.
 */
/**
 * O papel do cadastro na hierarquia comercial.
 *
 * Dois valores, e não um por degrau: o **nível** vem da cadeia `superiorId`,
 * que não tem teto. `vendedor` atende cliente e tem carteira; `superior`
 * responde por outros e aparece como agrupador no Dashboard Gerencial.
 */
export const tipoVendedorSchema = z.enum(["vendedor", "superior"]);
export type TipoVendedor = z.infer<typeof tipoVendedorSchema>;

export const TIPO_VENDEDOR_LABEL: Record<TipoVendedor, string> = {
  vendedor: "Vendedor",
  superior: "Superior",
};

/**
 * Como o vendedor se liga à empresa. `sistema` são os cadastros que não são
 * pessoas de venda (ESCRITORIO, E-COMMERCE, balcão), mantidos porque o ERP
 * credita nota a eles.
 */
export const vinculoVendedorSchema = z.enum(["clt", "representante", "sistema"]);
export type VinculoVendedor = z.infer<typeof vinculoVendedorSchema>;

export const VINCULO_VENDEDOR_LABEL: Record<VinculoVendedor, string> = {
  clt: "CLT",
  representante: "Representante",
  sistema: "Sistema",
};

export const vendedorCreateSchema = z.object({
  codigoErp: opt(30),
  nome: z.string().trim().min(1, "Informe o nome").max(100),
  nomeReduzido: opt(50),
  telefone: opt(15),
  email: z.string().trim().max(100).email("E-mail inválido").optional().or(z.literal("")),
  dataNascimento: dataCoagida().nullable().optional(),
  usuarioId: z.string().uuid().nullable().optional(),
  tipo: tipoVendedorSchema.default("vendedor"),
  vinculo: vinculoVendedorSchema.nullable().optional(),
  /** Aparece nas telas gerenciais (dashboard, objetivos). */
  usaDashboard: z.boolean().default(true),
  /**
   * Libera, só pra este vendedor, atender e usar as ferramentas do WhatsApp
   * (2ª via, XML, boleto, orçamento) para cliente de carteira alheia, e
   * vincular contato sem cliente a cliente de outro vendedor. Vale só dentro
   * do atendimento de WhatsApp.
   */
  atendeOutrasCarteiras: z.boolean().default(false),
  /** A quem este cadastro responde. Nulo no topo da hierarquia. */
  superiorId: z.string().uuid().nullable().optional(),
  // `desligado` é o controle de saída do vendedor e o que a tela mostra; o
  // servidor mantém `ativo` como espelho dele (desligado = não ativo), porque
  // `ativo` é o que os selects e filtros do sistema consultam.
  ativo: z.boolean().default(true),
  desligado: z.boolean().default(false),
});
export type VendedorCreate = z.infer<typeof vendedorCreateSchema>;

export const vendedorUpdateSchema = parcial(vendedorCreateSchema);
export type VendedorUpdate = z.infer<typeof vendedorUpdateSchema>;

export const vendedorSchema = vendedorCreateSchema.extend({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  // Tamanho da carteira, calculado na listagem: quantos clientes o vendedor
  // tem hoje, separando os ativos dos inativos. Ausente em respostas que não
  // são de listagem.
  clientesAtivos: z.number().int().optional(),
  clientesInativos: z.number().int().optional(),
  // Comissão do vendedor: leitura apenas — quem mantém é o ERP, pela API de
  // integração. Fora do create/update de propósito, como os campos de regra
  // de desconto.
  percComissao: z.number().nullable().optional(),
  ...auditFieldsSchema.shape,
});
export type Vendedor = z.infer<typeof vendedorSchema>;

// Filtros de listagem, além de busca/paginação/ordenação (paginationQuerySchema).
export const vendedorQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  tipo: tipoVendedorSchema.optional(),
  vinculo: vinculoVendedorSchema.optional(),
  usaDashboard: booleanQueryParam,
  desligado: booleanQueryParam,
  /** Filtra o time direto de alguém. */
  superiorId: z.string().uuid().optional(),
});
export type VendedorQuery = z.infer<typeof vendedorQuerySchema>;

export const VENDEDOR_EXAMPLE: Vendedor = {
  id: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  codigoErp: "000234",
  nome: "FABIANO OLIVEIRA",
  nomeReduzido: "FABIANO",
  telefone: "(67) 3354-9465",
  email: "vendedor@empresa.com.br",
  dataNascimento: null,
  usuarioId: null,
  tipo: "vendedor",
  vinculo: "clt",
  usaDashboard: true,
  atendeOutrasCarteiras: false,
  superiorId: null,
  ativo: true,
  desligado: false,
  clientesAtivos: 128,
  clientesInativos: 14,
  percComissao: null,
  createdAt: "2026-07-24T12:00:00.000Z",
  updatedAt: "2026-07-24T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const VENDEDOR_CREATE_EXAMPLE: VendedorCreate = {
  codigoErp: "000234",
  nome: "FABIANO OLIVEIRA",
  nomeReduzido: "FABIANO",
  telefone: "(67) 3354-9465",
  email: "",
  dataNascimento: null,
  usuarioId: null,
  tipo: "vendedor",
  vinculo: "clt",
  usaDashboard: true,
  atendeOutrasCarteiras: false,
  superiorId: null,
  ativo: true,
  desligado: false,
};
