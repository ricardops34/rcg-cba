/**
 * Períodos por atalho e o período com que cada um se compara. Datas civis
 * AAAA-MM-DD; a conta é em UTC para o fuso não mudar o dia.
 */
export interface Periodo {
  de: string;
  ate: string;
}
export type Comparacao = "anterior" | "ano" | "nenhuma";

export const COMPARACAO_LABEL: Record<Comparacao, string> = {
  anterior: "Período anterior",
  ano: "Mesmo período do ano anterior",
  nenhuma: "Sem comparação",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const partes = (data: string) => data.split("-").map(Number) as [number, number, number];
const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Muda o mês mantendo o dia; fim de mês continua fim de mês. */
function somarMeses(data: string, n: number) {
  const [a, m, d] = partes(data);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const fim = ultimoDia(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1);
  const dia = d === ultimoDia(a, m) ? fim : Math.min(d, fim);
  return iso(new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth(), dia)));
}
const inicioDoMes = (data: string, n = 0) => `${somarMeses(`${data.slice(0, 7)}-01`, n).slice(0, 7)}-01`;

/** Hoje no relógio de quem usa. */
export function hojeCivil() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Em meses cheios, terminando hoje — menos o "Mês passado". */
export const ATALHOS_PERIODO = {
  mes: "Este mês",
  passado: "Mês passado",
  tres: "3 meses",
  seis: "6 meses",
  doze: "12 meses",
} as const;
export type AtalhoPeriodo = keyof typeof ATALHOS_PERIODO;

export function periodoDoAtalho(a: AtalhoPeriodo, hoje = hojeCivil()): Periodo {
  if (a === "passado") {
    const de = inicioDoMes(hoje, -1);
    const [ano, mes] = partes(de);
    return { de, ate: `${de.slice(0, 8)}${String(ultimoDia(ano, mes)).padStart(2, "0")}` };
  }
  return { de: inicioDoMes(hoje, -{ mes: 0, tres: 2, seis: 5, doze: 11 }[a]), ate: hoje };
}

/** Os meses AAAA-MM que o período toca, do mais antigo ao mais novo. */
export function mesesDoPeriodo({ de, ate }: Periodo) {
  const meses: string[] = [];
  for (let m = inicioDoMes(de); m <= ate; m = inicioDoMes(m, 1)) meses.push(m.slice(0, 7));
  return meses;
}

/**
 * Período que começa no dia 1 anda em meses (1 a 15/12 com 1 a 15/11); os
 * outros, na mesma quantidade de dias, terminando na véspera.
 */
export function periodoComparado(p: Periodo, c: Comparacao): Periodo | null {
  if (c === "nenhuma") return null;
  if (c === "ano") return { de: somarMeses(p.de, -12), ate: somarMeses(p.ate, -12) };
  if (p.de.endsWith("-01")) {
    const n = -mesesDoPeriodo(p).length;
    return { de: inicioDoMes(p.de, n), ate: somarMeses(p.ate, n) };
  }
  const dia = 86_400_000;
  const tamanho = Date.parse(p.ate) - Date.parse(p.de) + dia;
  return { de: iso(new Date(Date.parse(p.de) - tamanho)), ate: iso(new Date(Date.parse(p.de) - dia)) };
}
