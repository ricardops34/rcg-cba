/** Por que a sessão terminou (sessoes.motivoFim). */
export const MOTIVO_FIM_LABEL: Record<string, string> = {
  fora_horario: "Fim do expediente",
  logout: "Saiu do sistema",
  novo_acesso: "Novo acesso em outro lugar",
  desconectado: "Desconectado pela administração",
  tempo_limite: "Tempo limite",
};

/** Minutos em texto: "3h 12min", que é como se lê tempo de uso. */
export function duracao(minutos: number) {
  if (!minutos || minutos < 1) return "menos de 1 min";
  const total = Math.round(minutos);
  const horas = Math.floor(total / 60);
  const resto = total % 60;
  if (!horas) return `${resto} min`;
  return resto ? `${horas}h ${resto}min` : `${horas}h`;
}

/** "há 5 min", "há 3 h", "há 12 dias". */
export function tempoDesde(iso: string, agora = Date.now()) {
  const min = Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  const dias = Math.floor(min / (24 * 60));
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

/** "Chrome · Windows", do texto que o navegador manda. A ordem importa: Edge e Opera também dizem Chrome. */
export function navegadorDe(userAgent: string | null) {
  if (!userAgent) return null;
  const achar = (lista: [RegExp, string][]) => lista.find(([re]) => re.test(userAgent))?.[1];
  const navegador = achar([
    [/Edg/, "Edge"],
    [/OPR|Opera/, "Opera"],
    [/SamsungBrowser/, "Samsung Internet"],
    [/Firefox|FxiOS/, "Firefox"],
    [/Chrome|CriOS/, "Chrome"],
    [/Safari/, "Safari"],
  ]);
  const sistema = achar([
    [/Android/, "Android"],
    [/iPhone|iPad|iPod/, "iOS"],
    [/Windows/, "Windows"],
    [/Mac OS/, "macOS"],
    [/Linux/, "Linux"],
  ]);
  return [navegador, sistema].filter(Boolean).join(" · ") || userAgent;
}

/** Data local AAAA-MM-DD (o `toISOString` vira o dia às 20h no fuso da operação). */
export function diaLocal(diasAtras = 0) {
  const d = new Date();
  d.setDate(d.getDate() - diasAtras);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Sessão do próprio token (`sid`), para não oferecer "Desconectar" nela. */
export function sessaoDoToken(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.sid === "string" ? payload.sid : null;
  } catch {
    return null;
  }
}
