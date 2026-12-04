import { z } from "zod";

/**
 * Resumo comercial por e-mail (docs/planos/2026-12-03-resumo-por-email.md):
 * envio automático ao vendedor (a carteira dele) e a supervisor, gerente e
 * diretoria (a equipe), com periodicidade e itens configuráveis.
 */

/**
 * Itens do resumo, na ordem em que aparecem no e-mail. Só números agregados:
 * nenhum dado pessoal de cliente vai por e-mail (LGPD, decisão do usuário de
 * 03/12/2026) — a lista de quem são fica no sistema.
 */
export const RESUMO_ITENS = [
  "metas",
  "evolucao",
  "cobertura",
  "oportunidades",
  "risco",
  "comodato",
  "leads",
  "orcamentos",
  "atendimento",
  "agenda",
] as const;
export const resumoItemSchema = z.enum(RESUMO_ITENS);
export type ResumoItem = z.infer<typeof resumoItemSchema>;
export const RESUMO_ITEM_LABEL: Record<ResumoItem, string> = {
  metas: "Metas (meta × realizado do mês)",
  evolucao: "Evolução de vendas (6 meses e projeção do mês)",
  cobertura: "Cobertura de carteira e clientes atendidos",
  oportunidades: "Clientes não atendidos com chance de compra (pelo histórico)",
  risco: "Clientes em risco de perda",
  comodato: "Clientes com comodato sem venda",
  leads: "Leads",
  orcamentos: "Orçamentos",
  atendimento: "Atendimento por WhatsApp",
  agenda: "Agenda (atividades atrasadas e da semana)",
};

export const resumoPeriodicidadeSchema = z.enum(["diaria", "semanal", "mensal"]);
export type ResumoPeriodicidade = z.infer<typeof resumoPeriodicidadeSchema>;
export const RESUMO_PERIODICIDADE_LABEL: Record<ResumoPeriodicidade, string> = {
  diaria: "Diária",
  semanal: "Semanal",
  mensal: "Mensal",
};

export const RESUMO_PUBLICOS = ["vendedor", "supervisor", "gerente", "diretoria"] as const;
export type ResumoPublico = (typeof RESUMO_PUBLICOS)[number];
export const RESUMO_PUBLICO_LABEL: Record<ResumoPublico, string> = {
  vendedor: "Vendedor",
  supervisor: "Supervisor",
  gerente: "Gerente",
  diretoria: "Diretoria",
};

const envioSchema = z.object({
  periodicidade: resumoPeriodicidadeSchema,
  /** Semanal: 1 = segunda … 7 = domingo. Mensal: dia do mês (1 a 28). Diária: ignorado. */
  dia: z.number().int().min(1).max(28),
  itens: z.array(resumoItemSchema).max(RESUMO_ITENS.length),
});

export const resumoEmailConfigSchema = z
  .object({
    ativo: z.boolean(),
    /** Liga/desliga por público (decisão do usuário, 03/12/2026). */
    publicos: z.object({
      vendedor: z.boolean(),
      supervisor: z.boolean(),
      gerente: z.boolean(),
      diretoria: z.boolean(),
    }),
    /** Vendedor: a carteira dele. */
    vendedor: envioSchema,
    /** Supervisor, gerente e diretoria: a equipe. */
    equipe: envioSchema,
    hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora HH:MM"),
    soDiasUteis: z.boolean(),
    coberturaDias: z.number().int().min(7).max(365),
  })
  .refine((c) => c.vendedor.periodicidade !== "semanal" || c.vendedor.dia <= 7, {
    message: "Dia da semana de 1 a 7",
    path: ["vendedor", "dia"],
  })
  .refine((c) => c.equipe.periodicidade !== "semanal" || c.equipe.dia <= 7, {
    message: "Dia da semana de 1 a 7",
    path: ["equipe", "dia"],
  });
export type ResumoEmailConfig = z.infer<typeof resumoEmailConfigSchema>;

export interface ResumoEmailEstado {
  config: ResumoEmailConfig;
  /** Há SMTP (da empresa ou do ambiente) para enviar? */
  smtpConfigurado: boolean;
  /** Quem receberia hoje, por público (com e sem e-mail). */
  destinatarios: {
    publico: ResumoPublico;
    usuarioId: string;
    nome: string;
    email: string | null;
  }[];
  /** Próximos envios previstos, por público ("vendedor" e "equipe"). */
  proximos: { vendedor: string | null; equipe: string | null };
}

export const resumoEmailPreviaQuerySchema = z.object({
  usuarioId: z.string().uuid(),
  publico: z.enum(RESUMO_PUBLICOS),
});
export type ResumoEmailPreviaQuery = z.infer<typeof resumoEmailPreviaQuerySchema>;

export interface ResumoEmailPrevia {
  assunto: string;
  html: string;
  destino: string | null;
}

export const resumoEmailTesteSchema = z.object({
  usuarioId: z.string().uuid(),
  publico: z.enum(RESUMO_PUBLICOS),
});
export type ResumoEmailTeste = z.infer<typeof resumoEmailTesteSchema>;

export interface ResumoEmailEnvio {
  id: string;
  usuarioNome: string | null;
  publico: ResumoPublico;
  periodo: string;
  destino: string | null;
  status: "enviando" | "enviado" | "erro" | "sem_email" | "sem_smtp";
  erro: string | null;
  teste: boolean;
  createdAt: string;
}
