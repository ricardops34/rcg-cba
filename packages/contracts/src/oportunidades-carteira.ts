import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";

/**
 * Oportunidades da carteira (pedido do usuário, 03/12/2026): a lista dos
 * clientes que o resumo por e-mail só conta (LGPD: o nome fica no sistema).
 * O recorte é a carteira de quem pede (vendedor: a dele; supervisão: a equipe).
 */
export const OPORTUNIDADE_TIPOS = ["chance", "risco", "comodato"] as const;
export type OportunidadeTipo = (typeof OPORTUNIDADE_TIPOS)[number];
export const OPORTUNIDADE_TIPO_LABEL: Record<OportunidadeTipo, string> = {
  chance: "Chance de compra",
  risco: "Risco de perda",
  comodato: "Comodato sem venda",
};

export const oportunidadesCarteiraQuerySchema = z.object({
  tipo: z.enum(OPORTUNIDADE_TIPOS),
  /** Vazio = toda a carteira de quem pede. */
  vendedorIds: vendedorIdsSchema,
});
export type OportunidadesCarteiraQuery = z.infer<typeof oportunidadesCarteiraQuerySchema>;

export interface OportunidadeCliente {
  clienteId: string;
  /** Razão social do cadastro (padrão da Posição de Cliente). */
  nome: string;
  codigoErp: string | null;
  municipio: string | null;
  uf: string | null;
  vendedorNome: string | null;
  ultimaCompra: string | null;
  diasSemComprar: number | null;
  /** Intervalo médio entre compras, em dias (chance e risco). */
  ciclo: number | null;
  /** Compras (dias distintos) nos últimos 12 meses. */
  compras: number | null;
  valor12m: number | null;
  /** Chance: o valor médio de uma compra. Risco: quanto comprava por mês. */
  valor: number | null;
  /** Comodato: sem compra na janela e/ou sem comprar os produtos do equipamento. */
  semCompra?: boolean;
  semAplicaveis?: boolean;
}

export interface OportunidadesCarteira {
  tipo: OportunidadeTipo;
  /** Janela de "não atendido" (a mesma da cobertura do resumo). */
  janelaDias: number;
  clientes: OportunidadeCliente[];
  /** Clientes ativos da carteira (no comodato: os que têm equipamento). */
  carteira: number;
  /** Por que os outros não estão na lista: "4 compraram menos de 3 vezes". */
  fora: { motivo: string; clientes: number }[];
  /** Explicação do critério, para a tela. */
  criterio: string;
}
