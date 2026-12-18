"use client";

import { useState } from "react";
import { Check, Clock, FileImage, TriangleAlert } from "lucide-react";
import type { EntregaNota, SituacaoEntrega } from "@plataforma/contracts";
import { cn } from "@/lib/utils";
import { dataCivilBr } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { avisoNotaAntiga, comprovanteDaNota, horaDaTransportadora } from "@/components/comercial/entrega-nota";
import { EntregaDaNota } from "@/components/crud/orcamento-entregas";

export interface Etapa {
  rotulo: string;
  feita: boolean;
  data?: string | null;
  alerta?: boolean;
}

/** A linha se preenche uma etapa por vez, da esquerda para a direita. */
const atraso = (i: number) => ({ animationDelay: `${i * 70}ms` });

/** Quando a nota foi emitida: a hora só existe no XML; sem ele, fica o dia. */
export function dataDaEmissao(nota: EntregaNota | undefined, emissao?: string | null) {
  if (nota?.emitidaEm) return horaDaTransportadora(nota.emitidaEm);
  const dia = nota?.dtEmissao ?? emissao;
  return dia ? dataCivilBr(dia) : null;
}

/** Da coleta à entrega, o trecho igual na venda e na compra. */
export function etapasDoTransporte(nota: EntregaNota | undefined, entregue: string): Etapa[] {
  const eventos = nota?.entregaEventos ?? [];
  const chegou = (...s: SituacaoEntrega[]) => !!nota?.entregaSituacao && s.includes(nota.entregaSituacao);
  const dia = (iso?: string | null) => (iso ? horaDaTransportadora(iso) : null);
  return [
    {
      rotulo: "Em trânsito",
      feita: chegou("em_transito", "ocorrencia", "saiu_entrega", "entregue"),
      data: dia(eventos[0]?.em),
    },
    chegou("ocorrencia")
      ? { rotulo: "Ocorrência", feita: false, alerta: true, data: dia(eventos.at(-1)?.em) }
      : {
          rotulo: "Saiu para entrega",
          feita: chegou("saiu_entrega", "entregue"),
          data: chegou("saiu_entrega") ? dia(eventos.at(-1)?.em) : null,
        },
    { rotulo: entregue, feita: chegou("entregue"), data: dia(nota?.entregueEm) },
  ];
}

/**
 * A régua da entrega, com o detalhe abrindo logo abaixo: a mesma no orçamento e
 * na nota de compra (usuário, 16/12/2026). `nota` é a que a régua mostra.
 */
export function TrilhaEntrega({
  etapas,
  nota,
  notas,
  rastreioDias,
  transportadora,
}: {
  etapas: Etapa[];
  nota: EntregaNota | undefined;
  notas: EntregaNota[];
  rastreioDias: number;
  transportadora?: string | null;
}) {
  const [aberto, setAberto] = useState(false);
  // Nota antiga e sem andamento: a régua ficaria parada para sempre; no lugar
  // dela, o motivo (pedido do usuário, 15/12/2026).
  const soAviso =
    notas.length > 0 && notas.every((n) => n.foraDoRastreio && !n.entregaEventos?.length);
  // O canhoto de cada nota à vista, sem abrir os detalhes (usuário, 17/12/2026).
  const canhotos = notas.flatMap((n) => {
    const url = comprovanteDaNota(n);
    return url ? [{ id: n.id, numero: n.numero, url }] : [];
  });
  return (
    <div className="space-y-2 rounded-lg border px-3 py-3">
      {soAviso ? (
        <p className="flex items-center gap-2 text-sm">
          <Clock className="size-4 shrink-0 text-muted-foreground" />
          {avisoNotaAntiga(rastreioDias, false)}
        </p>
      ) : (
        <ol className="flex">
          {etapas.map((e, i) => (
            <li
              key={e.rotulo}
              className="relative flex min-w-0 flex-1 flex-col items-center px-0.5 text-center"
            >
              {i > 0 && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-3.5 right-1/2 w-full border-t-2",
                    e.feita ? "trilha-linha border-success" : "border-dashed border-border",
                  )}
                  style={atraso(i)}
                />
              )}
              <span
                className={cn(
                  "relative z-10 flex size-7 items-center justify-center rounded-full border-2 bg-card",
                  e.feita && "trilha-etapa border-success bg-success text-white",
                  e.alerta && "trilha-etapa border-destructive text-destructive",
                )}
                style={atraso(i)}
              >
                {e.feita && <Check className="size-4" strokeWidth={3} />}
                {e.alerta && <TriangleAlert className="size-3.5" />}
              </span>
              <span
                className={cn(
                  "mt-1 text-xs leading-tight",
                  e.feita ? "font-medium" : "text-muted-foreground",
                  e.alerta && "font-medium text-destructive",
                )}
              >
                {e.rotulo}
                <span className="sr-only">{e.feita ? " (concluída)" : " (pendente)"}</span>
              </span>
              {e.data && <span className="text-xs text-muted-foreground">{e.data}</span>}
            </li>
          ))}
        </ol>
      )}
      {!soAviso && nota?.foraDoRastreio && (
        <p className="text-xs text-muted-foreground">
          {avisoNotaAntiga(rastreioDias, !!nota.entregaEventos?.length)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {transportadora}
          {nota?.ctes?.length ? ` · CT-e ${nota.ctes.map((c) => c.numero ?? c.chave).join(", ")}` : ""}
          {notas.length > 1 ? ` · ${notas.length} notas, mostrando a mais atrasada` : ""}
        </span>
        {notas.length > 0 && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            aria-expanded={aberto}
            onClick={() => setAberto((v) => !v)}
          >
            {aberto ? "Ocultar detalhes" : "Ver detalhes"}
          </Button>
        )}
      </div>
      {canhotos.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <FileImage className="size-3.5 text-muted-foreground" aria-hidden />
          {canhotos.map((c) => (
            <a
              key={c.id}
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline-offset-4 hover:underline"
            >
              {notas.length > 1 ? `Canhoto da nota ${c.numero.replace(/^0+/, "")}` : "Ver canhoto"}
            </a>
          ))}
        </div>
      )}
      {aberto && notas.map((n) => <EntregaDaNota key={n.id} nota={n} rastreioDias={rastreioDias} />)}
    </div>
  );
}
