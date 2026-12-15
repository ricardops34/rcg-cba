"use client";

import { useQuery } from "@tanstack/react-query";
import type { EntregaNota, EntregasOrcamento } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { Field, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { avisoNotaAntiga, EntregaDetalhe, horaDaTransportadora } from "@/components/comercial/entrega-nota";

/** Entrega das notas do orçamento; a trilha do topo e a aba usam a mesma. */
export function useEntregasOrcamento(orcamentoId: string, ativo: boolean) {
  return useQuery({
    queryKey: ["orcamentos", orcamentoId, "entregas"],
    queryFn: () => apiFetch<EntregasOrcamento>(`/orcamentos/${orcamentoId}/entregas`),
    enabled: ativo,
  });
}

/** Uma nota do pedido com o andamento da entrega. */
export function EntregaDaNota({
  nota,
  rastreioDias,
  rastreioDesligado,
}: {
  nota: EntregaNota;
  rastreioDias: number;
  rastreioDesligado?: boolean;
}) {
  return (
    <div className="space-y-2 rounded-lg border px-3 py-2.5">
      <p className="text-xs text-muted-foreground">
        Nota {nota.numero}
        {nota.serie ? `/${nota.serie}` : ""} ·{" "}
        {nota.emitidaEm ? horaDaTransportadora(nota.emitidaEm) : dataCivilBr(nota.dtEmissao)}
      </p>
      <EntregaDetalhe
        entrega={nota}
        rastreioDesligado={rastreioDesligado}
        avisoAntiga={
          nota.foraDoRastreio ? avisoNotaAntiga(rastreioDias, !!nota.entregaEventos?.length) : null
        }
      />
    </div>
  );
}

/**
 * Entrega do pedido: antes de faturar, a transportadora do pedido no ERP;
 * depois, a de cada nota, com o andamento.
 */
export function OrcamentoEntregas({
  orcamentoId,
  temNotas,
  transportadoraPedido,
}: {
  orcamentoId: string;
  temNotas: boolean;
  transportadoraPedido?: string | null;
}) {
  const { data, isLoading, isError } = useEntregasOrcamento(orcamentoId, temNotas);
  if (!temNotas && !transportadoraPedido) return null;

  return (
    <Field>
      <FieldLabel>Entrega</FieldLabel>
      {!temNotas && (
        <p className="text-sm">{transportadoraPedido} (transportadora do pedido, ainda não faturado)</p>
      )}
      {isLoading && <Skeleton className="h-16 w-full rounded-lg" />}
      {isError && (
        <p className="text-sm text-muted-foreground">Não foi possível carregar a entrega das notas.</p>
      )}
      {data?.notas.length === 0 && (
        <p className="text-sm text-muted-foreground">
          As notas deste pedido ainda não chegaram à plataforma.
        </p>
      )}
      {data?.notas.map((nota) => (
        // Nota com transportadora e sem acompanhamento: só com o rastreio desligado.
        <EntregaDaNota
          key={nota.id}
          nota={nota}
          rastreioDias={data.rastreioDias}
          rastreioDesligado={!data.acompanhar}
        />
      ))}
    </Field>
  );
}
