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
