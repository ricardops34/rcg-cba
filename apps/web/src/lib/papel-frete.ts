import type { FretePapel } from "@plataforma/contracts";

/** Filtro rápido de Fretes e do Dashboard de Fretes: abre nas vendas. */
export const PAPEIS_FRETE: Record<FretePapel, string> = {
  venda: "CT-e de vendas",
  compra: "CT-e de compras",
  todos: "Todos os CT-e",
};

/** Quem está na outra ponta da nota, no singular e no plural. */
export const PARCEIRO_DO_FRETE: Record<FretePapel, { um: string; varios: string }> = {
  venda: { um: "cliente", varios: "clientes" },
  compra: { um: "fornecedor", varios: "fornecedores" },
  todos: { um: "cliente ou fornecedor", varios: "clientes e fornecedores" },
};
