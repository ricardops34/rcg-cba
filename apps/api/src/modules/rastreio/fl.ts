import type { EventoEntrega } from '@plataforma/contracts';
import { lerXml, type NoXml } from '../notas-saida/nfe-xml';
import { normalizar } from './entrega';
import type { ResultadoRastreio } from './ssw';

/**
 * Rastreio da FL / Tragetta (antiga Expresso Jundiaí), que tem webservice
 * próprio, com CNPJ e senha. Escrito a partir dos fontes de referência
 * (docs/integracao/modelo/WSTranspFL.prw e RastrTransp.tlpp).
 */
const URL_FL =
  'https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx';
const ESPACO = 'http://expressojundiai.com.br/NewSitexWebService/Tracking';
const TEMPO_LIMITE_MS = 20_000;
const MAX_RESPOSTA = 1024 * 1024;

export type AcessoFl = { cnpj: string; senha: string };

/** A nota saiu por ela? Só então a chave vai para o webservice dela. */
export const ehDaFl = (transportadora: string | null) =>
  /\bFL BRASIL\b|\bTRAGETTA\b|\bEXPRESSO JUNDIAI\b/.test(
    normalizar(transportadora),
  );

const escapar = (s: string) =>
  s.replace(
    /[<>&"']/g,
    (c) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  );

/** Busca sem olhar maiúsculas: o fonte de referência não mostra a grafia. */
function todos(no: NoXml, nome: string): NoXml[] {
  return no.filhos.flatMap((f) =>
    f.nome.toLowerCase() === nome ? [f] : todos(f, nome),
  );
}
const valor = (no: NoXml, nome: string, max = 200) =>
  todos(no, nome)[0]?.texto.trim().slice(0, max) || null;

/** Aceita AAAA-MM-DDTHH:mm:ss e DD/MM/AAAA HH:mm[:ss]. */
function dataHora(texto: string | null): string | null {
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?/.exec(
    texto ?? '',
  );
  if (iso) return `${iso[1]}T${iso[2]}${iso[3] ?? ':00'}`;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}:\d{2})(:\d{2})?)?/.exec(
    texto ?? '',
  );
  if (!br) return null;
  return `${br[3]}-${br[2]}-${br[1]}T${br[4] ?? '00:00'}${br[5] ?? ':00'}`;
}

/** Resposta do webservice. Não lança: formato inesperado vira motivo. */
export function lerRespostaFl(xml: string): ResultadoRastreio {
  let raiz: NoXml;
  try {
    raiz = lerXml(xml);
  } catch {
    return { ok: false, motivo: 'Resposta da transportadora ilegível' };
  }
  const resultado = todos(raiz, 'trackingbynferesult')[0];
  if (!resultado) {
    return { ok: false, motivo: 'A transportadora recusou a consulta' };
  }
  const status = normalizar(valor(resultado, 'status'));
  if (!status.includes('CONSULTA REALIZADA COM SUCESSO')) {
    // Senha errada tem de aparecer; nota que ela ainda não tem, não é falha.
    return /SENHA|ACESSO|AUTORIZ|USUARIO|CNPJ/.test(status)
      ? { ok: false, motivo: 'A transportadora recusou o CNPJ ou a senha' }
      : { ok: true, eventos: [] };
  }
  const eventos = todos(resultado, 'evento')
    .map((e): EventoEntrega | null => {
      const em = dataHora(valor(e, 'data'));
      if (!em) return null;
      const descricao = valor(e, 'descricao') ?? '—';
      const comprovante = valor(e, 'comprovanteentrega', 500);
      return {
        em,
        // Ela não tem tipo: a entrega se reconhece pelo texto.
        tipo: normalizar(descricao).includes('ENTREGA EFETUADA COM SUCESSO')
          ? 'Entrega'
          : 'Informativo',
        descricao,
        cidade: valor(e, 'cidade', 80),
        recebedor: null,
        // Vira link na tela: só endereço https.
        comprovante: comprovante?.startsWith('https://') ? comprovante : null,
      };
    })
    .filter((e): e is EventoEntrega => e !== null)
    .sort((a, b) => a.em.localeCompare(b.em));
  return { ok: true, eventos };
}

export async function rastrearNaFl(
  chave: string,
  acesso: AcessoFl,
): Promise<ResultadoRastreio> {
  const corpo =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
    `<trackingByNFe xmlns="${ESPACO}"><cnpj>${escapar(acesso.cnpj)}</cnpj>` +
    `<password>${escapar(acesso.senha)}</password><chaveNFe>${chave}</chaveNFe></trackingByNFe>` +
    '</soap:Body></soap:Envelope>';
  try {
    const resposta = await fetch(URL_FL, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: `"${ESPACO}/trackingByNFe"`,
      },
      body: corpo,
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const texto = await resposta.text();
    if (!resposta.ok || texto.length > MAX_RESPOSTA) {
      return {
        ok: false,
        motivo: `A transportadora respondeu HTTP ${resposta.status}`,
      };
    }
    return lerRespostaFl(texto);
  } catch {
    return {
      ok: false,
      motivo: 'Não foi possível falar com o serviço da transportadora',
    };
  }
}
