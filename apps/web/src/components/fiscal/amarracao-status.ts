import type { AmarracaoSituacaoErp } from "@plataforma/contracts";

export const SITUACAO_AMARRACAO: { value: AmarracaoSituacaoErp; label: string }[] = [
  { value: "sincronizada", label: "No ERP" },
  { value: "pendente", label: "Aguardando ERP" },
  { value: "erro", label: "Recusada pelo ERP" },
];

export const SITUACAO_AMARRACAO_LABEL = Object.fromEntries(
  SITUACAO_AMARRACAO.map((s) => [s.value, s.label]),
) as Record<AmarracaoSituacaoErp, string>;

export const SITUACAO_AMARRACAO_VARIANT: Record<AmarracaoSituacaoErp, "default" | "outline" | "destructive"> = {
  sincronizada: "outline",
  pendente: "default",
  erro: "destructive",
};
