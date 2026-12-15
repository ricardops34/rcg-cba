import {
  DocumentoXmlInvalidoError,
  ehContraEmpresa,
  lerDocumentoFiscal,
  lerEmitente,
  papelDoFrete,
} from './documento-xml';
import { decodificarXml } from './central-notas.service';
import { montarDanfePdf } from '../notas-saida/danfe-pdf';
import { extrairNfe } from '../notas-saida/nfe-xml';

const EMPRESA = '11222333000181';
const CHAVE_NFE = '50261299888777000166550010000045671000045678';

/** NF-e do fornecedor 99888777000166 para a empresa, com dois itens. */
const NFE = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe>
<infNFe Id="NFe${CHAVE_NFE}" versao="4.00">
<ide><mod>55</mod><serie>1</serie><nNF>4567</nNF><natOp>VENDA</natOp><dhEmi>2026-12-05T09:00:00-04:00</dhEmi><tpNF>1</tpNF></ide>
<emit><CNPJ>99888777000166</CNPJ><xNome>DISTRIBUIDORA XYZ &amp; CIA</xNome><enderEmit><xMun>SAO PAULO</xMun><UF>SP</UF></enderEmit></emit>
<dest><CNPJ>11222333000270</CNPJ><xNome>EMPRESA FILIAL</xNome><enderDest><xMun>CAMPO GRANDE</xMun><UF>MS</UF></enderDest></dest>
<det nItem="1"><prod><cProd>ABC-1</cProd><cEAN>7891234567895</cEAN><xProd>CAIXA</xProd><NCM>48191000</NCM><CFOP>6102</CFOP><uCom>CX</uCom><qCom>10.0000</qCom><vUnCom>12.5000</vUnCom><vProd>125.00</vProd><vDesc>5.00</vDesc><xPed>000815</xPed><nItemPed>0001</nItemPed></prod>
<imposto><ICMS><ICMS10><orig>0</orig><CST>10</CST><vBC>120.00</vBC><pICMS>12.00</pICMS><vICMS>14.40</vICMS><vICMSST>8.00</vICMSST></ICMS10></ICMS><IPI><IPITrib><pIPI>5.00</pIPI><vIPI>6.00</vIPI></IPITrib></IPI></imposto></det>
<det nItem="2"><prod><cProd>ABC-2</cProd><cEAN>SEM GTIN</cEAN><cEANTrib>SEM GTIN</cEANTrib><xProd>FITA</xProd><CFOP>6102</CFOP><uCom>UN</uCom><qCom>1</qCom><vUnCom>3</vUnCom><vProd>3.00</vProd></prod>
<imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
<total><ICMSTot><vProd>128.00</vProd><vDesc>5.00</vDesc><vICMS>14.40</vICMS><vST>8.00</vST><vIPI>6.00</vIPI><vFrete>0</vFrete><vNF>137.00</vNF></ICMSTot></total>
<cobr><dup><nDup>001</nDup><dVenc>2027-01-05</dVenc><vDup>137.00</vDup></dup></cobr>
<infAdic><infCpl>Pedido 815</infCpl></infAdic>
</infNFe></NFe>
<protNFe><infProt><cStat>100</cStat><nProt>135260000999999</nProt></infProt></protNFe></nfeProc>`;

const CHAVE_CTE = '50261244555666000177570010000001231000001234';
// NF-e transportada emitida pela empresa (CNPJ 11222333000181 nas posições 7-20).
const NFE_DA_EMPRESA = '50261211222333000181550010000099991000099990';

const cte = (
  toma: string,
  notas: string[],
) => `<?xml version="1.0" encoding="UTF-8"?>
<cteProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00"><CTe>
<infCte Id="CTe${CHAVE_CTE}" versao="4.00">
<ide><CFOP>5353</CFOP><natOp>PRESTACAO DE SERVICO</natOp><mod>57</mod><serie>1</serie><nCT>123</nCT><dhEmi>2026-12-06T10:00:00-04:00</dhEmi><toma3><toma>${toma}</toma></toma3></ide>
<emit><CNPJ>44555666000177</CNPJ><xNome>TRANSPORTADORA RAPIDA</xNome><enderEmit><xMun>CAMPO GRANDE</xMun><UF>MS</UF></enderEmit></emit>
<rem><CNPJ>99888777000166</CNPJ><xNome>DISTRIBUIDORA XYZ</xNome><enderReme><xMun>SAO PAULO</xMun><UF>SP</UF></enderReme></rem>
<dest><CNPJ>${EMPRESA}</CNPJ><xNome>EMPRESA</xNome><enderDest><xMun>CAMPO GRANDE</xMun><UF>MS</UF></enderDest></dest>
<vPrest><vTPrest>350.00</vTPrest><vRec>350.00</vRec></vPrest>
<imp><ICMS><ICMS00><CST>00</CST><vBC>350.00</vBC><pICMS>12.00</pICMS><vICMS>42.00</vICMS></ICMS00></ICMS></imp>
<infCTeNorm><infDoc>${notas.map((c) => `<infNFe><chave>${c}</chave></infNFe>`).join('')}</infDoc></infCTeNorm>
</infCte></CTe>
<protCTe><infProt><cStat>100</cStat><nProt>150260000111111</nProt></infProt></protCTe></cteProc>`;

describe('lerDocumentoFiscal — NF-e', () => {
  const doc = lerDocumentoFiscal(NFE);

  it('lê cabeçalho, totais e protocolo', () => {
    expect(doc).toMatchObject({
      chave: CHAVE_NFE,
      modelo: '55',
      numero: '4567',
      serie: '1',
      dtEmissao: '2026-12-05',
      emitente: {
        documento: '99888777000166',
        nome: 'DISTRIBUIDORA XYZ & CIA',
        uf: 'SP',
      },
      destinatario: { documento: '11222333000270' },
      valorTotal: 137,
      valorIcmsSt: 8,
      valorIpi: 6,
      protocolo: '135260000999999',
      situacaoSefaz: 'autorizada',
      cfop: '6102',
    });
    expect(doc.duplicatas).toEqual([
      { numero: '001', vencimento: '2027-01-05', valor: 137 },
    ]);
  });

  it('lê os itens com EAN, ST e o pedido citado; "SEM GTIN" não é EAN', () => {
    expect(doc.itens).toHaveLength(2);
    expect(doc.itens[0]).toMatchObject({
      numeroItem: 1,
      codigo: 'ABC-1',
      ean: '7891234567895',
      cst: '010',
      quantidade: 10,
      valorDesconto: 5,
      valorIcmsSt: 8,
      valorIpi: 6,
      pedidoNumero: '000815',
      pedidoItem: '0001',
    });
    expect(doc.itens[1]).toMatchObject({
      ean: null,
      cst: '0102',
      valorIcms: 0,
    });
  });

  it('é contra a empresa pela raiz do CNPJ (filial)', () => {
    expect(ehContraEmpresa(doc, EMPRESA)).toBe(true);
    expect(ehContraEmpresa(doc, '55666777000199')).toBe(false);
  });

  it('marca cancelada pelo status do protocolo', () => {
    expect(
      lerDocumentoFiscal(
        NFE.replace('<cStat>100</cStat>', '<cStat>101</cStat>'),
      ).situacaoSefaz,
    ).toBe('cancelada');
    expect(
      lerDocumentoFiscal(NFE.replace(/<protNFe>.*<\/protNFe>/s, ''))
        .situacaoSefaz,
    ).toBeNull();
  });
});

describe('lerDocumentoFiscal — CT-e', () => {
  it('lê o CT-e e acha o tomador pelo toma3 (3 = destinatário)', () => {
    const doc = lerDocumentoFiscal(cte('3', [CHAVE_NFE]));
    expect(doc).toMatchObject({
      chave: CHAVE_CTE,
      modelo: '57',
      numero: '123',
      cfop: '5353',
      valorTotal: 350,
      valorIcms: 42,
      destinatario: { papel: 'tomador', documento: EMPRESA },
      referenciados: [CHAVE_NFE],
      situacaoSefaz: 'autorizada',
    });
    expect(doc.partes.map((p) => p.papel)).toEqual([
      'remetente',
      'destinatario',
      'tomador',
    ]);
    expect(ehContraEmpresa(doc, EMPRESA)).toBe(true);
  });

  it('lê a carga: peso da balança antes do cubado, tonelada em kg', () => {
    const q = (u: string, t: string, n: string) =>
      `<infQ><cUnid>${u}</cUnid><tpMed>${t}</tpMed><qCarga>${n}</qCarga></infQ>`;
    const ler = (infQ: string) =>
      lerDocumentoFiscal(
        cte('3', []).replace(
          '<infCTeNorm>',
          `<infCTeNorm><infCarga><vCarga>1.00</vCarga>${infQ}</infCarga>`,
        ),
      ).carga;
    expect(
      ler(
        q('01', 'PESO CUBADO', '900.0000') +
          q('01', 'PESO BASE DE CALCULO', '800.0000') +
          q('01', 'PESO REAL', '250.5000') +
          q('03', 'PALETES', '2.0000') +
          q('03', 'VOLUMES', '18.0000') +
          q('00', 'M3', '1.2500'),
      ),
    ).toEqual({ pesoKg: 250.5, volumes: 18, cubagemM3: 1.25 });
    expect(ler(q('02', 'PESO BRUTO', '1.5000')).pesoKg).toBe(1500);
    expect(ler(q('01', 'PESO BRUTO', '0.0000')).pesoKg).toBeNull();
  });

  it('não é contra a empresa quando ela não é a tomadora', () => {
    const doc = lerDocumentoFiscal(cte('0', [CHAVE_NFE]));
    expect(doc.destinatario.documento).toBe('99888777000166');
    expect(ehContraEmpresa(doc, EMPRESA)).toBe(false);
  });

  it('papel do frete: compra quando a NF-e é do fornecedor, venda quando é da empresa', () => {
    expect(
      papelDoFrete(lerDocumentoFiscal(cte('3', [CHAVE_NFE])), EMPRESA),
    ).toBe('compra');
    expect(
      papelDoFrete(lerDocumentoFiscal(cte('3', [NFE_DA_EMPRESA])), EMPRESA),
    ).toBe('venda');
    expect(papelDoFrete(lerDocumentoFiscal(cte('3', [])), EMPRESA)).toBeNull();
  });
});

describe('lerDocumentoFiscal — recusas', () => {
  it('recusa XML que não é NF-e nem CT-e', () => {
    expect(() =>
      lerDocumentoFiscal('<?xml version="1.0"?><pedido><n>1</n></pedido>'),
    ).toThrow(DocumentoXmlInvalidoError);
  });

  it('recusa evento de cancelamento com mensagem própria', () => {
    expect(() =>
      lerDocumentoFiscal(
        '<procEventoNFe><evento><infEvento Id="ID1101"/></evento></procEventoNFe>',
      ),
    ).toThrow(/Evento ou resumo/);
  });

  it('recusa NFC-e', () => {
    expect(() =>
      lerDocumentoFiscal(NFE.replace('<mod>55</mod>', '<mod>65</mod>')),
    ).toThrow(/NFC-e/);
  });

  it('não resolve entidade externa (XXE)', () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${NFE.replace(
      'DISTRIBUIDORA XYZ &amp; CIA',
      '&e;',
    ).replace(/^<\?xml[^>]*>/, '')}`;
    expect(lerDocumentoFiscal(xxe).emitente.nome).toBe('&e;');
  });
});

describe('decodificarXml', () => {
  it('respeita ISO-8859-1 declarado no prólogo', () => {
    const latin = Buffer.from(
      '<?xml version="1.0" encoding="ISO-8859-1"?><a>AÇÚCAR</a>',
      'latin1',
    );
    expect(decodificarXml(latin)).toContain('AÇÚCAR');
  });

  it('tira o BOM do UTF-8', () => {
    const utf = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('<a>é</a>', 'utf8'),
    ]);
    expect(decodificarXml(utf)).toBe('<a>é</a>');
  });
});

describe('DANFE do documento recebido', () => {
  it('gera o PDF a partir do XML da NF-e recebida', () => {
    const pdf = montarDanfePdf(extrairNfe(NFE));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('lerEmitente', () => {
  it('lê os dados de cadastro do emitente', () => {
    const xml = NFE.replace(
      '<enderEmit><xMun>SAO PAULO</xMun><UF>SP</UF></enderEmit>',
      '<xFant>XYZ</xFant><enderEmit><xLgr>RUA A</xLgr><nro>10</nro><xBairro>CENTRO</xBairro><cMun>3550308</cMun><xMun>SAO PAULO</xMun><UF>SP</UF><CEP>01001-000</CEP><fone>1133334444</fone></enderEmit><IE>123456789</IE>',
    );
    expect(lerEmitente(xml)).toMatchObject({
      cnpjCpf: '99888777000166',
      tipoPessoa: 'juridica',
      razaoSocial: 'DISTRIBUIDORA XYZ & CIA',
      nomeFantasia: 'XYZ',
      inscricaoEstadual: '123456789',
      endereco: 'RUA A, 10',
      bairro: 'CENTRO',
      codigoMunicipio: '3550308',
      uf: 'SP',
      cep: '01001000',
      telefone: '1133334444',
    });
  });

  it('recusa XML sem emitente', () => {
    expect(() =>
      lerEmitente('<nfeProc><NFe><infNFe></infNFe></NFe></nfeProc>'),
    ).toThrow(DocumentoXmlInvalidoError);
  });
});
