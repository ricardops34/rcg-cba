/**
 * Retorno de erro do ERP (MATA410) em linguagem de vendedor.
 *
 * O ERP devolve o texto cru do ExecAuto — "AJUDA:<código>", a ajuda quebrada
 * em colunas com hífen, acento perdido e linhas de traço. Aqui o código da
 * ajuda vira uma frase clara com o que fazer; o texto original continua
 * disponível para quem precisar mostrar ao suporte do ERP.
 *
 * Código novo que aparecer: acrescente em AJUDAS_CONHECIDAS.
 */
const AJUDAS_CONHECIDAS: Record<string, { resumo: string; acao: string }> = {
  LJLIMINFER: {
    resumo: "Valor total abaixo do mínimo da condição de pagamento",
    acao: "Copie o orçamento e aumente o valor ou escolha outra condição de pagamento.",
  },
};

export interface ErroErpTratado {
  /** Frase curta para a listagem e o título do motivo. */
  resumo: string;
  /** O que fazer; nulo quando o código não é conhecido. */
  acao: string | null;
  /** Código da ajuda do ERP (ex.: LJLIMINFER), quando veio. */
  codigo: string | null;
  /** Texto como o ERP mandou. */
  original: string;
}

export function tratarErroErp(mensagem: string): ErroErpTratado {
  const original = mensagem.trim();
  const codigo = /AJUDA:\s*([A-Z0-9_]+)/i.exec(original)?.[1]?.toUpperCase() ?? null;
  const conhecida = codigo ? AJUDAS_CONHECIDAS[codigo] : undefined;
  if (conhecida) return { ...conhecida, codigo, original };

  // Desconhecido: só limpa o ruído — prefixo do ExecAuto, linhas de traço e
  // separadores "|" — e mostra o primeiro trecho.
  const limpo = original
    .replace(/^ExecAuto\s+\w+:\s*/i, "")
    .replace(/-{5,}/g, "")
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean)[0];
  return { resumo: limpo || original, acao: null, codigo, original };
}
