import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import { dataCoagida, paginationQuerySchema } from "./common";
import { tipoAtividadeSchema } from "./atividade";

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

/**
 * Etapa do trabalho enquanto o lead está aberto (docs/planos/2026-12-03-
 * trabalhar-o-lead.md). As padrão do HubSpot. Convertido e descartado
 * continuam em `situacao`.
 */
export const leadEtapaSchema = z.enum(["novo", "tentando_contato", "em_conversa", "qualificado"]);
export type LeadEtapa = z.infer<typeof leadEtapaSchema>;
/** Na ordem do Kanban. */
export const LEAD_ETAPAS = leadEtapaSchema.options;
export const LEAD_ETAPA_LABEL: Record<LeadEtapa, string> = {
  novo: "Novo",
  tentando_contato: "Tentando contato",
  em_conversa: "Em conversa",
  qualificado: "Qualificado",
};

/** "Registrar contato": por onde e no que deu. */
export const leadContatoCanalSchema = z.enum(["ligacao", "whatsapp", "email", "visita"]);
export type LeadContatoCanal = z.infer<typeof leadContatoCanalSchema>;
export const LEAD_CONTATO_CANAL_LABEL: Record<LeadContatoCanal, string> = {
  ligacao: "Ligação",
  whatsapp: "WhatsApp",
  email: "E-mail",
  visita: "Visita",
};
export const leadContatoResultadoSchema = z.enum([
  "falou_responsavel",
  "falou_outra_pessoa",
  "nao_atendeu",
  "caixa_postal",
  "numero_errado",
  "pediu_retorno",
]);
export type LeadContatoResultado = z.infer<typeof leadContatoResultadoSchema>;
export const LEAD_CONTATO_RESULTADO_LABEL: Record<LeadContatoResultado, string> = {
  falou_responsavel: "Falou com o responsável",
  falou_outra_pessoa: "Falou com outra pessoa",
  nao_atendeu: "Não atendeu",
  caixa_postal: "Caixa postal",
  numero_errado: "Número errado",
  pediu_retorno: "Pediu retorno",
};

/** Etiqueta livre dos leads (Fase 2, 03/12/2026). */
export const LEAD_ETIQUETA_CORES = ["slate", "red", "amber", "emerald", "sky", "violet", "pink"] as const;
export type LeadEtiquetaCor = (typeof LEAD_ETIQUETA_CORES)[number];
export interface LeadEtiquetaResumo {
  id: string;
  nome: string;
  cor: string;
}
export interface LeadEtiqueta extends LeadEtiquetaResumo {
  ativo: boolean;
  /** Leads com a etiqueta. */
  total: number;
}
export const leadEtiquetaSalvarSchema = z.object({
  nome: z.string().trim().min(1, "Dê um nome à etiqueta").max(40),
  cor: z.enum(LEAD_ETIQUETA_CORES).default("slate"),
  ativo: z.boolean().optional(),
});
export type LeadEtiquetaSalvar = z.infer<typeof leadEtiquetaSalvarSchema>;
export const leadEtiquetasDefinirSchema = z.object({
  etiquetaIds: z.array(z.string().uuid()).max(20),
});
export type LeadEtiquetasDefinir = z.infer<typeof leadEtiquetasDefinirSchema>;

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
  etapa: leadEtapaSchema,
  /** Desde quando está na etapa. */
  etapaEm: z.string().datetime(),
  /** Próximo passo (opcional): quando, o quê e uma linha de descrição. */
  proximoPassoEm: z.string().datetime().nullable(),
  proximoPassoTipo: tipoAtividadeSchema.nullable(),
  proximoPassoDescricao: z.string().nullable(),
  /** Tentativas de contato registradas e a última. */
  tentativas: z.number().int(),
  ultimoContatoEm: z.string().datetime().nullable(),
  etiquetas: z.array(z.object({ id: z.string(), nome: z.string(), cor: z.string() })),
  /** Duplicado mesclado em outro lead: o que ficou. */
  mescladoEmId: z.string().uuid().nullable(),
  /** Cadência aplicada: em que passo está (0 = primeiro) e quando começou. */
  cadenciaId: z.string().uuid().nullable(),
  cadenciaPasso: z.number().int().nullable(),
  cadenciaInicio: z.string().datetime().nullable(),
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
  "anotacao",
  "contato",
  "etapa",
  "proximo_passo",
  "criado",
  "etiquetas",
  "pessoa",
  "mesclado",
  "cadencia",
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
  anotacao: "Anotação",
  contato: "Contato",
  etapa: "Etapa",
  proximo_passo: "Próximo passo",
  criado: "Cadastrado",
  etiquetas: "Etiquetas",
  pessoa: "Pessoa de contato",
  mesclado: "Mesclado",
  cadencia: "Cadência",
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
  /** Vários (filtro padrão das telas); "fila" na lista inclui os sem dono. */
  vendedorIds: z.preprocess(
    (v) => {
      if (v === undefined || v === null || v === "") return undefined;
      const l = (Array.isArray(v) ? v : [v])
        .flatMap((x) => String(x).split(","))
        .map((x) => x.trim())
        .filter(Boolean);
      return l.length ? l : undefined;
    },
    z.array(z.union([z.string().uuid(), z.literal("fila")])).max(51).optional(),
  ),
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
  /** Uma etapa: sem `situacao`, só os abertos (novo e em atendimento). */
  etapa: leadEtapaSchema.optional(),
  /** Próximo passo vencido, para hoje, ou lead aberto sem próximo passo. */
  proximoPasso: z.enum(["atrasado", "hoje", "sem"]).optional(),
  etiquetaId: z.string().uuid().optional(),
  temperatura: leadTemperaturaSchema.optional(),
  origem: leadOrigemSchema.optional(),
  ...leadFiltrosComuns,
});
export type LeadQuery = z.infer<typeof leadQuerySchema>;

/** Campo de texto do lead no PATCH: vazio apaga. */
const textoLead = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

/** Telefone do lead no PATCH: guarda só dígitos, sem o DDI 55; vazio apaga. */
const telefoneLead = z
  .string()
  .trim()
  .max(30)
  .transform((v) => {
    const d = v.replace(/\D/g, "");
    return d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  })
  .refine((d) => d === "" || d.length === 10 || d.length === 11, "Telefone com DDD")
  .transform((d) => d || null)
  .nullable()
  .optional();

export const leadAtualizarSchema = z.object({
  /** Dados do lead ajustados na ficha (07/12/2026). */
  nome: textoLead(120),
  empresaInformada: textoLead(160),
  interesse: textoLead(2000),
  telefone: telefoneLead,
  telefone2: telefoneLead,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "E-mail inválido")
    .transform((v) => v || null)
    .nullable()
    .optional(),
  temperatura: leadTemperaturaSchema.optional(),
  situacao: leadSituacaoSchema.optional(),
  /** Troca à mão (Kanban). Vira evento com o tempo na etapa anterior. */
  etapa: leadEtapaSchema.optional(),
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

/** Próximo passo do lead. `null` (PUT com corpo vazio de passo) limpa. */
export const leadProximoPassoSchema = z.object({
  em: dataCoagida(),
  tipo: tipoAtividadeSchema,
  descricao: z.string().trim().max(300).nullable().optional(),
});
export type LeadProximoPasso = z.infer<typeof leadProximoPassoSchema>;
export const leadProximoPassoDefinirSchema = z.object({
  proximoPasso: leadProximoPassoSchema.nullable(),
});
export type LeadProximoPassoDefinir = z.infer<typeof leadProximoPassoDefinirSchema>;

/**
 * "Registrar contato": a tentativa vira evidência (quem, quando, canal,
 * resultado). Encerra o próximo passo atual; `proximoPasso` marca o seguinte.
 */
export const leadContatoRegistrarSchema = z.object({
  canal: leadContatoCanalSchema,
  resultado: leadContatoResultadoSchema,
  observacao: z.string().trim().max(1000).optional(),
  /** Com resultado "número errado": tira o telefone do lead. */
  apagarTelefone: z.boolean().optional(),
  proximoPasso: leadProximoPassoSchema.nullable().optional(),
});
export type LeadContatoRegistrar = z.infer<typeof leadContatoRegistrarSchema>;

/** Anotação livre na linha do tempo do lead. */
export const leadAnotacaoSchema = z.object({
  texto: z.string().trim().min(1, "Escreva a anotação").max(2000),
});
export type LeadAnotacao = z.infer<typeof leadAnotacaoSchema>;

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
  etapa: "novo",
  etapaEm: "2026-09-05T13:20:00.000Z",
  proximoPassoEm: null,
  proximoPassoTipo: null,
  proximoPassoDescricao: null,
  tentativas: 0,
  ultimoContatoEm: null,
  etiquetas: [],
  mescladoEmId: null,
  cadenciaId: null,
  cadenciaPasso: null,
  cadenciaInicio: null,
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
  etapa: LeadEtapa;
  proximoPassoEm: string | null;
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
export const leadDistribuirSchema = z
  .object({
    leadIds: z.array(z.string().uuid()).min(1).max(2000),
    /** `null` devolve à fila. */
    vendedorId: z.string().uuid().nullable().optional(),
    /**
     * Rodízio (Fase 3, 03/12/2026): reparte entre estes vendedores, quem tem
     * menos leads abertos recebe primeiro. Substitui `vendedorId`.
     */
    rodizio: z.array(z.string().uuid()).min(2).max(50).optional(),
  })
  .refine((v) => v.vendedorId !== undefined || !!v.rodizio, {
    message: "Escolha o vendedor ou os vendedores do rodízio",
    path: ["vendedorId"],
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

/** Pessoa de contato da empresa do lead; vira contato do cliente na conversão. */
export interface LeadPessoa {
  id: string;
  nome: string;
  cargo: string | null;
  telefone: string | null;
  whatsapp: boolean;
  email: string | null;
  principal: boolean;
}
export const leadPessoaSalvarSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome").max(120),
  cargo: z.string().trim().max(80).nullable().optional(),
  telefone: z.string().trim().max(30).nullable().optional(),
  whatsapp: z.boolean().optional(),
  email: z.string().trim().toLowerCase().email("E-mail inválido").max(160).nullable().optional()
    .or(z.literal("").transform(() => null)),
  principal: z.boolean().optional(),
});
export type LeadPessoaSalvar = z.infer<typeof leadPessoaSalvarSchema>;

/** Visão salva da tela de Leads (filtros com nome), de cada usuário. */
export interface LeadVisao {
  id: string;
  nome: string;
  filtros: Record<string, string | string[]>;
}
export const leadVisaoSalvarSchema = z.object({
  nome: z.string().trim().min(1, "Dê um nome à visão").max(60),
  filtros: z.record(z.string(), z.union([z.string().max(2000), z.array(z.string().max(200)).max(100)])),
});
export type LeadVisaoSalvar = z.infer<typeof leadVisaoSalvarSchema>;

/**
 * Possíveis duplicados do lead (mesmo telefone ou CNPJ): outros leads e
 * clientes. O que o usuário não pode ver entra só na contagem.
 */
export interface LeadDuplicados {
  leads: {
    id: string;
    titulo: string;
    situacao: LeadSituacao;
    vendedorNome: string | null;
    motivo: "telefone" | "cnpj";
  }[];
  clientes: { id: string; nome: string; codigoErp: string | null; motivo: "telefone" | "cnpj" }[];
  /** Encontrados fora do que o usuário enxerga (outra carteira). */
  outros: number;
}

/** Mescla o lead `origemId` neste: o histórico vem junto e o outro é encerrado. */
export const leadMesclarSchema = z.object({
  origemId: z.string().uuid(),
});
export type LeadMesclar = z.infer<typeof leadMesclarSchema>;

/** Lead cadastrado à mão (origem "manual"). */
export const leadCriarSchema = z
  .object({
    nome: z.string().trim().max(120).optional(),
    empresaInformada: z.string().trim().max(160).optional(),
    telefone: z.string().trim().max(30).optional(),
    email: z.string().trim().toLowerCase().email("E-mail inválido").max(160).optional()
      .or(z.literal("").transform(() => undefined)),
    cnpj: z
      .string()
      .trim()
      .transform((v) => v.replace(/\D/g, ""))
      .refine((v) => v === "" || v.length === 14, "CNPJ com 14 dígitos")
      .transform((v) => v || undefined)
      .optional(),
    municipio: z.string().trim().max(100).optional(),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "UF com 2 letras")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    interesse: z.string().trim().max(500).optional(),
    temperatura: leadTemperaturaSchema.optional(),
    /** Só quem distribui escolhe; o vendedor que cadastra fica como dono. */
    vendedorId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => !!(v.nome || v.empresaInformada || v.cnpj), {
    message: "Informe o nome, a empresa ou o CNPJ",
    path: ["nome"],
  });
export type LeadCriar = z.infer<typeof leadCriarSchema>;

/**
 * Cadência (Fase 3, 03/12/2026): passos com o dia (a partir do início) e o
 * quê. Cada contato registrado marca o passo seguinte; falar com o
 * responsável encerra.
 */
export const leadCadenciaPassoSchema = z.object({
  dia: z.number().int().min(0).max(365),
  tipo: tipoAtividadeSchema,
  descricao: z.string().trim().max(300).nullable().optional(),
});
export type LeadCadenciaPasso = z.infer<typeof leadCadenciaPassoSchema>;
export const leadCadenciaSalvarSchema = z.object({
  nome: z.string().trim().min(1, "Dê um nome à cadência").max(60),
  descricao: z.string().trim().max(300).nullable().optional(),
  ativo: z.boolean().optional(),
  passos: z
    .array(leadCadenciaPassoSchema)
    .min(1, "Inclua ao menos um passo")
    .max(15)
    .refine(
      (ps) => ps.every((p, i) => i === 0 || p.dia >= ps[i - 1].dia),
      "Os dias dos passos devem estar em ordem",
    ),
});
export type LeadCadenciaSalvar = z.infer<typeof leadCadenciaSalvarSchema>;
export interface LeadCadencia {
  id: string;
  nome: string;
  descricao: string | null;
  ativo: boolean;
  passos: LeadCadenciaPasso[];
  /** Leads abertos com a cadência em andamento. */
  emAndamento: number;
}
export const leadCadenciaAplicarSchema = z.object({
  /** `null` retira a cadência do lead. */
  cadenciaId: z.string().uuid().nullable(),
});
export type LeadCadenciaAplicar = z.infer<typeof leadCadenciaAplicarSchema>;
export const leadCadenciaLoteSchema = z.object({
  leadIds: z.array(z.string().uuid()).min(1).max(500),
  cadenciaId: z.string().uuid(),
});
export type LeadCadenciaLote = z.infer<typeof leadCadenciaLoteSchema>;

/**
 * Relatórios gerenciais de leads (Fase 4, 03/12/2026): só supervisores e
 * gerentes. Período por data local (AAAA-MM-DD); o recorte é a equipe de quem
 * pede (mais a fila).
 */
export const leadRelatorioQuerySchema = z.object({
  de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD"),
  ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD"),
  /** Vários vendedores (filtro padrão das telas). */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  origem: leadOrigemSchema.optional(),
});
export type LeadRelatorioQuery = z.infer<typeof leadRelatorioQuerySchema>;

export interface LeadRelatorioVendedor {
  vendedorId: string;
  nome: string;
  /** Entregues a ele no período. */
  recebidos: number;
  /** "Assumir" feito no período. */
  assumidos: number;
  /** Horas médias da entrega ao "Assumir" (dos entregues no período). */
  horasAteAssumir: number | null;
  /** Horas médias da entrega ao primeiro contato (primeiros contatos no período). */
  horasAtePrimeiroContato: number | null;
  /** Tentativas de contato registradas no período. */
  contatos: number;
  convertidos: number;
  descartados: number;
  /** Hoje: abertos, com próximo passo atrasado e sem próximo passo. */
  abertos: number;
  atrasados: number;
  semPasso: number;
}

export interface LeadRelatorio {
  periodo: { de: string; ate: string };
  resumo: {
    /** Leads que entraram no período (a "safra"). */
    criados: number;
    /** Da safra, quantos já viraram cliente / foram descartados. */
    convertidosDaSafra: number;
    descartadosDaSafra: number;
    /** Conversões e descartes que aconteceram no período (qualquer safra). */
    convertidosNoPeriodo: number;
    descartadosNoPeriodo: number;
    contatosNoPeriodo: number;
  };
  fila: { total: number; horasMedia: number | null; maisAntigoEm: string | null };
  porVendedor: LeadRelatorioVendedor[];
  /** Da safra: quantos chegaram a cada etapa (e a cliente). */
  funil: { etapa: LeadEtapa | "convertido"; total: number }[];
  /** Trocas de etapa no período: tempo médio que o lead ficou na etapa de origem. */
  tempoPorEtapa: { etapa: LeadEtapa; horasMedia: number; trocas: number }[];
  porOrigem: {
    origem: LeadOrigem;
    criados: number;
    convertidos: number;
    descartados: number;
  }[];
  motivosPerda: { motivo: string; total: number }[];
  /** Da safra com dono: tempo da entrega ao 1º contato × conversão. */
  velocidade: { faixa: string; total: number; convertidos: number }[];
  porMunicipio: { municipio: string; criados: number; convertidos: number }[];
  /** Últimos 12 meses (não depende do período). */
  evolucao: { mes: string; criados: number; convertidos: number }[];
  /** Orçamentos feitos a partir de leads da safra. */
  orcamentos: { total: number; aprovados: number; valorAprovado: number };
}
