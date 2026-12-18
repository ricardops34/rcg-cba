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

/**
 * Quem pode receber algum e-mail desta tela: os públicos do resumo e, só para
 * o aniversário, o "usuario" — usuário ativo da empresa fora desses públicos
 * (decisão de 06/12/2026: a felicitação vale para todo usuário ativo com a
 * data de nascimento informada).
 */
export const RESUMO_DESTINOS = [...RESUMO_PUBLICOS, "usuario"] as const;
export type ResumoDestino = (typeof RESUMO_DESTINOS)[number];
export const RESUMO_DESTINO_LABEL: Record<ResumoDestino, string> = {
  ...RESUMO_PUBLICO_LABEL,
  usuario: "Usuário",
};

/**
 * Os e-mails automáticos desta tela (04/12/2026): o resumo comercial, a
 * felicitação de aniversário (todo usuário ativo com a data de nascimento) e o
 * acompanhamento das metas (meio do mês e últimos dias úteis). Desde 15/12/2026,
 * também os da Central de Notas e o de fretes, aos usuários escolhidos na tela.
 */
export const RESUMO_EMAIL_TIPOS = [
  "resumo",
  "aniversario",
  "metas",
  "central_nfe",
  "central_cte",
  "central_nfse",
  "central_mensal",
  "central_cancelada",
  "fretes",
  // Só no histórico: até 16/12/2026 NF-e e CT-e iam num e-mail só.
  "central",
] as const;
export type ResumoEmailTipo = (typeof RESUMO_EMAIL_TIPOS)[number];
export const RESUMO_EMAIL_TIPO_LABEL: Record<ResumoEmailTipo, string> = {
  resumo: "Resumo comercial",
  aniversario: "Aniversário",
  metas: "Acompanhamento de metas",
  central_nfe: "Central de Notas: NF-e recebidas",
  central_cte: "Central de Notas: CT-e recebidos",
  central_nfse: "Central de Notas: NFS-e recebidas",
  central: "Central de Notas (enviados ao ERP)",
  central_mensal: "Central de Notas (mês sem lançamento)",
  central_cancelada: "Central de Notas: canceladas já no ERP",
  fretes: "Fretes em atraso e com ocorrência",
};

const horaSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora HH:MM");

/**
 * Felicitação de aniversário: na manhã do dia, a todo usuário ativo da empresa
 * com a data de nascimento — a do cadastro de Vendedores ou, sem ela, a do
 * usuário (06/12/2026).
 */
export const aniversarioEmailSchema = z.object({
  ativo: z.boolean(),
  hora: horaSchema,
  /** Texto do cartão; vazio usa o padrão. */
  mensagem: z.string().max(1000),
});
export type AniversarioEmailConfig = z.infer<typeof aniversarioEmailSchema>;

/**
 * Acompanhamento das metas: toda semana (no primeiro dia útil dela, menos na
 * primeira do mês), no dia `diaMeio` (ou no dia útil seguinte) e em
 * cada um dos `diasFinais` últimos dias úteis do mês, na `hora`.
 */
/**
 * Partes do e-mail de metas que cada tipo de perfil recebe (usuário,
 * 17/12/2026). As duas últimas só existem para quem vê a equipe.
 */
export const METAS_ITENS = [
  "meta",
  "falta",
  "semana",
  "projecao",
  "grafico",
  "semanas",
  "vendedores",
  "vendedorSemana",
] as const;
export const metasItemSchema = z.enum(METAS_ITENS);
export type MetasItem = z.infer<typeof metasItemSchema>;
export const METAS_ITEM_LABEL: Record<MetasItem, string> = {
  meta: "Meta × realizado do mês",
  falta: "Falta vender (e quanto por dia útil)",
  semana: "Semana em andamento",
  projecao: "Projeção do mês",
  grafico: "Gráfico de execução por semana",
  semanas: "Tabela semana a semana",
  vendedores: "Por vendedor no mês (equipe)",
  vendedorSemana: "Por vendedor e semana (equipe)",
};
/** Itens que só fazem sentido para quem recebe a equipe. */
export const METAS_ITENS_EQUIPE: MetasItem[] = ["vendedores", "vendedorSemana"];

const metasPerfilSchema = z.object({
  ativo: z.boolean(),
  itens: z.array(metasItemSchema).max(METAS_ITENS.length),
});

export const metasEmailSchema = z.object({
  ativo: z.boolean(),
  hora: horaSchema,
  diaMeio: z.number().int().min(1).max(28),
  diasFinais: z.number().int().min(1).max(10),
  /** Quem recebe e o quê, por tipo de perfil. A agenda é a mesma para todos. */
  perfis: z.object({
    vendedor: metasPerfilSchema,
    supervisor: metasPerfilSchema,
    gerente: metasPerfilSchema,
    diretoria: metasPerfilSchema,
  }),
});
export type MetasEmailConfig = z.infer<typeof metasEmailSchema>;

/**
 * Central de Notas (docs/planos/2026-12-15-resumo-email-central.md): em cada dia
 * útil, o que foi recebido desde o dia útil anterior — fim de semana e feriado
 * entram no primeiro dia útil seguinte. Um e-mail por tipo de documento, com o
 * impresso e o XML anexados, a quem foi escolhido para o tipo (usuário,
 * 16/12/2026). Tipo sem documento não gera e-mail.
 *
 * `mensal`: no primeiro dia útil, os documentos emitidos no mês anterior que
 * seguem sem lançamento no ERP. Mesma hora; liga à parte e tem as suas pessoas
 * (`usuarioIds`).
 */
export const CENTRAL_EMAIL_TIPOS = ["nfe", "cte", "nfse"] as const;
export type CentralEmailTipo = (typeof CENTRAL_EMAIL_TIPOS)[number];
export const CENTRAL_EMAIL_TIPO_LABEL: Record<CentralEmailTipo, string> = {
  nfe: "NF-e",
  cte: "CT-e",
  nfse: "NFS-e",
};
const usuariosSchema = z.array(z.string().uuid()).max(100);
export const centralEmailSchema = z.object({
  ativo: z.boolean(),
  mensal: z.boolean(),
  hora: horaSchema,
  /** Quem recebe o de cada tipo. */
  porTipo: z.object({ nfe: usuariosSchema, cte: usuariosSchema, nfse: usuariosSchema }),
  /** Quem recebe o mensal. */
  usuarioIds: usuariosSchema,
  /**
   * Documento cancelado na SEFAZ que já foi ao ERP (usuário, 17/12/2026): sino e
   * e-mail assim que se sabe e, enquanto a nota seguir classificada no ERP, um
   * e-mail por dia útil, na mesma hora dos demais, até o estorno ou a exclusão.
   */
  canceladas: z.object({ ativo: z.boolean(), usuarioIds: usuariosSchema }),
});
export type CentralEmailConfig = z.infer<typeof centralEmailSchema>;

/**
 * Fretes em atraso e com ocorrência
 * (docs/planos/2026-12-15-email-fretes-pendentes.md): todo dia útil em que
 * houver algum, aos usuários escolhidos.
 */
export const fretesEmailSchema = z.object({
  ativo: z.boolean(),
  hora: horaSchema,
  usuarioIds: z.array(z.string().uuid()).max(100),
});
export type FretesEmailConfig = z.infer<typeof fretesEmailSchema>;

const envioSchema = z.object({
  periodicidade: resumoPeriodicidadeSchema,
  /**
   * Semanal: 1 = segunda … 5 = sexta. Mensal: dia do mês (1 a 28). Diária:
   * ignorado. Caindo em dia não útil, vai no dia útil seguinte.
   */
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
    /**
     * Periodicidade, dia e itens por tipo de perfil (usuário, 17/12/2026). O
     * vendedor recebe a carteira dele; supervisor, gerente e diretoria, a equipe.
     */
    vendedor: envioSchema,
    supervisor: envioSchema,
    gerente: envioSchema,
    diretoria: envioSchema,
    /**
     * Hora do envio. O resumo e as metas só saem em dia útil e no horário de
     * atendimento da empresa (07/12/2026): fora dele, a hora é ajustada.
     */
    hora: horaSchema,
    coberturaDias: z.number().int().min(7).max(365),
    aniversario: aniversarioEmailSchema,
    metas: metasEmailSchema,
    central: centralEmailSchema,
    fretes: fretesEmailSchema,
  })
  .superRefine((c, ctx) => {
    for (const p of RESUMO_PUBLICOS) {
      if (c[p].periodicidade === "semanal" && c[p].dia > 5) {
        ctx.addIssue({ code: "custom", message: "Dia da semana de segunda a sexta", path: [p, "dia"] });
      }
    }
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
  /** Próximos envios previstos: o resumo, por público, o das metas e o da Central. */
  proximos: {
    vendedor: string | null;
    supervisor: string | null;
    gerente: string | null;
    diretoria: string | null;
    metas: string | null;
    central: string | null;
    centralMensal: string | null;
    /** O lembrete diário das canceladas que seguem classificadas. */
    centralCanceladas: string | null;
    fretes: string | null;
  };
  /** Quem pode ser escolhido para os e-mails da Central e de fretes: usuários ativos da empresa. */
  usuarios: { publico: ResumoDestino; usuarioId: string; nome: string; email: string | null }[];
  /** Quem recebe a felicitação de aniversário: usuários ativos com a data. */
  aniversario: {
    publico: ResumoDestino;
    usuarioId: string;
    nome: string;
    email: string | null;
  }[];
  /** Próximos aniversários dos usuários ativos (até 10); `dia` = "DD/MM". */
  aniversariantes: { usuarioId: string; nome: string; dia: string }[];
}

export const resumoEmailPreviaQuerySchema = z.object({
  usuarioId: z.string().uuid(),
  publico: z.enum(RESUMO_DESTINOS),
  tipo: z.enum(RESUMO_EMAIL_TIPOS).default("resumo"),
});
export type ResumoEmailPreviaQuery = z.infer<typeof resumoEmailPreviaQuerySchema>;

export interface ResumoEmailPrevia {
  assunto: string;
  html: string;
  destino: string | null;
}

export const resumoEmailTesteSchema = z.object({
  usuarioId: z.string().uuid(),
  publico: z.enum(RESUMO_DESTINOS),
  tipo: z.enum(RESUMO_EMAIL_TIPOS).default("resumo"),
});
export type ResumoEmailTeste = z.infer<typeof resumoEmailTesteSchema>;

const diaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD");

/** Histórico de envios; sem período, os últimos 30 dias. Dias inclusivos. */
export const resumoEmailHistoricoQuerySchema = z.object({
  de: diaSchema.optional(),
  ate: diaSchema.optional(),
});
export type ResumoEmailHistoricoQuery = z.infer<typeof resumoEmailHistoricoQuerySchema>;
/** Teto de linhas do histórico: a tela filtra e ordena a lista inteira. */
export const RESUMO_EMAIL_HISTORICO_MAX = 5000;

export const resumoEmailExcluirSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(RESUMO_EMAIL_HISTORICO_MAX),
});
export type ResumoEmailExcluir = z.infer<typeof resumoEmailExcluirSchema>;

export interface ResumoEmailEnvio {
  id: string;
  tipo: ResumoEmailTipo;
  usuarioNome: string | null;
  publico: ResumoDestino;
  periodo: string;
  destino: string | null;
  status: "enviando" | "enviado" | "erro" | "sem_email" | "sem_smtp";
  erro: string | null;
  teste: boolean;
  /** Saiu com a imagem de controle: só assim a falta de leitura diz algo. */
  comLeitura: boolean;
  /** Quando foi aberto (ou lido/respondido, com a leitura da caixa ligada). */
  abertoEm: string | null;
  createdAt: string;
}
