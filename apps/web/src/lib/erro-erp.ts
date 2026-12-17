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
    acao: "Aumente o valor ou escolha outra condição de pagamento e efetive de novo.",
  },
};

/**
 * Campos que o ERP cita na ajuda OBRIGAT, pelo título do dicionário. Campo novo
 * que aparecer: acrescente aqui; sem entrada, a tela mostra o título do ERP.
 */
const CAMPOS_OBRIGATORIOS: { titulo: RegExp; resumo: string; acao: string }[] = [
  {
    titulo: /cond\.?\s*(de\s*)?pag/i,
    resumo: "Faltou a condição de pagamento",
    acao: "Reabra o orçamento, escolha a condição de pagamento e efetive de novo.",
  },
];

/** Ajuda OBRIGAT: diz qual campo faltou, em vez do texto genérico do ERP. */
function tratarCampoObrigatorio(original: string): { resumo: string; acao: string } {
  // Só o trecho logo depois da frase da ajuda cita o campo que faltou. O resto
  // do log lista os campos enviados ("Título - CAMPO := valor") e confundiria.
  const depois = original.split(/preenchid\w*\.?/i)[1] ?? "";
  const trecho =
    depois
      .split(/[|\n]/)
      .map((p) =>
        p
          .replace(/x{3,}/gi, " ")
          .replace(/-{2,}>?|->/g, " ")
          .replace(/\s+/g, " ")
          .trim(),
      )
      .find((p) => /[a-z]{2}/i.test(p)) ?? "";
  const campo = trecho.includes(":=") ? "" : trecho;
  const conhecido = CAMPOS_OBRIGATORIOS.find((c) => c.titulo.test(campo));
  if (conhecido) return { resumo: conhecido.resumo, acao: conhecido.acao };
  return {
    resumo: campo
      ? `Faltou preencher um campo obrigatório: ${campo}`
      : "Faltou preencher um campo obrigatório do pedido",
    acao: "Confira o orçamento e o cadastro do cliente. Se estiver tudo preenchido, envie o retorno completo ao suporte.",
  };
}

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
  if (codigo === "OBRIGAT") return { ...tratarCampoObrigatorio(original), codigo, original };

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
