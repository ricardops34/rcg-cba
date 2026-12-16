import { z } from "zod";
import { ENTREGAS_MAX_DIAS, type EntregaLinha } from "./entrega";

// Administrativo > Fretes (docs/planos/2026-12-15-fretes-contratados.md): os CT-e
// pagos pela empresa, das vendas ou das compras. Nada disto é gravado: sai dos
// CT-e da Central de Notas e das notas transportadas.

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD");

/** Fretes das vendas (inclui o CT-e que não cita nota), das compras ou os dois. */
export const fretePapelSchema = z.enum(["venda", "compra", "todos"]);
export type FretePapel = z.infer<typeof fretePapelSchema>;

/** Emissão do CT-e; nas notas sem CT-e, a emissão da nota. */
export const fretesQuerySchema = z
  .object({
    de: dataIso,
    ate: dataIso,
    /** `chave` de FreteTransportadora. */
    transportadora: z.string().trim().min(1).max(200).optional(),
    /** Ausente = venda. */
    papel: fretePapelSchema.optional(),
  })
  .refine((q) => q.de <= q.ate, { message: "A data inicial é maior que a final", path: ["ate"] })
  .refine((q) => Date.parse(q.ate) - Date.parse(q.de) <= ENTREGAS_MAX_DIAS * 86_400_000, {
    message: "Escolha um período de até um ano",
    path: ["de"],
  });
export type FretesQuery = z.infer<typeof fretesQuerySchema>;

/**
 * A outra ponta da nota: na venda, quem recebe; na compra, o fornecedor. Só o
 * cliente tem `id`.
 */
export interface FreteParceiro {
  id: string | null;
  codigoErp: string | null;
  nome: string;
  municipio: string | null;
  uf: string | null;
}

export interface FreteNota {
  numero: string;
  /** A nota de saída; nulo na compra ou quando a nota não está na plataforma. */
  id: string | null;
  /** Compra: a NF-e na Central de Notas. */
  documentoId?: string | null;
  /** Nulo: a nota não está na plataforma. */
  valor: number | null;
  parceiro: FreteParceiro | null;
}

/**
 * O que o CT-e declara da carga; nulo quando nenhum informou. `freteKg` é o
 * frete dos que informaram o peso, por quilo.
 */
export interface FreteCarga {
  pesoKg: number | null;
  volumes: number | null;
  cubagemM3: number | null;
  freteKg: number | null;
}

export interface FreteCte extends FreteCarga {
  id: string;
  numero: string;
  serie: string | null;
  /** Data civil AAAA-MM-DD. */
  dtEmissao: string;
  transportadoraChave: string;
  transportadoraNome: string;
  /** Vazio: o CT-e não cita nota nenhuma (complemento, por exemplo). */
  notas: FreteNota[];
  vlrFrete: number;
  /** Soma das notas; nula se alguma não está na plataforma. */
  vlrNotas: number | null;
  percFrete: number | null;
  /** Outros CT-e da mesma transportadora para as mesmas notas: possível cobrança dupla. */
  repetidoCom: string[];
  /** Tem documento de entrada no ERP. */
  lancado: boolean;
}

export interface FreteTransportadora extends FreteCarga {
  chave: string;
  nome: string;
  documento: string | null;
  ctes: number;
  notas: number;
  vlrFrete: number;
  mediaCte: number;
  vlrNotas: number;
  percFrete: number | null;
  repetidos: number;
}

export interface FreteCliente extends FreteCarga {
  chave: string;
  /** Nulo: CT-e sem nota, ou nota que não está na plataforma. Na compra, o fornecedor. */
  parceiro: FreteParceiro | null;
  notas: number;
  vlrFrete: number;
  vlrNotas: number;
  percFrete: number | null;
}

export interface FreteMes extends FreteCarga {
  /** AAAA-MM. */
  mes: string;
  ctes: number;
  vlrFrete: number;
  /** As notas transportadas nos CT-e do mês. */
  vlrNotas: number;
  percFrete: number | null;
}

/** Nota com frete por conta da empresa e transportadora, sem CT-e recebido. */
export interface FreteNotaSemCte {
  notaId: string;
  numero: string;
  serie: string | null;
  dtEmissao: string;
  dias: number;
  parceiro: FreteParceiro | null;
  transportadoraChave: string;
  transportadoraNome: string;
  vlrNota: number;
}

export interface FretesResultado {
  ctes: FreteCte[];
  /** Todas do período, mesmo com uma escolhida no filtro. */
  transportadoras: FreteTransportadora[];
  clientes: FreteCliente[];
  meses: FreteMes[];
  semCte: FreteNotaSemCte[];
  vlrFrete: number;
  /**
   * Só as notas transportadas, cada uma uma vez: é a base do percentual do
   * frete, nunca o faturamento total (usuário, 16/12/2026).
   */
  vlrNotas: number;
  percFrete: number | null;
}

/**
 * Administrativo > Dashboard de Fretes: as entregas das vendas (atraso,
 * ocorrência, prazo) e o custo delas, da empresa inteira.
 */
export interface DashboardFretes {
  entregas: EntregaLinha[];
  fretes: FretesResultado;
  /** Para o filtro: todas do período, das notas e dos CT-e. */
  transportadoras: { chave: string; nome: string }[];
  rastreioAtivo: boolean;
}
