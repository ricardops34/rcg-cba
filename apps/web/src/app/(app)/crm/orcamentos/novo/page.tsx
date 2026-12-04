"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useOrcamentoJanelaStore } from "@/stores/orcamento-janela-store";
import OrcamentosPage from "../page";

/**
 * Endereço de "novo orçamento" (atalhos, lead, tour): abre o orçamento na
 * janela flutuante, com a listagem por baixo. Fechar a janela volta o
 * endereço para a listagem (ver `OrcamentoJanela`).
 */
export default function NovoOrcamentoPage() {
  const searchParams = useSearchParams();
  const clienteId = searchParams.get("clienteId");
  const leadId = searchParams.get("lead");
  const abrir = useOrcamentoJanelaStore((s) => s.abrir);

  useEffect(() => {
    abrir({ modo: "novo", clienteId, leadId });
  }, [abrir, clienteId, leadId]);

  return <OrcamentosPage />;
}
