import type { PedidoCompraSituacao } from "@plataforma/contracts";

export const SITUACAO_PEDIDO_COMPRA: { value: PedidoCompraSituacao; label: string }[] = [
  { value: "aberto", label: "Em aberto" },
  { value: "parcial", label: "Atendido parcialmente" },
  { value: "atendido", label: "Atendido" },
];

export const SITUACAO_PEDIDO_COMPRA_LABEL = Object.fromEntries(
  SITUACAO_PEDIDO_COMPRA.map((s) => [s.value, s.label]),
) as Record<PedidoCompraSituacao, string>;

export const SITUACAO_PEDIDO_COMPRA_VARIANT: Record<PedidoCompraSituacao, "default" | "secondary" | "outline"> = {
  aberto: "default",
  parcial: "secondary",
  atendido: "outline",
};
