import type { EventoEntrega } from '@plataforma/contracts';

const URL_SSW = 'https://ssw.inf.br/api/trackingdanfe';
const TEMPO_LIMITE_MS = 20_000;
const MAX_EVENTOS = 100;

export type ResultadoRastreio =
  /** `eventos` vazio: o serviço respondeu, mas não conhece a nota (ainda). */
  { ok: true; eventos: EventoEntrega[] } | { ok: false; motivo: string };

const txt = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

/**
 * Resposta do SSW → eventos em ordem de data. O documento de quem recebeu vem
 * junto e é descartado aqui: dado pessoal que ninguém usa (LGPD).
 */
export function lerRespostaSsw(corpo: unknown): EventoEntrega[] {
  const tracking = (corpo as { documento?: { tracking?: unknown } } | null)
    ?.documento?.tracking;
  const lista = (Array.isArray(tracking) ? tracking : []) as Record<
    string,
    unknown
  >[];
  return lista
    .map((e): EventoEntrega | null => {
      const em = txt(e?.data_hora);
      if (!em || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(em)) return null;
      return {
        // Hora local da transportadora, sem fuso: guardada como veio.
        em: em.slice(0, 19),
        tipo: txt(e.tipo, 40),
        // "SAIDA DE UNIDADE (82)": o número varia por transportadora.
        descricao:
          txt(e.ocorrencia)?.replace(/\s*\(\d+\)$/, '') ??
          txt(e.descricao) ??
          '—',
        cidade: txt(e.cidade, 80),
        recebedor: txt(e.nome_recebedor, 80),
      };
    })
    .filter((e): e is EventoEntrega => e !== null)
    .sort((a, b) => a.em.localeCompare(b.em))
    .slice(-MAX_EVENTOS);
}

/** Rastreio pela chave da NF-e. Não lança: falha vira motivo. */
export async function rastrearNoSsw(chave: string): Promise<ResultadoRastreio> {
  try {
    const resposta = await fetch(URL_SSW, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ chave_nfe: chave }),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const corpo = (await resposta.json().catch(() => null)) as {
      success?: unknown;
    } | null;
    // Nota que ele não conhece volta com success=false: não é falha do serviço.
    if (resposta.status < 500 && typeof corpo?.success === 'boolean') {
      return { ok: true, eventos: corpo.success ? lerRespostaSsw(corpo) : [] };
    }
    return {
      ok: false,
      motivo: `O serviço de rastreio respondeu HTTP ${resposta.status}`,
    };
  } catch (e) {
    return {
      ok: false,
      motivo:
        e instanceof Error && e.name === 'TimeoutError'
          ? 'O serviço de rastreio demorou para responder'
          : 'Não foi possível falar com o serviço de rastreio',
    };
  }
}
