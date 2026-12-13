import forge from 'node-forge';
import type { CertificadoLido } from '../../empresas/certificado-a1';
import { buscar, filhos, lerXml, texto } from '../../notas-saida/nfe-xml';
import { SefazComunicacaoError, envelopeSoap } from './sefaz-cliente';

/**
 * Ciência da Operação (evento 210210) — a manifestação que libera o XML
 * completo da NF-e na Distribuição DF-e. A plataforma a registra sozinha em
 * toda NF-e nova (decisão do usuário, 2026-12-10); Confirmação,
 * Desconhecimento e Operação não realizada ficam no ERP.
 *
 * Vai ao Ambiente Nacional (cOrgao 91), até 20 eventos por lote.
 */

export const EVENTO_CIENCIA = '210210';
export const EVENTOS_POR_LOTE = 20;

const NS_NFE = 'http://www.portalfiscal.inf.br/nfe';
const NS_DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const ALG_C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ALG_ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const ALG_RSA_SHA1 = 'http://www.w3.org/2000/09/xmldsig#rsa-sha1';
const ALG_SHA1 = 'http://www.w3.org/2000/09/xmldsig#sha1';

/**
 * Data e hora no fuso de Brasília, como a SEFAZ pede (AAAA-MM-DDThh:mm:ss-03:00).
 * Um minuto para trás: evento com hora no futuro é rejeitado (578), e o
 * relógio do servidor pode estar adiantado em relação ao da SEFAZ.
 */
export function dataHoraBrasilia(agora = new Date()): string {
  const local = new Date(agora.getTime() - 3 * 3_600_000 - 60_000);
  return `${local.toISOString().slice(0, 19)}-03:00`;
}

const sha1Base64 = (texto: string) => {
  const md = forge.md.sha1.create();
  md.update(texto, 'utf8');
  return forge.util.encode64(md.digest().getBytes());
};

/**
 * Assina o `infEvento` (XMLDSig envelopada, C14N, RSA-SHA1 — o que o leiaute
 * exige).
 *
 * Sem biblioteca de canonicalização: o XML é montado aqui mesmo, sem espaços,
 * atributos em ordem, nenhum caractere a escapar e sem tag vazia, então ele
 * **já é** a forma canônica. O único ajuste é o que a C14N faz num
 * subconjunto do documento: o namespace herdado do `evento` aparece declarado
 * no elemento assinado (`infEvento`), e o da assinatura no `SignedInfo`.
 *
 * A assinatura vale no contexto do `envEvento`, que é o que a SEFAZ valida
 * (o conteúdo do `nfeDadosMsg`). Os namespaces do envelope SOAP não entram —
 * por isso um verificador genérico que olhe o envelope inteiro acusa digest
 * diferente. Conferido em 2026-12-12 com o xml-crypto sobre o `envEvento`
 * isolado: válida, e recusada com um dígito do CNPJ alterado.
 */
export function assinarInfEvento(
  infEventoSemNs: string,
  id: string,
  certificado: CertificadoLido,
): string {
  const canonicoInf = infEventoSemNs.replace(
    /^<infEvento /,
    `<infEvento xmlns="${NS_NFE}" `,
  );
  const signedInfo =
    `<SignedInfo>` +
    `<CanonicalizationMethod Algorithm="${ALG_C14N}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${ALG_RSA_SHA1}"></SignatureMethod>` +
    `<Reference URI="#${id}"><Transforms>` +
    `<Transform Algorithm="${ALG_ENVELOPED}"></Transform>` +
    `<Transform Algorithm="${ALG_C14N}"></Transform>` +
    `</Transforms><DigestMethod Algorithm="${ALG_SHA1}"></DigestMethod>` +
    `<DigestValue>${sha1Base64(canonicoInf)}</DigestValue></Reference></SignedInfo>`;
  const canonicoSigned = signedInfo.replace(
    /^<SignedInfo>/,
    `<SignedInfo xmlns="${NS_DSIG}">`,
  );

  const md = forge.md.sha1.create();
  md.update(canonicoSigned, 'utf8');
  const assinatura = forge.util.encode64(certificado.chavePrivada.sign(md));
  const der = forge.asn1
    .toDer(forge.pki.certificateToAsn1(certificado.certificado))
    .getBytes();

  return (
    `<Signature xmlns="${NS_DSIG}">${signedInfo}` +
    `<SignatureValue>${assinatura}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${forge.util.encode64(der)}</X509Certificate></X509Data></KeyInfo>` +
    `</Signature>`
  );
}

export function montarCiencia(params: {
  chaves: string[];
  cnpj: string;
  tpAmb: string;
  certificado: CertificadoLido;
  agora?: Date;
}): string {
  const { chaves, cnpj, tpAmb, certificado } = params;
  if (!chaves.length || chaves.length > EVENTOS_POR_LOTE) {
    throw new Error(`Lote de Ciência com ${chaves.length} eventos.`);
  }
  const dhEvento = dataHoraBrasilia(params.agora);
  const eventos = chaves
    .map((chave) => {
      const id = `ID${EVENTO_CIENCIA}${chave}01`;
      const inf =
        `<infEvento Id="${id}"><cOrgao>91</cOrgao><tpAmb>${tpAmb}</tpAmb>` +
        `<CNPJ>${cnpj}</CNPJ><chNFe>${chave}</chNFe><dhEvento>${dhEvento}</dhEvento>` +
        `<tpEvento>${EVENTO_CIENCIA}</tpEvento><nSeqEvento>1</nSeqEvento>` +
        `<verEvento>1.00</verEvento><detEvento versao="1.00">` +
        `<descEvento>Ciencia da Operacao</descEvento></detEvento></infEvento>`;
      return (
        `<evento xmlns="${NS_NFE}" versao="1.00">${inf}` +
        `${assinarInfEvento(inf, id, certificado)}</evento>`
      );
    })
    .join('');
  // idLote: numérico, até 15 dígitos; só identifica o lote no retorno.
  const idLote = String(Date.now()).slice(-15);
  return envelopeSoap(
    `<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4">` +
      `<envEvento xmlns="${NS_NFE}" versao="1.00"><idLote>${idLote}</idLote>${eventos}</envEvento>` +
      `</nfeDadosMsg>`,
  );
}

export type ResultadoCiencia = {
  chave: string;
  ok: boolean;
  cStat: string;
  motivo: string;
};

/** Registrado e vinculado / registrado sem vínculo / já registrado antes. */
const CSTAT_CIENCIA_OK = new Set(['135', '136', '573']);

/**
 * Lê o `retEnvEvento`. Lote recusado inteiro (cStat diferente de 128) devolve
 * o mesmo motivo para todas as chaves enviadas.
 */
export function lerRetornoCiencia(
  resposta: string,
  chaves: string[],
): ResultadoCiencia[] {
  const raiz = lerXml(resposta);
  const ret = buscar(raiz, 'retEnvEvento');
  const cStatLote = texto(ret, 'cStat');
  if (!ret || !cStatLote) {
    throw new SefazComunicacaoError(
      'A SEFAZ respondeu sem o retorno do evento.',
    );
  }
  if (cStatLote !== '128') {
    const motivo = texto(ret, 'xMotivo') ?? 'Lote recusado';
    return chaves.map((chave) => ({
      chave,
      ok: false,
      cStat: cStatLote,
      motivo,
    }));
  }
  const porChave = new Map<string, ResultadoCiencia>();
  for (const r of filhos(ret, 'retEvento')) {
    const inf = buscar(r, 'infEvento');
    const chave = texto(inf, 'chNFe');
    const cStat = texto(inf, 'cStat') ?? '';
    if (!chave) continue;
    porChave.set(chave, {
      chave,
      ok: CSTAT_CIENCIA_OK.has(cStat),
      cStat,
      motivo: texto(inf, 'xMotivo') ?? '',
    });
  }
  return chaves.map(
    (chave) =>
      porChave.get(chave) ?? {
        chave,
        ok: false,
        cStat: '',
        motivo: 'A SEFAZ não devolveu o resultado deste evento.',
      },
  );
}
