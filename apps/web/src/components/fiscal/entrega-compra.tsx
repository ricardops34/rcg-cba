"use client";

import { useQuery } from "@tanstack/react-query";
import type { EntregaCompra } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { dataDaEmissao, etapasDoTransporte, TrilhaEntrega } from "@/components/comercial/trilha-entrega";

/**
 * Régua da entrega da nota de compra, na Central de Notas e em Notas de
 * Entrada. Sem transportadora, com entrega do próprio fornecedor ou com o
 * rastreio desligado, não aparece (decidido na API).
 */
export function EntregaCompraTrilha({ recurso, id }: { recurso: "central-notas" | "notas-entrada"; id: string }) {
  const { data } = useQuery({
    queryKey: [recurso, id, "entrega"],
    queryFn: () => apiFetch<EntregaCompra>(`/${recurso}/${id}/entrega`),
  });
  const nota = data?.notas[0];
  if (!data?.acompanhar || !nota) return null;
  return (
    <TrilhaEntrega
      etapas={[
        { rotulo: "Nota emitida", feita: true, data: dataDaEmissao(nota) },
        ...etapasDoTransporte(nota, "Entregue"),
        {
          rotulo: "Entrada no ERP",
          feita: !!data.entrada,
          data: data.entrada?.em ? dataCivilBr(data.entrada.em) : null,
        },
      ]}
      nota={nota}
      notas={data.notas}
      rastreioDias={data.rastreioDias}
      transportadora={nota.transportadoraNome}
    />
  );
}
