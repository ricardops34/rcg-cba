import { extrairCte } from './cte-xml';
import { juntarNumPdf } from '../notas-saida/danfe-pdf';
import { desenharDacte } from './dacte-pdf';
import type { CteDados } from './cte-xml';

const montarDactesPdf = (ctes: CteDados[]) =>
  juntarNumPdf(ctes.map((c) => (doc) => desenharDacte(doc, c)));

const CHAVE = '50261244555666000177570010000001231000001234';
const parte = (tag: string, end: string, nome: string) =>
  `<${tag}><CNPJ>99888777000166</CNPJ><IE>283000000</IE><xNome>${nome}</xNome><fone>6733330000</fone>` +
  `<${end}><xLgr>RUA DAS FLORES</xLgr><nro>100</nro><xBairro>CENTRO</xBairro><xMun>CAMPO GRANDE</xMun><CEP>79000000</CEP><UF>MS</UF></${end}></${tag}>`;
const cte = (notas: number, o: { mod?: string; prot?: boolean } = {}) =>
  `<cteProc><CTe><infCte Id="CTe${CHAVE}" versao="4.00">` +
  `<ide><CFOP>5353</CFOP><natOp>PRESTACAO DE SERVICO DE TRANSPORTE</natOp><mod>${o.mod ?? '57'}</mod><serie>1</serie><nCT>123</nCT><dhEmi>2026-12-06T10:00:00-04:00</dhEmi><tpAmb>1</tpAmb><tpCTe>0</tpCTe><modal>01</modal><tpServ>0</tpServ><xMunIni>CAMPO GRANDE</xMunIni><UFIni>MS</UFIni><xMunFim>DOURADOS</xMunFim><UFFim>MS</UFFim><toma3><toma>0</toma></toma3></ide>` +
  '<compl><xObs>ENTREGAR NO PERIODO DA MANHA</xObs><ObsCont xCampo="PLACA"><xTexto>ABC1D23</xTexto></ObsCont></compl>' +
  parte('emit', 'enderEmit', 'TRANSPORTADORA RAPIDA LTDA') +
  parte('rem', 'enderReme', 'DISTRIBUIDORA REMETENTE LTDA') +
  parte('dest', 'enderDest', 'CLIENTE DESTINATARIO LTDA') +
  '<vPrest><vTPrest>350.40</vTPrest><vRec>350.40</vRec><Comp><xNome>FRETE PESO</xNome><vComp>300.00</vComp></Comp><Comp><xNome>GRIS</xNome><vComp>50.40</vComp></Comp></vPrest>' +
  '<imp><ICMS><ICMS00><CST>00</CST><vBC>350.40</vBC><pICMS>12.00</pICMS><vICMS>42.05</vICMS></ICMS00></ICMS></imp>' +
  '<infCTeNorm><infCarga><vCarga>12500.00</vCarga><proPred>MATERIAL DE LIMPEZA</proPred><infQ><cUnid>01</cUnid><tpMed>PESO BRUTO</tpMed><qCarga>250.5000</qCarga></infQ><infQ><cUnid>03</cUnid><tpMed>VOLUMES</tpMed><qCarga>18.0000</qCarga></infQ></infCarga>' +
  `<infDoc>${`<infNFe><chave>50261211222333000181550010000099991000099990</chave></infNFe>`.repeat(notas)}</infDoc>` +
  '<infModal><rodo><RNTRC>12345678</RNTRC></rodo></infModal></infCTeNorm></infCte>' +
  `<infCTeSupl><qrCodCTe>https://dfe-portal.svrs.rs.gov.br/cte/qrCode?chCTe=${CHAVE}&amp;tpAmb=1</qrCodCTe></infCTeSupl></CTe>` +
  (o.prot === false
    ? ''
    : '<protCTe><infProt><dhRecbto>2026-12-06T10:01:00-04:00</dhRecbto><nProt>150260000111111</nProt><cStat>100</cStat></infProt></protCTe>') +
  '</cteProc>';

const texto = (pdf: Buffer) => pdf.toString('latin1');
const paginas = (pdf: Buffer) =>
  (texto(pdf).match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe('DACTE', () => {
  it('lê do XML o que imprime', () => {
    expect(extrairCte(cte(1))).toMatchObject({
      chave: CHAVE,
      inicio: 'CAMPO GRANDE - MS',
      fim: 'DOURADOS - MS',
      tomador: { nome: 'DISTRIBUIDORA REMETENTE LTDA' },
      valorTotal: 350.4,
      rntrc: '12345678',
      icms: { situacao: '00 - TRIBUTAÇÃO NORMAL ICMS', valor: 42.05 },
      documentos: [{ tipo: 'NF-E', numero: '001/000009999' }],
      observacoes: 'ENTREGAR NO PERIODO DA MANHA\nPLACA: ABC1D23',
      qrCode: `https://dfe-portal.svrs.rs.gov.br/cte/qrCode?chCTe=${CHAVE}&tpAmb=1`,
    });
  });

  it('muitas notas seguem em outra folha, e o próximo volta à folha 1', async () => {
    const pdf = await montarDactesPdf([
      extrairCte(cte(90)),
      extrairCte(cte(1)),
    ]);
    expect(paginas(pdf)).toBe(3);
    expect(texto(pdf)).toContain('(1/2)');
    expect(texto(pdf)).toContain('(2/2)');
    expect(texto(pdf)).toContain('(1/1)');
    expect(texto(pdf)).not.toContain('SEM VALOR FISCAL');
  });

  it('cancelado e sem protocolo saem carimbados', async () => {
    const cancelado = { ...extrairCte(cte(1)), cancelado: true };
    expect(texto(await montarDactesPdf([cancelado]))).toContain(
      'CT-e CANCELADO',
    );
    expect(
      texto(await montarDactesPdf([extrairCte(cte(1, { prot: false }))])),
    ).toContain('SEM VALOR FISCAL');
  });

  it('CT-e OS é recusado: o leiaute é outro', () => {
    expect(() => extrairCte(cte(1, { mod: '67' }))).toThrow('CT-e OS');
  });
});
