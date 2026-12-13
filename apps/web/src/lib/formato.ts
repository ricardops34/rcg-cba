/**
 * Formatação de valores das telas (docs/padrao-telas.md). Datas ficam em
 * `lib/data.ts` (`dataCivilBr`); aqui, dinheiro, números e percentuais.
 * Valor ausente aparece como "—", igual às datas.
 */

const MOEDA = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** R$ 1.234,56 */
export function moeda(valor: number | null | undefined, vazio = "—") {
  return valor == null || Number.isNaN(valor) ? vazio : MOEDA.format(valor);
}

/** 1.234,5 — quantidades e pesos; `casas` fixa as casas decimais. */
export function numero(valor: number | null | undefined, casas?: number, vazio = "—") {
  if (valor == null || Number.isNaN(valor)) return vazio;
  return valor.toLocaleString(
    "pt-BR",
    casas == null ? undefined : { minimumFractionDigits: casas, maximumFractionDigits: casas },
  );
}

/** 12,5% — recebe o percentual já multiplicado (12.5, não 0.125). */
export function percentual(valor: number | null | undefined, casas = 1, vazio = "—") {
  if (valor == null || Number.isNaN(valor)) return vazio;
  return `${valor.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
}

/** CNPJ (14 dígitos) ou CPF (11) com a máscara; outro tamanho volta como veio. */
export function documentoFiscal(doc: string | null | undefined, vazio = "—") {
  if (!doc) return vazio;
  if (doc.length === 14) return doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (doc.length === 11) return doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return doc;
}
