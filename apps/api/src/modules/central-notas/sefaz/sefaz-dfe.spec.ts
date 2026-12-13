import { createVerify } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import forge from 'node-forge';
import type { CertificadoLido } from '../../empresas/certificado-a1';
import {
  dadosDaChave,
  lerDistribuicao,
  lerEvento,
  lerResumoNfe,
  montarDistribuicao,
} from './distribuicao-dfe';
import {
  dataHoraBrasilia,
  lerRetornoCiencia,
  montarCiencia,
} from './evento-ciencia';
import { codigoUf } from './sefaz-cliente';
import { antesDaDataInicial, lerDataInicial } from './sefaz-coleta.service';

const CHAVE = '50261203715067000109550010000123451000012345';

const zip = (xml: string) =>
  gzipSync(Buffer.from(xml, 'utf8')).toString('base64');

function certificadoDeTeste(): CertificadoLido {
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = par.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  cert.setSubject([
    { name: 'commonName', value: 'EMPRESA TESTE:03715067000109' },
  ]);
  cert.setIssuer([{ name: 'commonName', value: 'AC TESTE' }]);
  cert.sign(par.privateKey);
  return {
    titular: 'EMPRESA TESTE',
    cnpj: '03715067000109',
    emissor: 'AC TESTE',
    numeroSerie: '01',
    validoDe: cert.validity.notBefore,
    validoAte: cert.validity.notAfter,
    certificado: cert,
    cadeia: [],
    chavePrivada: par.privateKey,
  };
}

describe('Distribuição DF-e', () => {
  it('monta o pedido da NF-e com NSU de 15 dígitos e o UF do autor', () => {
    const xml = montarDistribuicao({
      servico: 'nfe',
      tpAmb: '1',
      cUFAutor: '50',
      cnpj: '03715067000109',
      ultNsu: '123',
    });
    expect(xml).toContain(
      '<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe">',
    );
    expect(xml).toContain(
      '<distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01">',
    );
    expect(xml).toContain('<ultNSU>000000000000123</ultNSU>');
    expect(xml).toContain('<cUFAutor>50</cUFAutor>');
  });

  it('monta o pedido do CT-e no namespace do CT-e', () => {
    const xml = montarDistribuicao({
      servico: 'cte',
      tpAmb: '2',
      cUFAutor: '50',
      cnpj: '03715067000109',
      ultNsu: '0',
    });
    expect(xml).toContain(
      '<cteDadosMsg><distDFeInt xmlns="http://www.portalfiscal.inf.br/cte" versao="1.00">',
    );
    expect(xml).toContain('<tpAmb>2</tpAmb>');
  });

  it('lê o retorno e descompacta cada documento', () => {
    const res =
      `<resNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><chNFe>${CHAVE}</chNFe>` +
      '<CNPJ>11222333000144</CNPJ><xNome>FORNECEDOR &amp; CIA</xNome><IE>1</IE>' +
      '<dhEmi>2026-12-10T09:00:00-03:00</dhEmi><tpNF>1</tpNF><vNF>1500.50</vNF>' +
      '<digVal>x</digVal><dhRecbto>2026-12-10T09:01:00-03:00</dhRecbto><nProt>150260000000001</nProt><cSitNFe>1</cSitNFe></resNFe>';
    const resposta =
      '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>' +
      '<nfeDistDFeInteresseResponse><nfeDistDFeInteresseResult>' +
      '<retDistDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb>' +
      '<verAplic>1</verAplic><cStat>138</cStat><xMotivo>Documento(s) localizado(s)</xMotivo>' +
      '<dhResp>2026-12-12T10:00:00-03:00</dhResp><ultNSU>000000000000002</ultNSU><maxNSU>000000000000009</maxNSU>' +
      `<loteDistDFeInt><docZip NSU="000000000000001" schema="resNFe_v1.01.xsd">${zip(res)}</docZip>` +
      '<docZip NSU="000000000000002" schema="resNFe_v1.01.xsd">nao-e-gzip</docZip></loteDistDFeInt>' +
      '</retDistDFeInt></nfeDistDFeInteresseResult></nfeDistDFeInteresseResponse></soap:Body></soap:Envelope>';

    const ret = lerDistribuicao(resposta);
    expect(ret).toMatchObject({
      cStat: '138',
      ultNsu: '000000000000002',
      maxNsu: '000000000000009',
    });
    // O docZip corrompido é descartado; o lote vale.
    expect(ret.documentos).toHaveLength(1);
    expect(ret.documentos[0].schema).toBe('resNFe_v1.01.xsd');

    expect(lerResumoNfe(ret.documentos[0].xml)).toEqual({
      chave: CHAVE,
      emitenteDocumento: '11222333000144',
      emitenteNome: 'FORNECEDOR & CIA',
      dtEmissao: '2026-12-10',
      tipoNf: '1',
      valorTotal: 1500.5,
      protocolo: '150260000000001',
      situacaoSefaz: 'autorizada',
    });
  });

  it('nada localizado (137) vem sem documentos', () => {
    const ret = lerDistribuicao(
      '<retDistDFeInt><cStat>137</cStat><xMotivo>Nenhum documento localizado</xMotivo>' +
        '<ultNSU>000000000000050</ultNSU><maxNSU>000000000000050</maxNSU></retDistDFeInt>',
    );
    expect(ret.cStat).toBe('137');
    expect(ret.documentos).toEqual([]);
  });

  it('resposta sem retDistDFeInt é erro de comunicação', () => {
    expect(() => lerDistribuicao('<html>erro</html>')).toThrow(
      'sem o retorno da Distribuição',
    );
  });

  it('resumo cancelado e evento de cancelamento', () => {
    const res = `<resNFe><chNFe>${CHAVE}</chNFe><CNPJ>1</CNPJ><cSitNFe>3</cSitNFe></resNFe>`;
    expect(lerResumoNfe(res)?.situacaoSefaz).toBe('cancelada');
    expect(
      lerEvento(
        `<resEvento versao="1.01"><cOrgao>50</cOrgao><CNPJ>1</CNPJ><chNFe>${CHAVE}</chNFe>` +
          '<dhEvento>x</dhEvento><tpEvento>110111</tpEvento></resEvento>',
      ),
    ).toEqual({ chave: CHAVE, tpEvento: '110111' });
    expect(
      lerEvento(
        `<procEventoCTe><eventoCTe><infEvento><chCTe>${CHAVE}</chCTe><tpEvento>110111</tpEvento></infEvento></eventoCTe></procEventoCTe>`,
      ),
    ).toEqual({ chave: CHAVE, tpEvento: '110111' });
  });

  it('número, série e modelo saem da chave', () => {
    expect(dadosDaChave(CHAVE)).toEqual({
      modelo: '55',
      serie: '1',
      numero: '12345',
    });
  });

  it('código IBGE da UF', () => {
    expect(codigoUf('ms')).toBe('50');
    expect(codigoUf('SP')).toBe('35');
    expect(codigoUf(null)).toBeNull();
  });
});

describe('Ciência da Operação', () => {
  const certificado = certificadoDeTeste();

  it('hora de Brasília, um minuto para trás', () => {
    expect(dataHoraBrasilia(new Date('2026-12-12T15:30:45Z'))).toBe(
      '2026-12-12T12:29:45-03:00',
    );
  });

  it('monta o lote com o Id do evento e assina o infEvento', () => {
    const xml = montarCiencia({
      chaves: [CHAVE],
      cnpj: '03715067000109',
      tpAmb: '1',
      certificado,
      agora: new Date('2026-12-12T15:30:45Z'),
    });
    const id = `ID210210${CHAVE}01`;
    expect(xml).toContain(`<infEvento Id="${id}"><cOrgao>91</cOrgao>`);
    expect(xml).toContain('<descEvento>Ciencia da Operacao</descEvento>');
    expect(xml).toContain(`<Reference URI="#${id}">`);

    // Digest = SHA-1 da forma canônica do infEvento (com o namespace herdado).
    const inf = /<infEvento [\s\S]*?<\/infEvento>/.exec(xml)![0];
    const canonico = inf.replace(
      '<infEvento ',
      '<infEvento xmlns="http://www.portalfiscal.inf.br/nfe" ',
    );
    const md = forge.md.sha1.create();
    md.update(canonico, 'utf8');
    const digest = /<DigestValue>(.*?)<\/DigestValue>/.exec(xml)![1];
    expect(digest).toBe(forge.util.encode64(md.digest().getBytes()));

    // A assinatura confere com o crypto do Node (implementação independente).
    const signedInfo = /<SignedInfo>[\s\S]*?<\/SignedInfo>/
      .exec(xml)![0]
      .replace(
        '<SignedInfo>',
        '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">',
      );
    const valor = /<SignatureValue>(.*?)<\/SignatureValue>/.exec(xml)![1];
    const verificador = createVerify('RSA-SHA1');
    verificador.update(signedInfo, 'utf8');
    expect(
      verificador.verify(
        forge.pki.certificateToPem(certificado.certificado),
        valor,
        'base64',
      ),
    ).toBe(true);
  });

  it('recusa lote vazio ou acima de 20', () => {
    expect(() =>
      montarCiencia({ chaves: [], cnpj: '1', tpAmb: '1', certificado }),
    ).toThrow();
    expect(() =>
      montarCiencia({
        chaves: Array<string>(21).fill(CHAVE),
        cnpj: '1',
        tpAmb: '1',
        certificado,
      }),
    ).toThrow();
  });

  it('lê o retorno: registrado, duplicidade e rejeição', () => {
    const outra = CHAVE.replace(/5$/, '6');
    const terceira = CHAVE.replace(/5$/, '7');
    const ret = (chave: string, cStat: string, motivo: string) =>
      `<retEvento versao="1.00"><infEvento><tpAmb>1</tpAmb><cStat>${cStat}</cStat><xMotivo>${motivo}</xMotivo><chNFe>${chave}</chNFe></infEvento></retEvento>`;
    const resposta =
      '<retEnvEvento versao="1.00"><idLote>1</idLote><cStat>128</cStat><xMotivo>Lote processado</xMotivo>' +
      ret(CHAVE, '135', 'Evento registrado e vinculado a NF-e') +
      ret(outra, '573', 'Duplicidade de evento') +
      ret(terceira, '596', 'Evento apresentado apos o prazo permitido') +
      '</retEnvEvento>';
    const r = lerRetornoCiencia(resposta, [
      CHAVE,
      outra,
      terceira,
      '9'.repeat(44),
    ]);
    expect(r.map((x) => x.ok)).toEqual([true, true, false, false]);
    expect(r[2].motivo).toContain('prazo');
    expect(r[3].motivo).toContain('não devolveu');
  });

  it('lote recusado inteiro devolve o motivo para todas as chaves', () => {
    const r = lerRetornoCiencia(
      '<retEnvEvento><cStat>215</cStat><xMotivo>Falha no schema XML</xMotivo></retEnvEvento>',
      [CHAVE],
    );
    expect(r).toEqual([
      { chave: CHAVE, ok: false, cStat: '215', motivo: 'Falha no schema XML' },
    ]);
  });
});

describe('Data inicial da busca (SEFAZ_DFE_DATA_INICIAL)', () => {
  it('lê AAAA-MM-DD e DD/MM/AAAA; vazio ou inválido = sem limite', () => {
    expect(lerDataInicial('2026-12-01')).toBe('2026-12-01');
    expect(lerDataInicial(' 01/12/2026 ')).toBe('2026-12-01');
    expect(lerDataInicial('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
    expect(lerDataInicial('')).toBeNull();
    expect(lerDataInicial(null)).toBeNull();
    expect(lerDataInicial('2026-02-30')).toBeNull();
    expect(lerDataInicial('ontem')).toBeNull();
  });

  it('descarta só o emitido antes; sem data ou sem emissão, entra', () => {
    expect(antesDaDataInicial('2026-11-30', '2026-12-01')).toBe(true);
    expect(antesDaDataInicial('2026-12-01', '2026-12-01')).toBe(false);
    expect(antesDaDataInicial('2026-11-30', null)).toBe(false);
    expect(antesDaDataInicial(null, '2026-12-01')).toBe(false);
  });
});
