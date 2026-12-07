import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

/** Configuração de envio — vem dos parâmetros da empresa ou do ambiente. */
export interface ConfiguracaoSmtp {
  host: string;
  porta: number;
  seguro: boolean;
  usuario?: string | null;
  senha?: string | null;
  remetente?: string | null;
}

/** Arquivo anexado ao e-mail (DANFE, XML, boleto ou logo inline). */
export interface AnexoEmail {
  nome: string;
  conteudo: Buffer;
  mime: string;
  /** Content-ID para imagens embutidas inline no corpo do HTML (cid:...) */
  cid?: string;
}

export interface MensagemEmail {
  para: string | string[];
  assunto: string;
  html: string;
  smtp?: ConfiguracaoSmtp | null;
  anexos?: AnexoEmail[];
  replyTo?: string | string[] | null;
  /** Marca de alta prioridade (a exclamação do Outlook). Usar pouco. */
  prioritario?: boolean;
  /** Caixa que recebe o recibo de leitura, se a pessoa aceitar mandar. */
  reciboPara?: string | null;
}

/** O que o servidor respondeu: o id da mensagem e os endereços que recusou. */
export interface ResultadoEnvio {
  messageId: string | null;
  recusados: string[];
}

/**
 * Configuração do ambiente (SMTP_HOST etc.), usada quando a empresa não tem
 * os parâmetros preenchidos. Sem host não há para onde enviar: o nodemailer
 * tentaria resolver um host vazio e só falharia depois do timeout.
 */
function smtpDoAmbiente(): ConfiguracaoSmtp | null {
  const host = process.env.SMTP_HOST?.trim();
  return host
    ? {
        host,
        porta: Number(process.env.SMTP_PORT ?? 587),
        seguro: process.env.SMTP_SECURE === 'true',
        usuario: process.env.SMTP_USER,
        senha: process.env.SMTP_PASSWORD,
        remetente: process.env.MAIL_FROM,
      }
    : null;
}

/** A conta por onde os e-mails saem: a da empresa ou a do ambiente. */
export const contaDeEnvio = (daEmpresa?: ConfiguracaoSmtp | null) =>
  daEmpresa?.host?.trim() ? daEmpresa : smtpDoAmbiente();

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  /** Há como enviar? Considera a configuração da empresa, se informada. */
  configurado(daEmpresa?: ConfiguracaoSmtp | null): boolean {
    return !!contaDeEnvio(daEmpresa);
  }

  /**
   * Envia o e-mail e devolve se saiu. `false` quando não há SMTP configurado
   * — nesse caso nem tenta conectar. Erros de envio propagam: quem chama
   * decide se são fatais.
   */
  async send(
    to: string | string[],
    subject: string,
    html: string,
    daEmpresa?: ConfiguracaoSmtp | null,
    anexos: AnexoEmail[] = [],
    replyTo?: string | null,
  ): Promise<boolean> {
    const r = await this.enviar({
      para: to,
      assunto: subject,
      html,
      smtp: daEmpresa,
      anexos,
      replyTo,
    });
    return r !== null;
  }

  /**
   * A caixa de onde os e-mails saem, para também receber as respostas. `null`
   * se não houver ou se for um endereço que não recebe (no-reply).
   */
  caixaDoRemetente(daEmpresa?: ConfiguracaoSmtp | null): string | null {
    const cfg = contaDeEnvio(daEmpresa);
    const email = /[^\s<>"]+@[^\s<>"]+/.exec(cfg?.remetente ?? '')?.[0];
    return email && !/^(no|nao|não)[-_.]?(reply|respond)/i.test(email)
      ? email.toLowerCase()
      : null;
  }

  /** Como o `send`, com a resposta do servidor; `null` sem SMTP configurado. */
  async enviar(m: MensagemEmail): Promise<ResultadoEnvio | null> {
    const { para: to, assunto: subject, html, anexos = [] } = m;
    const cfg = contaDeEnvio(m.smtp);
    if (!cfg) {
      this.logger.warn(
        `SMTP não configurado (nem parâmetro da empresa, nem SMTP_HOST) — e-mail para ${String(to)} não enviado: ${subject}`,
      );
      return null;
    }

    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.porta || 587,
      secure: cfg.seguro,
      auth: cfg.usuario
        ? { user: cfg.usuario, pass: cfg.senha ?? '' }
        : undefined,
    });
    const info = await transporter.sendMail({
      from: cfg.remetente || 'no-reply@plataforma.local',
      to,
      replyTo: m.replyTo?.length ? m.replyTo : undefined,
      subject,
      priority: m.prioritario ? 'high' : undefined,
      headers: m.reciboPara
        ? { 'Disposition-Notification-To': `<${m.reciboPara}>` }
        : undefined,
      html,
      attachments: anexos.map((a) => ({
        filename: a.nome,
        content: a.conteudo,
        contentType: a.mime,
        cid: a.cid,
        contentDisposition: a.cid ? ('inline' as const) : ('attachment' as const),
      })),
    });
    this.logger.log(`E-mail enviado para ${String(to)}: ${subject}`);
    return {
      messageId: info.messageId ?? null,
      recusados: (info.rejected ?? []).map(String),
    };
  }
}
