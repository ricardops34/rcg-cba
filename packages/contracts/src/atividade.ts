import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import {
  auditFieldsSchema,
  booleanQueryParam,
  paginationQuerySchema,
  parcial,
  dataCoagida,
} from "./common";

export const tipoAtividadeSchema = z.enum([
  "ligacao",
  "reuniao",
  "email",
  "visita",
  "tarefa",
  "retorno_whatsapp",
  // Registro do vendedor na Posição de Cliente (2026-12-09): nasce concluído.
  "historico",
]);
export type TipoAtividade = z.infer<typeof tipoAtividadeSchema>;

/** Classificação do "Histórico de atendimento" (2026-12-09). */
export const classificacaoHistoricoSchema = z.enum(["reclamacao", "observacao", "nao_atendimento", "outros"]);
export type ClassificacaoHistorico = z.infer<typeof classificacaoHistoricoSchema>;

export const CLASSIFICACAO_HISTORICO_LABEL: Record<ClassificacaoHistorico, string> = {
  reclamacao: "Reclamação",
  observacao: "Observação",
  nao_atendimento: "Não atendimento",
  outros: "Outros",
};

/** POST /atividades/historico: o que o vendedor registra na Posição de Cliente. */
export const historicoAtendimentoCreateSchema = z.object({
  clienteId: z.string().uuid(),
  classificacao: classificacaoHistoricoSchema,
  observacao: z.string().trim().min(1, "Escreva a observação").max(1000),
});
export type HistoricoAtendimentoCreate = z.infer<typeof historicoAtendimentoCreateSchema>;

export const atividadeCreateSchema = z.object({
  clienteId: z.string().uuid().nullable().optional(),
  oportunidadeId: z.string().uuid().nullable().optional(),
  orcamentoId: z.string().uuid().nullable().optional(),
  /** Lead trabalhado (prospecção): conta como atendimento no histórico dele. */
  leadId: z.string().uuid().nullable().optional(),
  vendedorId: z.string().uuid("Selecione um vendedor"),
  tipo: tipoAtividadeSchema.default("tarefa"),
  titulo: z.string().trim().min(1, "Informe um título").max(150),
  descricao: z.string().trim().max(1000).optional().or(z.literal("")),
  dataVencimento: dataCoagida().nullable().optional(),
  manterDiaNaoUtil: z.boolean().optional().describe("Confirma agendamento manual em feriado ou fim de semana"),
  concluida: z.boolean().default(false),
  dataConclusao: dataCoagida().nullable().optional(),
  ativo: z.boolean().default(true),
  importante: z.boolean().optional().describe("Destaque na agenda e nas listas"),
});
export type AtividadeCreate = z.infer<typeof atividadeCreateSchema>;

export const atividadeUpdateSchema = parcial(atividadeCreateSchema);
export type AtividadeUpdate = z.infer<typeof atividadeUpdateSchema>;

export const atividadeSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  clienteId: z.string().uuid().nullable(),
  oportunidadeId: z.string().uuid().nullable(),
  orcamentoId: z.string().uuid().nullable(),
  /** Conversa de WhatsApp de origem (mensagem ou atendimento agendados). */
  conversaId: z.string().nullable().optional(),
  /** Atendimento agendado: avisa o vendedor e abre a conversa na hora marcada. */
  iniciarConversa: z.boolean().optional(),
  /** Mensagem agendada: o sistema envia sozinho, não é tarefa do vendedor. */
  automatica: z.boolean().optional(),
  importante: z.boolean().optional(),
  /** Atendimento agendado que não aconteceu (ex.: vendedor fora do sistema na hora). */
  naoRealizada: z.boolean().optional(),
  motivoNaoRealizacao: z.string().nullable().optional(),
  /** Atendimento do roteiro semanal que esta atividade representa. */
  roteiroItemId: z.string().nullable().optional(),
  vendedorId: z.string().uuid(),
  tipo: tipoAtividadeSchema,
  /** Só no tipo `historico`. */
  classificacao: classificacaoHistoricoSchema.nullable().optional(),
  /** Quem registrou (nome do usuário de `createdBy`), na listagem. */
  autorNome: z.string().nullable().optional(),
  titulo: z.string(),
  descricao: z.string().nullable(),
  dataVencimento: z.string().datetime().nullable(),
  concluida: z.boolean(),
  dataConclusao: z.string().datetime().nullable(),
  ativo: z.boolean(),
  cliente: z
    .object({
      id: z.string().uuid(),
      razaoSocial: z.string(),
      nomeFantasia: z.string().nullable(),
    })
    .nullable(),
  oportunidade: z
    .object({
      id: z.string().uuid(),
      titulo: z.string(),
    })
    .nullable(),
  orcamento: z
    .object({
      id: z.string().uuid(),
      titulo: z.string(),
    })
    .nullable(),
  vendedor: z.object({
    id: z.string().uuid(),
    nome: z.string(),
    nomeReduzido: z.string().nullable(),
  }),
  ...auditFieldsSchema.shape,
});
export type Atividade = z.infer<typeof atividadeSchema>;

export const atividadeQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  tipo: tipoAtividadeSchema.optional(),
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  clienteId: z.string().uuid().optional(),
  oportunidadeId: z.string().uuid().optional(),
  orcamentoId: z.string().uuid().optional(),
  concluida: booleanQueryParam,
  importante: booleanQueryParam.describe("Só as marcadas como importantes"),
  vencidas: booleanQueryParam.describe(
    "Atalho: dataVencimento no passado e concluida=false",
  ),
  dataInicio: dataCoagida().optional().describe("Filtra dataVencimento >= dataInicio (uso: agenda)"),
  dataFim: dataCoagida().optional().describe("Filtra dataVencimento <= dataFim (uso: agenda)"),
});
export type AtividadeQuery = z.infer<typeof atividadeQuerySchema>;

export const ATIVIDADE_EXAMPLE: Atividade = {
  id: "0d1e2f3a-4b5c-4d6e-7f80-91a2b3c4d5e6",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  clienteId: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  oportunidadeId: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
  orcamentoId: null,
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  tipo: "ligacao",
  titulo: "Ligar pra confirmar recebimento da proposta",
  descricao: "",
  dataVencimento: "2026-08-05T00:00:00.000Z",
  concluida: false,
  dataConclusao: null,
  ativo: true,
  cliente: {
    id: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
    razaoSocial: "MERCADO ANDRADE LTDA",
    nomeFantasia: "MERCADO ANDRADE",
  },
  oportunidade: {
    id: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
    titulo: "Reposição de estoque — linha de limpeza",
  },
  orcamento: null,
  vendedor: {
    id: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
    nome: "CARLOS SILVA",
    nomeReduzido: "CARLOS",
  },
  createdAt: "2026-08-02T12:00:00.000Z",
  updatedAt: "2026-08-02T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const ATIVIDADE_CREATE_EXAMPLE: AtividadeCreate = {
  clienteId: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  oportunidadeId: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
  orcamentoId: null,
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  tipo: "ligacao",
  titulo: "Ligar pra confirmar recebimento da proposta",
  descricao: "",
  dataVencimento: new Date("2026-08-05T00:00:00.000Z"),
  concluida: false,
  dataConclusao: null,
  ativo: true,
};
