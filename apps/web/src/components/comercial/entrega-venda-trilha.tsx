"use client";

import { useQuery } from "@tanstack/react-query";
import { ORDEM_ATENCAO_ENTREGA, type EntregaNota, type EntregasOrcamento } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataDaEmissao, etapasDoTransporte, TrilhaEntrega, type Etapa } from "@/components/comercial/trilha-entrega";

/** A nota que mais pede atenção: só está tudo entregue quando todas foram. */
export function notaDaTrilha(notas: EntregaNota[]): EntregaNota | undefined {
  for (const situacao of ORDEM_ATENCAO_ENTREGA) {
    const nota = notas.find((n) => n.entregaSituacao === situacao);
    if (nota) return nota;
  }
  return notas[0];
}

/** Entrega de notas de venda (Nota de Saída e CT-e), na régua do orçamento. */
export function useEntregaVenda(url: string | null) {
  return useQuery({
    queryKey: ["entrega-venda", url],
    queryFn: () => apiFetch<EntregasOrcamento>(url!),
    enabled: !!url,
  });
}

/**
 * A régua do orçamento para uma nota ou para as notas de um CT-e (usuário,
 * 17/12/2026). `primeira` é a etapa antes do transporte: a emissão da nota ou
 * a do CT-e. Sem o que acompanhar, não aparece.
 */
export function EntregaVendaTrilha({
  data,
  primeira,
}: {
  data: EntregasOrcamento | undefined;
  primeira: (nota: EntregaNota | undefined) => Etapa;
}) {
  if (!data?.acompanhar) return null;
  const notas = data.notas.filter((n) => n.entregaSituacao !== "propria");
  const nota = notaDaTrilha(notas);
  return (
    <TrilhaEntrega
      etapas={[primeira(nota), ...etapasDoTransporte(nota, "Entregue")]}
      nota={nota}
      notas={notas}
      rastreioDias={data.rastreioDias}
      transportadora={nota?.transportadoraNome}
    />
  );
}

export const etapaNotaEmitida = (nota: EntregaNota | undefined): Etapa => ({
  rotulo: "Faturado",
  feita: true,
  data: dataDaEmissao(nota),
});
