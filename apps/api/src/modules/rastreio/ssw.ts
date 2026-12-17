import type { EventoEntrega } from '@plataforma/contracts';
import { postarNoServico } from './servico-externo';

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

/** Acesso ao rastreio com senha, que cada transportadora libera. */
export type AcessoSsw = { url: string; cnpj: string; senha: string | null };

/** O que procurar: a nota pela chave ou, antes do CT-e, a coleta pelo número. */
export type BuscaSsw = { chave: string } | { coleta: number };

/**
 * Comprovante da resposta com senha. A documentação diz que ele vem, mas não em
 * que campo: vale o que tiver "comprovante" no nome e for endereço https.
 */
function acharComprovante(no: unknown, nivel = 0): string | null {
  if (!no || typeof no !== 'object' || nivel > 6) return null;
  for (const [nome, valor] of Object.entries(no)) {
    if (typeof valor === 'string') {
      if (/comprovante/i.test(nome) && /^https:\/\//.test(valor.trim())) {
        return valor.trim().slice(0, 500);
      }
    } else {
      const achado = acharComprovante(valor, nivel + 1);
      if (achado) return achado;
    }
  }
  return null;
}

/** Rastreio sem senha, pela chave da NF-e. Não lança: falha vira motivo. */
export const rastrearNoSsw = (url: string, chave: string) =>
  consultar(url, { chave_nfe: chave });

/** Rastreio do remetente ou do destinatário, com a senha da transportadora. */
export function rastrearNoSswComSenha(
  acesso: AcessoSsw,
  busca: BuscaSsw,
  dominio: string,
): Promise<ResultadoRastreio> {
  return consultar(acesso.url, {
    cnpj: acesso.cnpj,
    ...(acesso.senha ? { senha: acesso.senha } : {}),
    ...(dominio ? { sigla_emp: dominio } : {}),
    ...('chave' in busca
      ? { chave_nfe: busca.chave }
      : { nro_coleta: busca.coleta }),
  });
}

function lerJson(texto: string) {
  try {
    return JSON.parse(texto) as { success?: unknown; message?: unknown } | null;
  } catch {
    return null;
  }
}

async function consultar(
  url: string,
  pedido: Record<string, unknown>,
): Promise<ResultadoRastreio> {
  const r = await postarNoServico(url, JSON.stringify(pedido), {
    'Content-Type': 'application/json; charset=UTF-8',
  });
  if (!r.ok) return r;
  const corpo = lerJson(r.texto);
  // Nota que ele não conhece volta com success=false: não é falha do serviço.
  if (r.status < 500 && typeof corpo?.success === 'boolean') {
    if (!corpo.success) {
      const recusou = /SENHA|LOGIN/i.test(txt(corpo.message) ?? '');
      return recusou
        ? { ok: false, motivo: 'A transportadora recusou o CNPJ ou a senha' }
        : { ok: true, eventos: [] };
    }
    const eventos = lerRespostaSsw(corpo);
    const comprovante = acharComprovante(corpo);
    const entrega = eventos.findLast((e) => e.tipo === 'Entrega');
    if (entrega && comprovante) entrega.comprovante = comprovante;
    return { ok: true, eventos };
  }
  return {
    ok: false,
    motivo: `O serviço de rastreio respondeu HTTP ${r.status}`,
  };
}
