import {
  EMAIL_ENVIADO_STATUS_LABEL,
  type EmailEnviado,
  type EmailEnviadoStatus,
} from "@plataforma/contracts";
import { Badge } from "@/components/ui/badge";

const COR_STATUS: Record<
  EmailEnviadoStatus,
  "default" | "secondary" | "outline" | "destructive"
> = {
  enviando: "outline",
  enviado: "secondary",
  aberto: "default",
  lido: "default",
  respondido: "default",
  devolvido: "destructive",
  falhou: "destructive",
  sem_email: "outline",
};

const dataHora = (v: string) => new Date(v).toLocaleString("pt-BR");

/** Situação do e-mail, com a data da leitura ou da devolução e o motivo da falha. */
export const EmailSituacao = ({ e }: { e: EmailEnviado }) => (
  <div className="space-y-1">
    <Badge variant={COR_STATUS[e.status]}>{EMAIL_ENVIADO_STATUS_LABEL[e.status]}</Badge>
    {e.statusEm && <p className="text-xs text-muted-foreground">{dataHora(e.statusEm)}</p>}
    {e.erro && (
      <p className="max-w-64 text-xs whitespace-normal text-muted-foreground">{e.erro}</p>
    )}
  </div>
);

/** O que cada situação quer dizer, no pé das listas de e-mails. */
export const EmailSituacaoLegenda = () => (
  <p className="text-xs text-muted-foreground">
    Enviado quer dizer que o servidor de e-mail aceitou a mensagem; não confirma a entrega nem a
    leitura. Aberto quer dizer que a imagem do e-mail foi carregada: é um indício, porque alguns
    programas bloqueiam a imagem e outros a carregam sozinhos. Sem essa marca, o e-mail pode ter
    sido lido.
  </p>
);
