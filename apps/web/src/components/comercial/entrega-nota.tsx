import { SITUACAO_ENTREGA_LABEL, type EntregaNota, type SituacaoEntrega } from "@plataforma/contracts";
import { assetUrl } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { Badge } from "@/components/ui/badge";

type Entrega = Pick<
  EntregaNota,
  | "transportadoraNome"
  | "entregaSituacao"
  | "entregueEm"
  | "rastreioEm"
  | "rastreioErro"
  | "entregaEventos"
  | "entregaCanhoto"
  | "entregaAgendadaEm"
  | "ctes"
>;

const COR: Record<SituacaoEntrega, React.ComponentProps<typeof Badge>["variant"]> = {
  propria: "outline",
  retira: "outline",
  aguardando: "secondary",
  em_transito: "secondary",
  saiu_entrega: "default",
  ocorrencia: "destructive",
  entregue: "success",
};

/**
 * Hora informada pela transportadora: é local e sem fuso (ou gravada como se
 * fosse UTC), então sai como está escrita, sem converter.
 */
export function horaDaTransportadora(iso: string) {
  const [data, hora] = iso.split("T");
  const [a, m, d] = data.split("-");
  return `${d}/${m}/${a}${hora ? ` ${hora.slice(0, 5)}` : ""}`;
}

/** Nota em aberto que passou do período do rastreio. */
export function avisoNotaAntiga(dias: number, temAndamento: boolean) {
  return temAndamento
    ? `Última situação informada: o rastreio só consulta notas de até ${dias} dias, e esta já passou disso.`
    : `Nota antiga, sem andamento da entrega: o rastreio só consulta notas de até ${dias} dias.`;
}

export function BadgeEntrega({ situacao }: { situacao: SituacaoEntrega | null }) {
  if (!situacao) return <span className="text-muted-foreground">—</span>;
  return <Badge variant={COR[situacao]}>{SITUACAO_ENTREGA_LABEL[situacao]}</Badge>;
}

/** Quem entrega, a situação e a linha do tempo da transportadora. */
/**
 * Comprovante da entrega: a foto do canhoto guardada na plataforma (vinda do
 * aviso, do rastreio ou do e-mail de fatura) vale mais que o link da
 * transportadora, que expira.
 */
export function comprovanteDaNota(entrega: Pick<EntregaNota, "entregaCanhoto" | "entregaEventos">) {
  return (
    assetUrl(entrega.entregaCanhoto) ??
    [...(entrega.entregaEventos ?? [])].reverse().find((e) => e.comprovante?.startsWith("https://"))
      ?.comprovante ??
    null
  );
}

export function EntregaDetalhe({
  entrega,
  rastreioDesligado = false,
  avisoAntiga,
}: {
  entrega: Entrega;
  /** A empresa não consulta as transportadoras: o andamento não vai chegar. */
  rastreioDesligado?: boolean;
  /** Nota antiga demais para ser consultada (`avisoNotaAntiga`). */
  avisoAntiga?: string | null;
}) {
  const eventos = [...(entrega.entregaEventos ?? [])].reverse();
  const comprovante = comprovanteDaNota(entrega);
  const recebedor = eventos.find((e) => e.recebedor)?.recebedor;
  const porTransportadora =
    !!entrega.entregaSituacao && !["propria", "retira"].includes(entrega.entregaSituacao);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <BadgeEntrega situacao={entrega.entregaSituacao} />
        <span>{entrega.transportadoraNome ?? "Transportadora não informada na nota"}</span>
      </div>
      {entrega.ctes?.map((cte) => (
        <p key={cte.chave} className="text-sm">
          CT-e {cte.numero ?? cte.chave}
          {cte.dtEmissao ? `, emitido em ${dataCivilBr(cte.dtEmissao)}` : ""}
          {cte.emitenteNome ? ` por ${cte.emitenteNome}` : ""}
        </p>
      ))}
      {!entrega.entregueEm && entrega.entregaAgendadaEm && (
        <p className="text-sm">Entrega agendada para {horaDaTransportadora(entrega.entregaAgendadaEm)}</p>
      )}
      {entrega.entregueEm && (
        <p className="text-sm">
          Entregue em {horaDaTransportadora(entrega.entregueEm)}
          {recebedor ? `, recebido por ${recebedor}` : ""}
          {comprovante && (
            <>
              {" · "}
              <a
                href={comprovante}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline-offset-4 hover:underline"
              >
                Ver comprovante
              </a>
            </>
          )}
        </p>
      )}
      {!entrega.entregueEm && comprovante && (
        <p className="text-sm">
          <a
            href={comprovante}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline-offset-4 hover:underline"
          >
            Ver comprovante de entrega
          </a>
        </p>
      )}
      {eventos.length > 0 && (
        <ol className="space-y-2 border-l pl-4">
          {eventos.map((e, i) => (
            <li key={`${e.em}-${i}`} className="text-sm">
              <p className={i === 0 ? "font-medium" : undefined}>{e.descricao}</p>
              <p className="text-xs text-muted-foreground">
                {[horaDaTransportadora(e.em), e.cidade].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ol>
      )}
      {porTransportadora && eventos.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {avisoAntiga ??
            entrega.rastreioErro ??
            (entrega.rastreioEm
              ? "A transportadora ainda não informou o andamento desta nota."
              : rastreioDesligado
                ? "O rastreio das transportadoras está desligado nesta empresa. O administrador liga em Administração > Parâmetros (RASTREIO_ENTREGA_ATIVO)."
                : "O andamento desta nota ainda não foi consultado.")}
        </p>
      )}
      {avisoAntiga && eventos.length > 0 && (
        <p className="text-xs text-muted-foreground">{avisoAntiga}</p>
      )}
      {porTransportadora && entrega.rastreioEm && (
        <p className="text-xs text-muted-foreground">
          Última consulta em {new Date(entrega.rastreioEm).toLocaleString("pt-BR")}
        </p>
      )}
    </div>
  );
}
