/**
 * O mês da meta dividido em semanas (pedido do usuário, 15/12/2026): quanto
 * era para vender em cada uma, quanto vendeu e quanto deve fechar.
 *
 * - **Semana** é a do calendário, de segunda a domingo, cortada nas pontas do
 *   mês. Pedaço sem dia útil nenhum (mês que começa no sábado) junta com a
 *   semana vizinha: ficaria com meta zero e venda que não é de ninguém.
 * - **Meta da semana** é a do mês repartida pelos dias úteis dela.
 * - **Projeção** é a média vendida por dia útil já encerrado, aplicada aos dias
 *   úteis que faltam. A de hoje em diante; semana encerrada é o que vendeu.
 */

/** Antes disto a média de poucos dias engana (a mesma régua da projeção do resumo). */
const FRACAO_MINIMA = 0.2;

export interface SemanaDoMes {
  /** "AAAA-MM-DD", o primeiro e o último dia dentro do mês. */
  de: string;
  ate: string;
  /** Dias úteis da semana dentro do mês. */
  uteis: string[];
}

export interface SemanaMeta extends SemanaDoMes {
  situacao: 'encerrada' | 'andamento' | 'futura';
  meta: number;
  realizado: number;
  /** Quanto a semana deve fechar; nulo enquanto é cedo para projetar. */
  projecao: number | null;
}

/** 0 = segunda … 6 = domingo. */
const diaDaSemana = (dia: string) =>
  (new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7;

export function semanasDoMes(
  dias: string[],
  diaUtil: (dia: string) => boolean,
): SemanaDoMes[] {
  const semanas: SemanaDoMes[] = [];
  for (const dia of dias) {
    if (!semanas.length || diaDaSemana(dia) === 0)
      semanas.push({ de: dia, ate: dia, uteis: [] });
    const atual = semanas[semanas.length - 1];
    atual.ate = dia;
    if (diaUtil(dia)) atual.uteis.push(dia);
  }
  const juntas: SemanaDoMes[] = [];
  /** Pedaço sem dia útil no começo do mês, à espera da semana seguinte. */
  let inicio: string | null = null;
  for (const s of semanas) {
    const anterior = juntas.at(-1);
    if (s.uteis.length) {
      juntas.push({ ...s, de: inicio ?? s.de });
      inicio = null;
    } else if (anterior) anterior.ate = s.ate;
    else inicio ??= s.de;
  }
  return juntas;
}

export function metasPorSemana(
  semanas: SemanaDoMes[],
  hoje: string,
  objetivo: number,
  /** Venda líquida de cada dia ("AAAA-MM-DD"). */
  porDia: ReadonlyMap<string, number>,
): { semanas: SemanaMeta[]; projecao: number | null } {
  const uteis = semanas.flatMap((s) => s.uteis);
  const passados = uteis.filter((d) => d < hoje).length;
  const soma = (de: string, ate: string) =>
    [...porDia].reduce((s, [d, v]) => (d >= de && d <= ate ? s + v : s), 0);
  const antesDeHoje = [...porDia].reduce(
    (s, [d, v]) => (d < hoje ? s + v : s),
    0,
  );
  const porDiaUtil =
    passados && passados / uteis.length >= FRACAO_MINIMA
      ? antesDeHoje / passados
      : null;

  const linhas = semanas.map((s): SemanaMeta => {
    const realizado = soma(s.de, s.ate);
    const situacao =
      s.ate < hoje ? 'encerrada' : s.de > hoje ? 'futura' : 'andamento';
    const ateOntem = [...porDia].reduce(
      (t, [d, v]) => (d >= s.de && d <= s.ate && d < hoje ? t + v : t),
      0,
    );
    const faltam = s.uteis.filter((d) => d >= hoje).length;
    return {
      ...s,
      situacao,
      meta: uteis.length ? (objetivo * s.uteis.length) / uteis.length : 0,
      realizado,
      projecao:
        situacao === 'encerrada'
          ? realizado
          : porDiaUtil === null
            ? null
            : // O dia de hoje pode já ter passado da média.
              Math.max(realizado, ateOntem + porDiaUtil * faltam),
    };
  });
  return {
    semanas: linhas,
    projecao: linhas.some((l) => l.projecao === null)
      ? null
      : linhas.reduce((s, l) => s + (l.projecao ?? 0), 0),
  };
}
