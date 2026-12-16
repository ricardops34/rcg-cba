import type { ObjetivoOrigem, ObjetivoVendedorMes } from "@plataforma/contracts";
import { Card, CardContent } from "@/components/ui/card";
import { moeda, percentual } from "@/lib/formato";

export const ORIGEM_LABEL: Record<ObjetivoOrigem, string> = {
  manual: "Digitado",
  copia: "Cópia de período",
  realizado: "Calculado pelo realizado",
  automatico: "Cópia automática",
  integracao: "Integração",
};

const competencia = (mes: number, ano: number) => `${String(mes).padStart(2, "0")}/${ano}`;

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Quem criou: usuário, o próprio sistema ou a integração. */
function autor(o: ObjetivoVendedorMes) {
  if (o.origem === "automatico") return "Sistema (automático)";
  if (o.origem === "integracao") return "Integração";
  return o.criadoPorNome ?? "Não registrado";
}

/** Célula da listagem: como nasceu e quem fez. */
export function ObjetivoOrigemCelula({ objetivo: o }: { objetivo: ObjetivoVendedorMes }) {
  return (
    <div className="leading-tight">
      <div>{o.origem ? ORIGEM_LABEL[o.origem] : "Não registrada"}</div>
      <div className="text-xs text-muted-foreground">
        {autor(o)} · {dataHora(o.createdAt)}
      </div>
    </div>
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/** Registro completo no detalhe: autor, parâmetros do cálculo e alteração. */
export function ObjetivoOrigemCard({ objetivo: o }: { objetivo: ObjetivoVendedorMes }) {
  const p = o.origemParametros;
  const pelaVenda = o.origem === "realizado";
  return (
    <Card>
      <CardContent className="space-y-3">
        <h2 className="text-sm font-semibold">Registro do objetivo</h2>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Dado rotulo="Origem">{o.origem ? ORIGEM_LABEL[o.origem] : "Não registrada"}</Dado>
          <Dado rotulo="Criado por">{autor(o)}</Dado>
          <Dado rotulo="Criado em">{dataHora(o.createdAt)}</Dado>
          {p && (
            <>
              <Dado rotulo={pelaVenda ? "Período base" : "Copiado de"}>
                {competencia(p.mesOrigem, p.anoOrigem)}
              </Dado>
              <Dado rotulo={pelaVenda ? "Realizado no período" : "Meta de origem"}>
                {moeda(p.valorOrigem)}
              </Dado>
              <Dado rotulo={pelaVenda ? "Incremento" : "Reajuste"}>
                {percentual(p.percentual, 2)}
              </Dado>
              {p.modo && (
                <Dado rotulo="Tipo de cálculo">
                  {p.modo === "categoria" ? "Valor por categoria" : "Geral (valor do mês)"}
                </Dado>
              )}
              <Dado rotulo="Meta calculada">{moeda(p.valorCalculado)}</Dado>
            </>
          )}
          {o.alteradoEm && (
            <Dado rotulo="Última alteração">
              {o.alteradoPorNome ?? "Não registrado"} · {dataHora(o.alteradoEm)}
            </Dado>
          )}
        </dl>
        {p && p.valorCalculado !== o.valor && (
          <p className="text-sm text-muted-foreground">
            A meta foi alterada depois do cálculo: de {moeda(p.valorCalculado)} para {moeda(o.valor)}.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
