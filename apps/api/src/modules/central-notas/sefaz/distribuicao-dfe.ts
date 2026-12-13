import { gunzipSync } from 'node:zlib';
import { buscar, filhos, lerXml, texto } from '../../notas-saida/nfe-xml';
import { SefazComunicacaoError, envelopeSoap } from './sefaz-cliente';

/**
 * Distribuição DF-e (NT 2014.002 da NF-e; equivalente do CT-e): a SEFAZ
 * entrega, por NSU, tudo o que foi emitido contra o CNPJ — resumo ou XML
 * completo de NF-e, CT-e e eventos — compactado (gzip + base64).
 */

export type ServicoDfe = 'nfe' | 'cte';

export type DocumentoDfe = {
  nsu: string;
  /** Ex.: `resNFe_v1.01.xsd`, `procNFe_v4.00.xsd`, `procEventoNFe_v1.00.xsd`. */
  schema: string;
  xml: string;
};

export type RetornoDistribuicao = {
  cStat: string;
  xMotivo: string;
  ultNsu: string | null;
  maxNsu: string | null;
  documentos: DocumentoDfe[];
};

/** Documentos localizados. */
export const CSTAT_DOCUMENTOS = '138';
/** Nenhum documento localizado: a próxima consulta só depois de 1 hora. */
export const CSTAT_NADA = '137';
/** Consumo indevido: bloqueado por 1 hora. */
export const CSTAT_CONSUMO_INDEVIDO = '656';

export const nsu15 = (nsu: string) => nsu.replace(/\D/g, '').padStart(15, '0');

export function montarDistribuicao(params: {
  servico: ServicoDfe;
  tpAmb: string;
  cUFAutor: string;
  cnpj: string;
  ultNsu: string;
}): string {
  const { servico, tpAmb, cUFAutor, cnpj, ultNsu } = params;
  const versao = servico === 'nfe' ? '1.01' : '1.00';
  const distDFeInt =
    `<distDFeInt xmlns="http://www.portalfiscal.inf.br/${servico}" versao="${versao}">` +
    `<tpAmb>${tpAmb}</tpAmb><cUFAutor>${cUFAutor}</cUFAutor><CNPJ>${cnpj}</CNPJ>` +
    `<distNSU><ultNSU>${nsu15(ultNsu)}</ultNSU></distNSU></distDFeInt>`;
  return servico === 'nfe'
    ? envelopeSoap(
        '<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe">' +
          `<nfeDadosMsg>${distDFeInt}</nfeDadosMsg></nfeDistDFeInteresse>`,
      )
    : envelopeSoap(
        '<cteDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe">' +
          `<cteDadosMsg>${distDFeInt}</cteDadosMsg></cteDistDFeInteresse>`,
      );
}

/**
 * Lê o `retDistDFeInt`. O XML de cada documento é descompactado aqui; um
 * `docZip` que não abre é descartado (o NSU segue, e o resto do lote vale).
 */
export function lerDistribuicao(resposta: string): RetornoDistribuicao {
  const raiz = lerXml(resposta);
  const ret = buscar(raiz, 'retDistDFeInt');
  const cStat = texto(ret, 'cStat');
  if (!ret || !cStat) {
    throw new SefazComunicacaoError(
      'A SEFAZ respondeu sem o retorno da Distribuição DF-e.',
    );
  }
  const lote = buscar(ret, 'loteDistDFeInt');
  const documentos: DocumentoDfe[] = [];
  for (const doc of filhos(lote, 'docZip')) {
    try {
      const xml = gunzipSync(Buffer.from(doc.texto.trim(), 'base64')).toString(
        'utf8',
      );
      documentos.push({
        nsu: doc.atributos.NSU ?? '',
        schema: doc.atributos.schema ?? '',
        xml,
      });
    } catch {
      // docZip corrompido: segue sem ele.
    }
  }
  return {
    cStat,
    xMotivo: texto(ret, 'xMotivo') ?? '',
    ultNsu: texto(ret, 'ultNSU'),
    maxNsu: texto(ret, 'maxNSU'),
    documentos,
  };
}

/** Resumo da NF-e (`resNFe`): o que a SEFAZ entrega antes da manifestação. */
export type ResumoNfe = {
  chave: string;
  emitenteDocumento: string | null;
  emitenteNome: string | null;
  /** AAAA-MM-DD. */
  dtEmissao: string | null;
  tipoNf: string | null;
  valorTotal: number;
  protocolo: string | null;
  situacaoSefaz: 'autorizada' | 'denegada' | 'cancelada';
};

export function lerResumoNfe(xml: string): ResumoNfe | null {
  const res = buscar(lerXml(xml), 'resNFe');
  const chave = texto(res, 'chNFe');
  if (!res || !chave || !/^\d{44}$/.test(chave)) return null;
  const cSit = texto(res, 'cSitNFe');
  return {
    chave,
    emitenteDocumento: texto(res, 'CNPJ') ?? texto(res, 'CPF'),
    emitenteNome: texto(res, 'xNome'),
    dtEmissao: texto(res, 'dhEmi')?.slice(0, 10) ?? null,
    tipoNf: texto(res, 'tpNF'),
    valorTotal: Number(texto(res, 'vNF') ?? 0) || 0,
    protocolo: texto(res, 'nProt'),
    situacaoSefaz:
      cSit === '3' ? 'cancelada' : cSit === '2' ? 'denegada' : 'autorizada',
  };
}

/** Evento de NF-e ou CT-e (resumo ou completo): só o que a Central usa. */
export type EventoDfe = { chave: string; tpEvento: string };

export function lerEvento(xml: string): EventoDfe | null {
  const raiz = lerXml(xml);
  const no = buscar(raiz, 'resEvento') ?? buscar(raiz, 'infEvento');
  const chave = texto(no, 'chNFe') ?? texto(no, 'chCTe');
  const tpEvento = texto(no, 'tpEvento');
  if (!chave || !tpEvento) return null;
  return { chave, tpEvento };
}

/** Cancelamento (o mesmo código na NF-e e no CT-e). */
export const EVENTO_CANCELAMENTO = '110111';

/**
 * Número, série e modelo saem da própria chave de acesso:
 * cUF(2) AAMM(4) CNPJ(14) mod(2) serie(3) nNF(9) tpEmis(1) cNF(8) cDV(1).
 */
export function dadosDaChave(chave: string) {
  return {
    modelo: chave.slice(20, 22),
    serie: String(Number(chave.slice(22, 25))),
    numero: String(Number(chave.slice(25, 34))),
  };
}
