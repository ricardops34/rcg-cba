import { request } from 'node:https';
import forge from 'node-forge';
import type { CertificadoLido } from '../../empresas/certificado-a1';
import { RAIZES_SEFAZ } from './sefaz-raizes';

/**
 * Conversa com os web services da SEFAZ (Ambiente Nacional) — Central de
 * Notas, fase 3b. SOAP 1.2 sobre TLS mútuo: o certificado A1 da empresa é o
 * certificado de cliente da conexão.
 */

export type AmbienteSefaz = 'producao' | 'homologacao';
export const AMBIENTES_SEFAZ: readonly AmbienteSefaz[] = [
  'producao',
  'homologacao',
];

/** Falha de comunicação ou resposta que não é o retorno esperado. */
export class SefazComunicacaoError extends Error {}

type Servico = 'nfeDistribuicao' | 'nfeEvento' | 'cteDistribuicao';

/** Endereços do Ambiente Nacional (Portal da NF-e / Portal do CT-e). */
const ENDERECOS: Record<AmbienteSefaz, Record<Servico, string>> = {
  producao: {
    nfeDistribuicao:
      'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
    nfeEvento:
      'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
    cteDistribuicao:
      'https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx',
  },
  homologacao: {
    nfeDistribuicao:
      'https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx',
    nfeEvento:
      'https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx',
    cteDistribuicao:
      'https://hom1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx',
  },
};

/** SOAPAction de cada serviço (vai no Content-Type do SOAP 1.2). */
const ACOES: Record<Servico, string> = {
  nfeDistribuicao:
    'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse',
  nfeEvento:
    'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento',
  cteDistribuicao:
    'http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe/cteDistDFeInteresse',
};

export const tpAmb = (ambiente: AmbienteSefaz) =>
  ambiente === 'producao' ? '1' : '2';

/** Código IBGE da UF — o `cUFAutor` da Distribuição DF-e. */
const UF_IBGE: Record<string, string> = {
  RO: '11',
  AC: '12',
  AM: '13',
  RR: '14',
  PA: '15',
  AP: '16',
  TO: '17',
  MA: '21',
  PI: '22',
  CE: '23',
  RN: '24',
  PB: '25',
  PE: '26',
  AL: '27',
  SE: '28',
  BA: '29',
  MG: '31',
  ES: '32',
  RJ: '33',
  SP: '35',
  PR: '41',
  SC: '42',
  RS: '43',
  MS: '50',
  MT: '51',
  GO: '52',
  DF: '53',
};

export function codigoUf(uf: string | null | undefined): string | null {
  return UF_IBGE[(uf ?? '').trim().toUpperCase()] ?? null;
}

/** A UF pelo código IBGE do município (os 2 primeiros dígitos). */
export function ufDoMunicipio(codigo: string | null | undefined) {
  const prefixo = (codigo ?? '').slice(0, 2);
  return (
    Object.entries(UF_IBGE).find(([, ibge]) => ibge === prefixo)?.[0] ?? null
  );
}

/** Resposta maior que isto é recusada (50 documentos compactados cabem com folga). */
const RESPOSTA_MAXIMA = 20 * 1024 * 1024;
const TEMPO_LIMITE_MS = 60_000;

export function envelopeSoap(corpo: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ' +
    'xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">' +
    `<soap12:Body>${corpo}</soap12:Body></soap12:Envelope>`
  );
}

/**
 * Uma requisição com o certificado A1 da empresa como certificado de cliente
 * (TLS mútuo). A chave privada vira PEM só em memória, durante a chamada.
 * Serve aos web services da SEFAZ e à API da NFS-e nacional (`adn-cliente`);
 * `servidor` é o nome que aparece nas mensagens de erro.
 */
export function requisitarComCertificado(
  servidor: string,
  url: URL,
  certificado: CertificadoLido,
  opcoes: {
    method: 'GET' | 'POST';
    headers?: Record<string, string | number>;
    corpo?: Buffer;
  },
): Promise<{ status: number; texto: string }> {
  const cert = [certificado.certificado, ...certificado.cadeia]
    .map((c) => forge.pki.certificateToPem(c))
    .join('\n');

  return new Promise((resolve, reject) => {
    // Queda antes do TLS é rede ou bloqueio do IP; depois, é o servidor
    // encerrando com o certificado já apresentado. O código do erro é o mesmo.
    let seguro = false;
    const req = request(
      {
        method: opcoes.method,
        host: url.hostname,
        path: url.pathname + url.search,
        port: 443,
        key: forge.pki.privateKeyToPem(certificado.chavePrivada),
        cert,
        ca: RAIZES_SEFAZ,
        // Sem reaproveitar conexão: cada chamada leva o certificado da
        // empresa dela, e um agent compartilhado poderia misturar.
        agent: false,
        timeout: TEMPO_LIMITE_MS,
        headers: opcoes.headers,
      },
      (res) => {
        const partes: Buffer[] = [];
        let total = 0;
        res.on('data', (p: Buffer) => {
          total += p.length;
          if (total > RESPOSTA_MAXIMA) {
            req.destroy(
              new SefazComunicacaoError(`Resposta ${servidor} grande demais.`),
            );
            return;
          }
          partes.push(p);
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            texto: Buffer.concat(partes).toString('utf8'),
          }),
        );
      },
    );
    req.on('socket', (s) => s.once('secureConnect', () => (seguro = true)));
    req.on('timeout', () =>
      req.destroy(
        new SefazComunicacaoError(`Sem resposta ${servidor} a tempo.`),
      ),
    );
    req.on('error', (e) => {
      if (e instanceof SefazComunicacaoError) return reject(e);
      const codigo = (e as NodeJS.ErrnoException).code ?? e.message;
      reject(
        new SefazComunicacaoError(
          `Falha de conexão ${servidor}: ${codigo}.` +
            (codigo === 'ECONNRESET'
              ? seguro
                ? ' O servidor encerrou depois de abrir a conexão segura.'
                : ' A conexão caiu antes de abrir o canal seguro: rede ou bloqueio do IP deste servidor.'
              : '') +
            // Alerta TLS do servidor: quase sempre é o certificado de cliente.
            (codigo.includes('ALERT')
              ? ' Confira se o certificado é um e-CNPJ A1 válido da ICP-Brasil.'
              : ''),
        ),
      );
    });
    req.end(opcoes.corpo);
  });
}

/** Envia o envelope e devolve o corpo da resposta. */
export async function chamarSefaz(
  ambiente: AmbienteSefaz,
  servico: Servico,
  envelope: string,
  certificado: CertificadoLido,
): Promise<string> {
  const corpo = Buffer.from(envelope, 'utf8');
  const { status, texto } = await requisitarComCertificado(
    'da SEFAZ',
    new URL(ENDERECOS[ambiente][servico]),
    certificado,
    {
      method: 'POST',
      corpo,
      headers: {
        'Content-Type': `application/soap+xml; charset=utf-8; action="${ACOES[servico]}"`,
        'Content-Length': corpo.length,
      },
    },
  );
  if (status >= 200 && status < 300) return texto;
  // SOAP Fault vem com HTTP 500; o motivo está no Reason/Text.
  const motivo =
    /<(?:\w+:)?Text[^>]*>([\s\S]*?)<\/(?:\w+:)?Text>/.exec(texto)?.[1] ??
    /<faultstring>([\s\S]*?)<\/faultstring>/.exec(texto)?.[1];
  // 403 é a SEFAZ recusando o certificado de cliente (não é da ICP-Brasil,
  // está revogado, ou não é e-CNPJ).
  throw new SefazComunicacaoError(
    status === 403
      ? 'A SEFAZ recusou o certificado (HTTP 403): confira se é um e-CNPJ A1 válido da ICP-Brasil.'
      : `SEFAZ respondeu HTTP ${status}${motivo ? `: ${motivo.trim()}` : ''}.`,
  );
}
