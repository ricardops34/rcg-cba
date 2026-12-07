"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lightbulb } from "lucide-react";
import type { LeadSugestao } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { moeda } from "@/lib/formato";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const VISIVEIS = 5;

/**
 * O que oferecer ao lead: produtos que os clientes das mesmas atividades
 * (CNAE) compram — a principal primeiro, as secundárias como complemento.
 */
export function LeadSugestaoSecao({ leadId }: { leadId: string }) {
  const [todos, setTodos] = useState(false);
  const { data, isLoading, isError } = useQuery({
    // Fora da chave "leads": registrar contato ou anotar não refaz o cálculo.
    queryKey: ["lead-sugestao", leadId],
    queryFn: () => apiFetch<LeadSugestao>(`/leads/${leadId}/sugestao`),
    staleTime: 10 * 60_000,
  });
  const itens = data?.itens ?? [];
  const visiveis = todos ? itens : itens.slice(0, VISIVEIS);

  return (
    <section className="space-y-2 rounded-lg border p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <Lightbulb className="size-4" />O que oferecer
      </p>
      {isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : isError ? (
        <p className="text-sm text-muted-foreground">Não foi possível carregar a sugestão.</p>
      ) : itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">{data?.aviso}</p>
      ) : (
        <>
          <ul className="divide-y">
            {visiveis.map((s) => (
              <li key={s.produtoId} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm break-words">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">
                      {s.codigoErp}
                    </span>
                    {s.descricao}
                    {s.base === "secundaria" && (
                      <Badge variant="outline" className="ml-2 font-normal">
                        Atividade secundária
                      </Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">{s.motivo}</p>
                </div>
                <span className="shrink-0 text-right text-sm tabular-nums">
                  {s.precoTabelaCliente ? moeda(s.precoTabelaCliente) : "—"}
                </span>
              </li>
            ))}
          </ul>
          {itens.length > VISIVEIS && (
            <Button size="xs" variant="ghost" onClick={() => setTodos(!todos)}>
              {todos ? "Ver menos" : `Ver todos (${itens.length})`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
