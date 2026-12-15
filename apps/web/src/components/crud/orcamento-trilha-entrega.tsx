"use client";

import { useState } from "react";
import { Check, Clock, TriangleAlert } from "lucide-react";
import {
  ORDEM_ATENCAO_ENTREGA,
  type EntregaNota,
  type Orcamento,
  type SituacaoEntrega,
} from "@plataforma/contracts";
import { cn } from "@/lib/utils";
import { dataCivilBr } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { avisoNotaAntiga, horaDaTransportadora } from "@/components/comercial/entrega-nota";
import { EntregaDaNota, useEntregasOrcamento } from "@/components/crud/orcamento-entregas";

interface Etapa {
  rotulo: string;
  feita: boolean;
  data?: string | null;
  alerta?: boolean;
}

/** A linha se preenche uma etapa por vez, da esquerda para a direita. */
const atraso = (i: number) => ({ animationDelay: `${i * 70}ms` });

/** A nota que mais pede atenção: o pedido só está entregue quando todas foram. */
function notaDaTrilha(notas: EntregaNota[]): EntregaNota | undefined {
  for (const situacao of ORDEM_ATENCAO_ENTREGA) {
    const nota = notas.find((n) => n.entregaSituacao === situacao);
    if (nota) return nota;
  }
  return notas[0];
}

function montarEtapas(registro: Orcamento, nota: EntregaNota | undefined): Etapa[] {
  const emissao = nota?.dtEmissao ?? registro.notasErp?.[0]?.emissao ?? null;
  const etapas: Etapa[] = [
    // Aprovado e ainda sem pedido no ERP: realizado só quando o pedido existe.
    { rotulo: "Pedido realizado", feita: !!(registro.codigoErp || registro.situacaoErp) },
    {
      rotulo: registro.situacaoErp === "faturado_parcial" ? "Faturado em parte" : "Faturado",
      feita: !!emissao,
      // A hora só existe no XML da nota; sem ele, fica o dia.
      data: nota?.emitidaEm
        ? horaDaTransportadora(nota.emitidaEm)
        : emissao
          ? dataCivilBr(emissao)
          : null,
    },
  ];
  const situacao = nota?.entregaSituacao ?? null;
  if (situacao === null) return [...etapas, { rotulo: "Entrega", feita: false }];
  // Ninguém confirma a retirada: a etapa fica em aberto.
  if (situacao === "retira") return [...etapas, { rotulo: "Cliente retira", feita: false }];

  const eventos = nota?.entregaEventos ?? [];
  const chegou = (...s: SituacaoEntrega[]) => s.includes(situacao);
  const dia = (iso?: string | null) => (iso ? horaDaTransportadora(iso) : null);
  return [
    ...etapas,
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
    { rotulo: "Pedido entregue", feita: chegou("entregue"), data: dia(nota?.entregueEm) },
  ];
}

/**
 * Trilha do pedido no topo do orçamento, para o vendedor acompanhar sem abrir
 * aba (pedido do usuário, 13/12/2026). O detalhe abre logo abaixo: levar à aba
 * deixava a entrega fora da parte visível e parecia não funcionar. Só depois
 * de aprovado e enquanto o pedido existir; entrega própria, sem transportadora
 * ou rastreio desligado não têm trilha (`acompanhar`, decidido na API).
 */
export function OrcamentoTrilhaEntrega({ registro }: { registro: Orcamento }) {
  const [aberto, setAberto] = useState(false);
  const visivel =
    registro.status === "aprovado" &&
    registro.situacaoErp !== "cancelado" &&
    !!(registro.codigoErp || registro.situacaoErp);
  const { data } = useEntregasOrcamento(registro.id, visivel);
  if (!visivel || !data?.acompanhar) return null;

  const notas = data.notas.filter((n) => n.entregaSituacao !== "propria");
  const nota = notaDaTrilha(notas);
  // Nota antiga e sem andamento: a trilha ficaria parada em Faturado para
  // sempre; no lugar dela, o motivo (pedido do usuário, 15/12/2026).
  const soAviso =
    notas.length > 0 && notas.every((n) => n.foraDoRastreio && !n.entregaEventos?.length);
  const etapas = montarEtapas(registro, nota);
  const transportadora = nota?.transportadoraNome ?? registro.transportadoraNome;
  return (
    <div className="mb-3 space-y-2 rounded-lg border px-3 py-3">
      {soAviso ? (
        <p className="flex items-center gap-2 text-sm">
          <Clock className="size-4 shrink-0 text-muted-foreground" />
          {avisoNotaAntiga(data.rastreioDias, false)}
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
          {avisoNotaAntiga(data.rastreioDias, !!nota.entregaEventos?.length)}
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
      {aberto && notas.map((n) => <EntregaDaNota key={n.id} nota={n} rastreioDias={data.rastreioDias} />)}
    </div>
  );
}
