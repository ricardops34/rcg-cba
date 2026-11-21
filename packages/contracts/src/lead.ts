import { z } from "zod";
import { paginationQuerySchema } from "./common";

/**
 * Lead: alguém que procurou a empresa e ainda não é cliente.
 *
 * **Não é `Oportunidade`.** Aquela exige cliente e vendedor — é o funil de quem
 * já é cliente e já tem dono. O lead é anterior aos dois, e vive numa tabela
 * própria até alguém decidir o que fazer com ele.
 *
 * Quem capta é a IA do número institucional; quem distribui é a supervisão.
 */

export const leadSituacaoSchema = z.enum([
  "novo",
  "em_atendimento",
  "convertido",
  "descartado",
]);
export type LeadSituacao = z.infer<typeof leadSituacaoSchema>;

export const LEAD_SITUACAO_LABEL: Record<LeadSituacao, string> = {
  novo: "Novo",
  em_atendimento: "Em atendimento",
  convertido: "Convertido",
  descartado: "Descartado",
};

/**
 * De onde o lead veio: a IA do WhatsApp, a coleta na base da Receita
 * (prospecção) ou cadastro manual.
 */
export const leadOrigemSchema = z.enum(["whatsapp", "receita", "manual"]);
export type LeadOrigem = z.infer<typeof leadOrigemSchema>;

export const LEAD_ORIGEM_LABEL: Record<LeadOrigem, string> = {
  whatsapp: "WhatsApp",
  receita: "Receita",
  manual: "Manual",
};

export const leadTemperaturaSchema = z.enum(["quente", "morno", "frio"]);
export type LeadTemperatura = z.infer<typeof leadTemperaturaSchema>;

export const LEAD_TEMPERATURA_LABEL: Record<LeadTemperatura, string> = {
  quente: "Quente",
  morno: "Morno",
  frio: "Frio",
};

export const leadSchema = z.object({
  id: z.string().uuid(),
  /**
   * Nome, empresa e documento são **o que a pessoa disse** na conversa — nada
   * aqui é verificado contra cadastro nenhum.
   */
  nome: z.string().nullable(),
  empresaInformada: z.string().nullable(),
  documento: z.string().nullable(),
  origem: leadOrigemSchema,
  /**
   * WhatsApp: de onde veio, o único dado que não depende do que a pessoa diz.
   * Receita: o primeiro telefone da empresa, quando há.
   */
  telefone: z.string().nullable(),
  /** O que procura (IA). Vazio no lead da Receita. */
  interesse: z.string().nullable(),
  /** Dados da empresa, vindos da Receita. `cnpj` só com dígitos. */
  cnpj: z.string().nullable(),
  razaoSocial: z.string().nullable(),
  nomeFantasia: z.string().nullable(),
  situacaoCadastral: z.string().nullable(),
  dataAbertura: z.string().nullable(),
  naturezaJuridica: z.string().nullable(),
  porte: z.string().nullable(),
  capitalSocial: z.number().nullable(),
  email: z.string().nullable(),
  telefone2: z.string().nullable(),
  /** CNAE principal (código e descrição), quando veio da Receita. */
  cnaePrincipal: z.object({ codigo: z.string(), descricao: z.string().nullable() }).nullable(),
  coletadoEm: z.string().datetime().nullable(),
  /** Cliente com o mesmo CNPJ, depois da conversão. */
  clienteId: z.string().uuid().nullable(),
  convertidoEm: z.string().datetime().nullable(),
  temperatura: leadTemperaturaSchema,
  /** Por que a IA classificou assim — para quem recebe poder discordar. */
  motivoClassificacao: z.string().nullable(),
  situacao: leadSituacaoSchema,
  vendedorId: z.string().uuid().nullable(),
  vendedorNome: z.string().nullable(),
  /** Quando o vendedor dono **pegou** o lead ("Assumir"); nulo até lá. */
  assumidoEm: z.string().datetime().nullable(),
  /** Primeira atividade, conversa ou orçamento depois de ter dono. */
  primeiroAtendimentoEm: z.string().datetime().nullable(),
  /** Optante pelo MEI na Receita; nulo quando não se sabe. */
  mei: z.boolean().nullable(),
  /** Coordenada do bairro/cidade (sem rua), não do imóvel. */
  coordenadaAproximada: z.boolean(),
  /** Conversa de WhatsApp que o originou, para abrir o histórico. */
  conversaId: z.string().uuid().nullable(),
  observacao: z.string().nullable(),
  /** Endereço informado por quem atende; as coordenadas vêm do Google. */
  endereco: z.string().nullable(),
  bairro: z.string().nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
  cep: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  createdAt: z.string().datetime(),
});
export type Lead = z.infer<typeof leadSchema>;

/** Histórico do lead (`lead_eventos`). */
export const leadEventoTipoSchema = z.enum([
  "coletado",
  "distribuido",
  "devolvido",
  "assumido",
  "primeiro_atendimento",
  "dados_completados",
  "cnpj_vinculado",
  "atividade",
  "whatsapp",
  "orcamento",
  "convertido",
  "descartado",
  "reaberto",
]);
export type LeadEventoTipo = z.infer<typeof leadEventoTipoSchema>;
export const LEAD_EVENTO_LABEL: Record<LeadEventoTipo, string> = {
  coletado: "Coletado",
  distribuido: "Distribuído",
  devolvido: "Devolvido à fila",
  assumido: "Assumido",
  primeiro_atendimento: "Primeiro atendimento",
  dados_completados: "Dados completados",
  cnpj_vinculado: "CNPJ vinculado",
  atividade: "Atividade",
  whatsapp: "WhatsApp",
  orcamento: "Orçamento",
  convertido: "Convertido",
  descartado: "Descartado",
  reaberto: "Reaberto",
};
export interface LeadEvento {
  id: string;
  tipo: LeadEventoTipo;
  descricao: string | null;
  usuarioNome: string | null;
  createdAt: string;
}

/**
 * Filtros comuns à tela de Leads e ao Mapa de Leads (pedido de 21/11/2026).
 * CNAE e município aceitam vários, separados por vírgula; CNAE casa pelo
 * começo do código (subclasse inteira, ou classe/grupo).
 */
const leadFiltrosComuns = {
  /** Um vendedor, ou "fila" para os sem dono. */
  vendedorId: z.union([z.string().uuid(), z.literal("fila")]).optional(),
  mei: z.enum(["sim", "nao"]).optional(),
  assumido: z.enum(["sim", "nao"]).optional(),
  uf: z.string().trim().toUpperCase().length(2).optional(),
  /** Municípios, separados por vírgula (nome como no lead). */
  municipio: z.string().trim().max(2000).optional(),
  /** CNAEs do principal, separados por vírgula: 7 dígitos ou o começo. */
  cnae: z
    .string()
    .trim()
    .regex(/^\d{2,7}(,\d{2,7})*$/, "CNAE com 2 a 7 dígitos, separados por vírgula")
    .optional(),
};

export const leadQuerySchema = paginationQuerySchema.extend({
  situacao: leadSituacaoSchema.optional(),
  temperatura: leadTemperaturaSchema.optional(),
  origem: leadOrigemSchema.optional(),
  ...leadFiltrosComuns,
});
export type LeadQuery = z.infer<typeof leadQuerySchema>;

export const leadAtualizarSchema = z.object({
  situacao: leadSituacaoSchema.optional(),
  /**
   * Vendedor a quem entregar. `null` devolve o lead à fila da supervisão —
   * é como se corrige um direcionamento errado sem perder o registro.
   */
  vendedorId: z.string().uuid().nullable().optional(),
  observacao: z.string().trim().max(2000).nullable().optional(),
  /** Por que descartou (ou reabriu): vai para o histórico do lead. */
  motivo: z.string().trim().max(500).optional(),
  /**
   * CNPJ da empresa do lead (com ou sem pontuação). Ao gravar, a plataforma
   * busca a empresa na base da Receita e preenche os dados dela; se o CNPJ já
   * é de um cliente, o lead é ligado a ele (convertido).
   */
  cnpj: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || v.length === 14, "CNPJ com 14 dígitos")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  endereco: z.string().trim().max(200).nullable().optional(),
  bairro: z.string().trim().max(100).nullable().optional(),
  municipio: z.string().trim().max(100).nullable().optional(),
  uf: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "UF com 2 letras")
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
  cep: z.string().trim().max(9).nullable().optional(),
  /**
   * Digitadas na tela valem; vazias, o Google preenche ao salvar o endereço
   * (com a geolocalização habilitada).
   */
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});
export type LeadAtualizar = z.infer<typeof leadAtualizarSchema>;

export const LEAD_EXAMPLE: Lead = {
  id: "5d2a1f7c-9b3e-4a81-8c02-1e4f5a6b7c8d",
  nome: "Marcos",
  empresaInformada: "Padaria Estrela",
  documento: null,
  origem: "whatsapp",
  telefone: "5567999887766",
  interesse: "Quer preço de refrigerante em caixa para revenda",
  cnpj: null,
  razaoSocial: null,
  nomeFantasia: null,
  situacaoCadastral: null,
  dataAbertura: null,
  naturezaJuridica: null,
  porte: null,
  capitalSocial: null,
  email: null,
  telefone2: null,
  cnaePrincipal: null,
  coletadoEm: null,
  clienteId: null,
  convertidoEm: null,
  temperatura: "quente",
  motivoClassificacao: "Disse que quer fechar esta semana e citou volume.",
  situacao: "novo",
  vendedorId: null,
  vendedorNome: null,
  assumidoEm: null,
  primeiroAtendimentoEm: null,
  mei: null,
  coordenadaAproximada: false,
  conversaId: "9b8c7d6e-5f40-4312-a1b2-c3d4e5f60718",
  observacao: null,
  endereco: null,
  bairro: null,
  municipio: "CAMPO GRANDE",
  uf: "MS",
  cep: null,
  latitude: null,
  longitude: null,
  createdAt: "2026-09-05T13:20:00.000Z",
};

/** O que o usuário pode fazer com leads (GET /leads/contexto). */
export interface LeadContexto {
  /** Supervisão: vê a fila, distribui e gera leads. */
  distribui: boolean;
  /** Vendedor do usuário, para "Assumir" o lead que recebeu. */
  vendedorId: string | null;
}

/** Filtros do Mapa de Leads (GET /leads/mapa). */
export const leadMapaQuerySchema = z.object({
  /** Vazio = abertos (novo e em atendimento). */
  situacao: leadSituacaoSchema.optional(),
  origem: leadOrigemSchema.optional(),
  temperatura: leadTemperaturaSchema.optional(),
  ...leadFiltrosComuns,
});
export type LeadMapaQuery = z.infer<typeof leadMapaQuerySchema>;

export interface LeadMapa {
  id: string;
  titulo: string;
  telefone: string | null;
  vendedorId: string | null;
  vendedorNome: string | null;
  assumidoEm: string | null;
  primeiroAtendimentoEm: string | null;
  situacao: LeadSituacao;
  temperatura: LeadTemperatura;
  origem: LeadOrigem;
  latitude: number;
  longitude: number;
  /** Coordenada do bairro/cidade (sem rua), não do imóvel. */
  aproximada: boolean;
  bairro: string | null;
  municipio: string | null;
  uf: string | null;
  cnae: string | null;
  mei: boolean | null;
  porte: string | null;
}

export interface LeadMapaResultado {
  leads: LeadMapa[];
  /** Do mesmo filtro, sem coordenada (não aparecem no mapa). */
  semCoordenada: number;
  /** Mais leads que o limite: o mapa mostra só os primeiros. */
  limitado: boolean;
}

/** Distribuição em lote (área selecionada no mapa). Só a supervisão. */
export const leadDistribuirSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(2000),
  /** `null` devolve à fila. */
  vendedorId: z.string().uuid().nullable(),
});
export type LeadDistribuir = z.infer<typeof leadDistribuirSchema>;

/** Ficha da empresa do lead, montada do retorno da Receita (GET /leads/:id/receita). */
export interface LeadReceita {
  cnpj: string;
  razaoSocial: string | null;
  nomeFantasia: string | null;
  /** "MATRIZ" ou "FILIAL". */
  matrizFilial: string | null;
  situacao: string | null;
  dataSituacao: string | null;
  motivoSituacao: string | null;
  abertura: string | null;
  naturezaJuridica: string | null;
  porte: string | null;
  capitalSocial: number | null;
  mei: boolean | null;
  dataOpcaoMei: string | null;
  simples: boolean | null;
  dataOpcaoSimples: string | null;
  dataExclusaoSimples: string | null;
  /** Regime declarado por ano (ex.: 2024 · LUCRO PRESUMIDO). */
  regimeTributario: { ano: number; forma: string }[];
  telefones: string[];
  email: string | null;
  endereco: string | null;
  cnaes: { codigo: string; descricao: string | null; principal: boolean }[];
  /** Quadro societário; o CPF já vem mascarado pela Receita. */
  socios: {
    nome: string;
    qualificacao: string | null;
    dataEntrada: string | null;
    faixaEtaria: string | null;
    documento: string | null;
  }[];
}

/** Opções dos filtros de CNAE e município, dos leads que o usuário vê (GET /leads/filtros). */
export interface LeadFiltrosOpcoes {
  cnaes: { codigo: string; descricao: string | null; total: number }[];
  municipios: { municipio: string; uf: string | null; total: number }[];
}
