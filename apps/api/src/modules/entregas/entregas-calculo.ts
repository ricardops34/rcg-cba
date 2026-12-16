import type {
  EntregaFase,
  EntregaLinha,
  EntregaTransportadora,
  EventoEntrega,
  SituacaoEntrega,
} from '@plataforma/contracts';
import { normalizar } from '../rastreio/entrega';

const DIA_MS = 86_400_000;
/** Entregas que uma transportadora precisa ter para o histórico virar prazo. */
export const MINIMO_HISTORICO = 5;

/** Dias corridos entre duas datas civis AAAA-MM-DD; nunca negativo. */
export const diasEntre = (de: string, ate: string) =>
  Math.max(0, Math.round((Date.parse(ate) - Date.parse(de)) / DIA_MS));

/** O que identifica a transportadora: o CNPJ ou, sem ele, o nome. */
export function chaveTransportadora(
  documento: string | null,
  nome: string | null,
) {
  const digitos = (documento ?? '').replace(/\D/g, '');
  return digitos || normalizar(nome);
}

/**
 * Prazo pelo histórico: o dia até o qual chegaram 9 em cada 10 entregas. Com
 * poucas entregas o número não diz nada, e aí não há prazo.
 */
export function prazoHistorico(dias: number[]): number | null {
  if (dias.length < MINIMO_HISTORICO) return null;
  const ordenados = [...dias].sort((a, b) => a - b);
  return Math.max(1, ordenados[Math.ceil(ordenados.length * 0.9) - 1]);
}

/**
 * O valor do CT-e repartido entre as notas que ele leva, pelo valor de cada
 * uma. Nota que não está na plataforma deixa a conta sem base: reparte igual.
 */
export function ratearFrete(
  ctes: { valorTotal: number; chaves: string[] }[],
  valorDaNota: Map<string, number>,
): Map<string, number> {
  const frete = new Map<string, number>();
  for (const { valorTotal, chaves } of ctes) {
    const unicas = [...new Set(chaves)];
    const valores = unicas.map((c) => valorDaNota.get(c) ?? 0);
    const soma = valores.reduce((s, v) => s + v, 0);
    const porValor = valores.every((v) => v > 0);
    unicas.forEach((c, i) => {
      const parte = porValor ? valores[i] / soma : 1 / unicas.length;
      frete.set(c, (frete.get(c) ?? 0) + valorTotal * parte);
    });
  }
  return frete;
}

/** Coleta, fase, dias e atraso de uma nota. Datas civis AAAA-MM-DD. */
export function situarEntrega(n: {
  dtEmissao: string;
  situacao: SituacaoEntrega;
  entregueEm: string | null;
  eventos: EventoEntrega[];
  /** Emissão dos CT-e que levam a nota. */
  ctes: string[];
  prazoDias: number | null;
  hoje: string;
}) {
  const coletaEm =
    [...n.ctes].sort()[0] ??
    n.eventos.map((e) => e.em.slice(0, 10)).sort()[0] ??
    null;
  const entregue = n.situacao === 'entregue';
  const fase: EntregaFase = entregue
    ? 'entregue'
    : n.situacao === 'ocorrencia'
      ? 'ocorrencia'
      : coletaEm
        ? 'em_transito'
        : 'sem_coleta';
  const dias = diasEntre(
    n.dtEmissao,
    entregue ? (n.entregueEm ?? n.hoje) : n.hoje,
  );
  // Em aberto só se afirma atraso com andamento: nota que o rastreio nunca
  // respondeu pode ter sido entregue sem ninguém informar.
  const sabeSe = entregue ? !!n.entregueEm : n.eventos.length > 0;
  return {
    coletaEm,
    fase,
    dias,
    diasColeta: coletaEm ? diasEntre(n.dtEmissao, coletaEm) : null,
    atrasada: sabeSe && n.prazoDias !== null && dias > n.prazoDias,
  };
}

const media = (v: number[]) =>
  v.length
    ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10
    : null;

/** Uma linha por transportadora, da que mais leva notas à que menos leva. */
export function resumirTransportadoras(
  linhas: EntregaLinha[],
  dados: Map<
    string,
    Pick<
      EntregaTransportadora,
      | 'nome'
      | 'documento'
      | 'transportadoraId'
      | 'fornecedor'
      | 'prazoDias'
      | 'prazoOrigem'
    >
  >,
): EntregaTransportadora[] {
  const grupos = new Map<string, EntregaLinha[]>();
  for (const l of linhas)
    grupos.set(l.transportadoraChave, [
      ...(grupos.get(l.transportadoraChave) ?? []),
      l,
    ]);
  return [...grupos]
    .map(([chave, g]) => {
      const entregues = g.filter((l) => l.fase === 'entregue' && l.entregueEm);
      const comPrazo = entregues.filter((l) => l.prazoDias !== null);
      const comFrete = g.filter((l) => l.vlrFrete !== null);
      const soma = (l: EntregaLinha[], c: 'vlrNota' | 'vlrFrete') =>
        l.reduce((s, x) => s + (x[c] ?? 0), 0);
      const base = soma(comFrete, 'vlrNota');
      return {
        chave,
        ...dados.get(chave)!,
        notas: g.length,
        entregues: g.filter((l) => l.fase === 'entregue').length,
        atrasadas: g.filter((l) => l.atrasada && l.fase !== 'entregue').length,
        ocorrencias: g.filter((l) => l.fase === 'ocorrencia').length,
        mediaColeta: media(g.flatMap((l) => l.diasColeta ?? [])),
        mediaEntrega: media(entregues.map((l) => l.dias)),
        percNoPrazo: comPrazo.length
          ? Math.round(
              (comPrazo.filter((l) => !l.atrasada).length / comPrazo.length) *
                1000,
            ) / 10
          : null,
        vlrNotas: soma(g, 'vlrNota'),
        vlrFrete: comFrete.length ? soma(comFrete, 'vlrFrete') : null,
        percFrete:
          base > 0
            ? Math.round((soma(comFrete, 'vlrFrete') / base) * 1000) / 10
            : null,
      };
    })
    .sort((a, b) => b.notas - a.notas || a.nome.localeCompare(b.nome));
}

/** O andamento mais recente, sem quem recebeu (dado pessoal). */
export function ultimoAndamento(
  eventos: EventoEntrega[],
): EntregaLinha['andamento'] {
  const ultimo = [...eventos].sort((a, b) => a.em.localeCompare(b.em)).at(-1);
  return ultimo
    ? { em: ultimo.em, descricao: ultimo.descricao, cidade: ultimo.cidade }
    : null;
}
