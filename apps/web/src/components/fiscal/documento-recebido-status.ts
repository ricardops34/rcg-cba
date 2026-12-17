import type { DocumentoRecebidoGrupo, DocumentoRecebidoModelo, DocumentoRecebidoOrigem } from "@plataforma/contracts";

// Central de Notas: grupos do acompanhamento, na ordem da tela (o que mais
// importa primeiro).
export const GRUPOS_DOCUMENTO: { value: DocumentoRecebidoGrupo; label: string }[] = [
  { value: "nao_lancado", label: "Não lançados" },
  { value: "lancado", label: "Lançados" },
  { value: "cancelado", label: "Cancelados" },
  { value: "ignorado", label: "Ignorados" },
];

export const GRUPO_DOCUMENTO_LABEL: Record<DocumentoRecebidoGrupo, string> = {
  nao_lancado: "Não lançado",
  lancado: "Lançado",
  cancelado: "Cancelado",
  ignorado: "Ignorado",
};

export const GRUPO_DOCUMENTO_VARIANT: Record<
  DocumentoRecebidoGrupo,
  "default" | "secondary" | "outline" | "destructive"
> = {
  nao_lancado: "default",
  lancado: "secondary",
  cancelado: "destructive",
  ignorado: "outline",
};

export const MODELO_DOCUMENTO_LABEL: Record<DocumentoRecebidoModelo, string> = {
  "55": "NF-e",
  "57": "CT-e",
  "67": "CT-e OS",
  NFSE: "NFS-e",
};

/** O nome do impresso de cada documento. */
export const nomeImpresso = (modelo: DocumentoRecebidoModelo) =>
  modelo === "55" ? "DANFE" : modelo === "NFSE" ? "DANFSe" : "DACTE";

/** Por que o documento não tem impressão; null = tem, havendo o XML. */
export function semImpressao(modelo: DocumentoRecebidoModelo): string | null {
  return modelo === "67" ? "CT-e OS ainda não tem impressão" : null;
}

export const ORIGEM_DOCUMENTO_LABEL: Record<DocumentoRecebidoOrigem, string> = {
  upload: "Enviado na tela",
  erp: "ERP",
  sefaz: "SEFAZ",
  transportadora: "Transportadora",
};
