import { z } from "zod";
import { ENTREGAS_MAX_DIAS } from "./entrega";

// Dashboard de documentos recebidos e lançados
// (docs/planos/2026-12-15-dashboards-administrativo.md).

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data AAAA-MM-DD");

/** Período de emissão do documento. */
export const documentoPainelQuerySchema = z
  .object({ de: dataIso, ate: dataIso })
  .refine((q) => q.de <= q.ate, { message: "A data inicial é maior que a final", path: ["ate"] })
  .refine((q) => Date.parse(q.ate) - Date.parse(q.de) <= ENTREGAS_MAX_DIAS * 86_400_000, {
    message: "Escolha um período de até um ano",
    path: ["de"],
  });
export type DocumentoPainelQuery = z.infer<typeof documentoPainelQuerySchema>;

export const DOCUMENTO_PAINEL_TIPOS = ["nfe", "cte", "nfse"] as const;
export type DocumentoPainelTipo = (typeof DOCUMENTO_PAINEL_TIPOS)[number];
export const DOCUMENTO_PAINEL_TIPO_LABEL: Record<DocumentoPainelTipo, string> = {
  nfe: "NF-e",
  cte: "CT-e",
  nfse: "NFS-e",
};

export interface PainelContagem {
  quantidade: number;
  valor: number;
}

/**
 * Lançado = nota de entrada no ERP. A lançar = está na Central de Notas e não
 * foi lançado. Os dois não se repetem: somados, são os recebidos.
 */
export interface PainelMedida {
  lancados: PainelContagem;
  aLancar: PainelContagem;
  /** Soma dos dias da emissão ao lançamento, e de quantos documentos. */
  diasAteLancar: number;
  comDias: number;
}

export interface PainelLinha extends PainelMedida {
  tipo: DocumentoPainelTipo;
  /** AAAA-MM da emissão. */
  mes: string;
}

export interface PainelParticipante extends PainelMedida {
  tipo: DocumentoPainelTipo;
  /** CNPJ ou, sem ele, o nome. */
  chave: string;
  codigoErp: string | null;
  nome: string;
}

/** O que falta lançar, por idade desde a emissão. */
export interface PainelIdade {
  tipo: DocumentoPainelTipo;
  ate7: PainelContagem;
  de8a30: PainelContagem;
  acima30: PainelContagem;
  /** Da NF-e a lançar, as que já estão no ERP como pré-nota. */
  preNota: PainelContagem;
}

export interface DocumentoPainel {
  meses: PainelLinha[];
  participantes: PainelParticipante[];
  idades: PainelIdade[];
  /** Cancelados na SEFAZ e ignorados na Central: fora das contas. */
  cancelados: Record<DocumentoPainelTipo, number>;
  ignorados: Record<DocumentoPainelTipo, number>;
  /** Lançados de outras espécies (energia, telefone, cupom…): só informados. */
  outros: PainelContagem;
}
