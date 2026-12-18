"use client";

import { dataCivilBr } from "@/lib/data";
import { EntregaVendaTrilha, useEntregaVenda } from "@/components/comercial/entrega-venda-trilha";

/**
 * Régua da entrega no CT-e, a mesma do orçamento: o andamento das notas que ele
 * transporta (usuário, 17/12/2026). Com várias, mostra a mais atrasada.
 */
export function CteEntregaTrilha({ id, emissao }: { id: string; emissao: string | null }) {
  const { data } = useEntregaVenda(`/central-notas/${id}/entrega`);
  return (
    <EntregaVendaTrilha
      data={data}
      primeira={() => ({
        rotulo: "CT-e emitido",
        feita: true,
        data: emissao ? dataCivilBr(emissao) : null,
      })}
    />
  );
}
