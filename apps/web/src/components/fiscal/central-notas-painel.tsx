"use client";

import type { ReactNode } from "react";
import { AlertTriangle, FileQuestion, FileWarning, Inbox, ShieldAlert, Stamp } from "lucide-react";
import type { DocumentoRecebidoAtencao, DocumentoRecebidoGrupo, DocumentoRecebidoResumo } from "@plataforma/contracts";
import { moeda } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export type FiltroPainel = { grupo: DocumentoRecebidoGrupo | undefined; atencao: DocumentoRecebidoAtencao | undefined };

const n = (v: number) => v.toLocaleString("pt-BR");

function Cartao({
  ativo,
  onClick,
  icone,
  rotulo,
  valor,
  detalhe,
  alerta,
  className,
  children,
}: {
  ativo: boolean;
  onClick: () => void;
  icone: ReactNode;
  rotulo: string;
  valor: string;
  detalhe: ReactNode;
  alerta?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Card
      className={cn(
        "gap-0 py-0 transition-shadow hover:shadow-md",
        ativo && "ring-2 ring-primary",
        alerta && "border-destructive/50 bg-destructive/5",
        className,
      )}
    >
      <CardContent className="flex h-full flex-col p-0">
        <button type="button" onClick={onClick} className="flex flex-1 flex-col items-start gap-1 p-4 text-left">
          <span
            className={cn(
              "flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground",
              alerta && "text-destructive",
            )}
          >
            {icone}
            {rotulo}
          </span>
          <span className={cn("text-2xl font-semibold tabular-nums", alerta && "text-destructive")}>{valor}</span>
          <span className="text-xs text-muted-foreground">{detalhe}</span>
        </button>
        {children}
      </CardContent>
    </Card>
  );
}

/**
 * Painel da Central de Notas: o que pede ação, em cartões que filtram a lista.
 * O primeiro mostra os não lançados com a idade em três faixas — quanto mais
 * velho, mais grave (crédito de imposto, conta a pagar sem nota).
 */
export function CentralNotasPainel({
  resumo,
  filtro,
  onFiltro,
}: {
  resumo: DocumentoRecebidoResumo | undefined;
  filtro: FiltroPainel;
  onFiltro: (f: FiltroPainel) => void;
}) {
  if (!resumo) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Skeleton className="h-36 lg:col-span-2" />
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-36" />
        ))}
      </div>
    );
  }

  const naoLancados = resumo.grupos.find((g) => g.grupo === "nao_lancado") ?? { quantidade: 0, valor: 0 };
  const faixas: { atencao: DocumentoRecebidoAtencao; rotulo: string; q: number; cor: string; texto: string }[] = [
    { atencao: "ate_7", rotulo: "Até 7 dias", q: resumo.idade.ate7.quantidade, cor: "bg-emerald-500", texto: "" },
    { atencao: "de_8_a_30", rotulo: "8 a 30 dias", q: resumo.idade.de8a30.quantidade, cor: "bg-amber-500", texto: "" },
    {
      atencao: "acima_30",
      rotulo: "Acima de 30",
      q: resumo.idade.acima30.quantidade,
      cor: "bg-destructive",
      texto: "text-destructive",
    },
  ];
  const totalFaixas = faixas.reduce((s, f) => s + f.q, 0);
  const marcar = (grupo: DocumentoRecebidoGrupo | undefined, atencao?: DocumentoRecebidoAtencao) => {
    const igual = filtro.grupo === grupo && filtro.atencao === atencao;
    // Clicar no cartão já ativo volta para a lista dos não lançados.
    onFiltro(igual ? { grupo: "nao_lancado", atencao: undefined } : { grupo, atencao });
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <Cartao
        className="sm:col-span-2"
        ativo={filtro.grupo === "nao_lancado" && !filtro.atencao}
        onClick={() => onFiltro({ grupo: "nao_lancado", atencao: undefined })}
        icone={<Inbox className="size-4" />}
        rotulo="Não lançados"
        valor={n(naoLancados.quantidade)}
        detalhe={`${moeda(naoLancados.valor)} emitidos contra a empresa e sem nota de entrada`}
      >
        <div className="space-y-2 px-4 pb-4">
          <div className="flex h-2 overflow-hidden rounded-full bg-muted">
            {totalFaixas > 0 &&
              faixas.map((f) => (
                <div key={f.atencao} className={f.cor} style={{ width: `${(f.q / totalFaixas) * 100}%` }} />
              ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {faixas.map((f) => (
              <button
                key={f.atencao}
                type="button"
                onClick={() => marcar("nao_lancado", f.atencao)}
                className={cn(
                  "flex items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-muted",
                  filtro.atencao === f.atencao && "bg-muted font-medium",
                )}
              >
                <span className={cn("size-2 shrink-0 rounded-full", f.cor)} />
                <span className="text-muted-foreground">{f.rotulo}</span>
                <span className={cn("ml-auto tabular-nums", f.texto)}>{n(f.q)}</span>
              </button>
            ))}
          </div>
        </div>
      </Cartao>

      <Cartao
        ativo={filtro.atencao === "ciencia_erro"}
        onClick={() => marcar(undefined, "ciencia_erro")}
        icone={<ShieldAlert className="size-4" />}
        rotulo="Ciência"
        valor={n(resumo.ciencia.erros)}
        alerta={resumo.ciencia.erros > 0}
        detalhe={
          resumo.ciencia.pendentes > 0
            ? `com erro · ${n(resumo.ciencia.pendentes)} a enviar`
            : "com erro na Ciência da Operação"
        }
      />

      <Cartao
        ativo={filtro.atencao === "sem_xml"}
        onClick={() => marcar("nao_lancado", "sem_xml")}
        icone={<FileQuestion className="size-4" />}
        rotulo="Sem XML"
        valor={n(resumo.semXml)}
        detalhe="não lançados só com o resumo"
      />

      <Cartao
        ativo={filtro.atencao === "cancelado_lancado"}
        onClick={() => marcar("cancelado", "cancelado_lancado")}
        icone={resumo.canceladosLancados > 0 ? <AlertTriangle className="size-4" /> : <FileWarning className="size-4" />}
        rotulo="Cancelado e lançado"
        valor={n(resumo.canceladosLancados)}
        alerta={resumo.canceladosLancados > 0}
        detalhe={resumo.canceladosLancados > 0 ? "a SEFAZ cancelou: estorne no ERP" : "nenhuma nota a estornar"}
      />

      <Cartao
        ativo={filtro.atencao === "pre_nota"}
        onClick={() => marcar("lancado", "pre_nota")}
        icone={<Stamp className="size-4" />}
        rotulo="Pré-nota"
        valor={n(resumo.preNota.quantidade)}
        detalhe={`${moeda(resumo.preNota.valor)} a classificar no ERP`}
      />
    </div>
  );
}
