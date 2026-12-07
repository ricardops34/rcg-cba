import {
  contaDeEnvio,
  type ConfiguracaoSmtp,
} from '../../common/mail/mail.service';
import { smtpDaEmpresa } from '../../common/mail/smtp-da-empresa';
import type { ParametrosService } from '../parametros/parametros.service';

/** A caixa de entrada da conta que envia os e-mails da empresa. */
export interface ContaCaixa {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
  /** Endereço da caixa: recebe o recibo de leitura e as respostas. */
  endereco: string;
  /** De onde os e-mails saem; a devolução volta para cá. */
  remetente: string | null;
}

const emailDe = (v?: string | null) =>
  /[^\s<>"]+@[^\s<>"]+/.exec(v ?? '')?.[0].toLowerCase() ?? null;

/**
 * Mesmo usuário e senha do envio. O servidor informado pela empresa só vale
 * com a conta dela: com a conta da plataforma, apontar para outro servidor
 * entregaria a senha da plataforma a ele.
 */
export function montarConta(
  daEmpresa: ConfiguracaoSmtp | null,
  imap: { host?: string | null; porta?: number | null },
): ContaCaixa | null {
  const cfg = contaDeEnvio(daEmpresa);
  if (!cfg?.usuario || !cfg.senha) return null;
  const propria = cfg === daEmpresa;
  const remetente = emailDe(cfg.remetente);
  const endereco = emailDe(cfg.usuario) ?? remetente;
  if (!endereco) return null;
  return {
    host: (propria && imap.host?.trim()) || cfg.host,
    porta: (propria && imap.porta) || 993,
    usuario: cfg.usuario,
    senha: cfg.senha,
    endereco,
    remetente,
  };
}

export async function contaDaCaixa(
  parametros: ParametrosService,
  empresaId: string,
) {
  return montarConta(await smtpDaEmpresa(parametros, empresaId), {
    host: await parametros.obterTexto(empresaId, 'EMAIL_IMAP_HOST'),
    porta: await parametros.obterNumero(empresaId, 'EMAIL_IMAP_PORTA', 993),
  });
}

export const leituraAtiva = (
  parametros: ParametrosService,
  empresaId: string,
) => parametros.obterBoolean(empresaId, 'EMAIL_LEITURA_ATIVA', false);
