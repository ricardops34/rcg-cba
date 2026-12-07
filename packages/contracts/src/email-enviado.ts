import { z } from "zod";
import { paginationQuerySchema } from "./common";
import { vendedorIdsSchema } from "./consultas";

/**
 * Comercial > E-mails Enviados (docs/planos/2026-12-07-acompanhamento-emails.md):
 * os e-mails mandados a clientes e os automáticos da equipe, um registro por
 * destinatário, com a situação do envio. Recorte pela hierarquia no servidor.
 */
export const EMAIL_ENVIADO_TIPOS = ["nota", "boleto", "cobranca", "resumo", "metas"] as const;
export type EmailEnviadoTipo = (typeof EMAIL_ENVIADO_TIPOS)[number];
export const EMAIL_ENVIADO_TIPO_LABEL: Record<EmailEnviadoTipo, string> = {
  nota: "DANFE e XML",
  boleto: "Boleto",
  cobranca: "Cobrança",
  resumo: "Resumo comercial",
  metas: "Acompanhamento de metas",
};

/**
 * `aberto` = a imagem do e-mail foi carregada: indício de leitura, não prova.
 * `enviado` = o servidor de e-mail aceitou; não quer dizer lido nem entregue.
 * `lido`, `respondido` e `devolvido` vêm da leitura da caixa de envio, quando
 * ligada em Administração > E-mail.
 */
export const EMAIL_ENVIADO_STATUS = [
  "enviando",
  "enviado",
  "aberto",
  "lido",
  "respondido",
  "devolvido",
  "falhou",
  "sem_email",
] as const;
export type EmailEnviadoStatus = (typeof EMAIL_ENVIADO_STATUS)[number];
export const EMAIL_ENVIADO_STATUS_LABEL: Record<EmailEnviadoStatus, string> = {
  enviando: "Enviando",
  enviado: "Enviado",
  aberto: "Aberto",
  lido: "Lido",
  respondido: "Respondido",
  devolvido: "Devolvido",
  falhou: "Falhou",
  sem_email: "Sem e-mail",
};

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD");

export const emailEnviadoQuerySchema = paginationQuerySchema.extend({
  /** Cliente (e-mails enviados a clientes) ou equipe (resumo e metas). */
  para: z.enum(["cliente", "equipe"]).optional(),
  tipo: z.enum(EMAIL_ENVIADO_TIPOS).optional(),
  status: z.enum(EMAIL_ENVIADO_STATUS).optional(),
  vendedorIds: vendedorIdsSchema,
  de: dia.optional(),
  ate: dia.optional(),
});
export type EmailEnviadoQuery = z.infer<typeof emailEnviadoQuerySchema>;

export interface EmailEnviado {
  id: string;
  tipo: EmailEnviadoTipo;
  status: EmailEnviadoStatus;
  /** Quando foi aberto, lido, respondido ou devolvido. */
  statusEm: string | null;
  erro: string | null;
  assunto: string;
  destino: string | null;
  createdAt: string;
  cliente: { id: string; codigoErp: string | null; razaoSocial: string } | null;
  vendedor: { id: string; nome: string; nomeReduzido: string | null } | null;
  /** Quem recebeu, nos e-mails da equipe. */
  usuarioNome: string | null;
  /** Quem mandou; nulo no envio automático. */
  autorNome: string | null;
}
