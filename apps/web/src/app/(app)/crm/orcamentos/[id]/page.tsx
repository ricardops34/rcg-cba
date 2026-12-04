"use client";

import { useEffect } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useOrcamentoJanelaStore } from "@/stores/orcamento-janela-store";
import OrcamentosPage from "../page";

/**
 * Endereço de um orçamento (sino, agenda, links do assistente): abre o
 * orçamento na janela flutuante, com a listagem por baixo. `?copiar=1` abre a
 * cópia; `?aba=` escolhe a aba inicial (o aviso de desconto abre em
 * "integracao").
 */
export default function EditarOrcamentoPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const copiar = searchParams.get("copiar") === "1";
  const aba = searchParams.get("aba");
  const abrir = useOrcamentoJanelaStore((s) => s.abrir);

  useEffect(() => {
    abrir(copiar ? { modo: "copiar", id } : { modo: "editar", id, aba });
  }, [abrir, id, copiar, aba]);

  return <OrcamentosPage />;
}
