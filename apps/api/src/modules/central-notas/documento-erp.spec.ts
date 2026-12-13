import {
  DocumentoNaoVaiAoErpError,
  montarDocumentoErp,
  textoErp,
  xmlParaArquivo,
} from './documento-erp';

const CHAVE = '50261299888777000166550010000045671000045678';

const nfe = (
  o: { finNFe?: string; tpNF?: string; valores?: string } = {},
) => `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00"><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><mod>55</mod><serie>1</serie><nNF>4567</nNF><natOp>VENDA DE PRODUÇÃO</natOp><dhEmi>2026-12-05T09:00:00-04:00</dhEmi><tpNF>${o.tpNF ?? '1'}</tpNF><finNFe>${o.finNFe ?? '1'}</finNFe></ide>
<emit><CNPJ>99888777000166</CNPJ><xNome>DISTRIBUIDORA SÃO JOÃO</xNome><xFant>SÃO JOÃO</xFant><enderEmit><UF>SP</UF></enderEmit></emit>
<dest><CNPJ>11222333000181</CNPJ><xNome>EMPRESA</xNome></dest>
<det nItem="1"><prod><cProd>ABC-1</cProd><xProd>ÁGUA 5º GRAU</xProd><NCM>48191000</NCM><CFOP>6102</CFOP><uCom>CX</uCom>${o.valores ?? '<qCom>10.0000</qCom><vUnCom>12.5000</vUnCom><vProd>125.00</vProd>'}<vFrete>7.00</vFrete><vSeg>1.50</vSeg><vDesc>5.00</vDesc><vOutro>2.00</vOutro><xPed>000815</xPed><nItemPed>1</nItemPed></prod>
<imposto><ICMS><ICMS10><orig>0</orig><CST>10</CST><vICMSST>8.00</vICMSST></ICMS10></ICMS></imposto></det>
<total><ICMSTot><vProd>${o.valores ? '0.00' : '125.00'}</vProd><vFrete>7.00</vFrete><vSeg>1.50</vSeg><vDesc>5.00</vDesc><vOutro>2.00</vOutro><vNF>130.50</vNF></ICMSTot></total>
<transp><modFrete>0</modFrete><transporta><CNPJ>44555666000177</CNPJ></transporta><veicTransp><placa>ABC1D23</placa></veicTransp>
<vol><qVol>3</qVol><esp>CAIXA</esp><pesoL>10.5</pesoL><pesoB>11</pesoB></vol><vol><qVol>1</qVol><esp>PALETE</esp><pesoL>1</pesoL><pesoB>2</pesoB></vol></transp>
<infAdic><infCpl>Pedido 815 — conferir</infCpl></infAdic>
</infNFe></NFe><protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>`;

describe('montarDocumentoErp', () => {
  it('monta cabeçalho, transporte e itens do XML', () => {
    const d = montarDocumentoErp(nfe());
    expect(d).toMatchObject({
      chave: CHAVE,
      versao: '4.00',
      tipo: 'N',
      numero: '4567',
      serie: '1',
      dtEmissao: '2026-12-05',
      emitenteDocumento: '99888777000166',
      emitenteNome: 'DISTRIBUIDORA SAO JOAO',
      emitenteFantasia: 'SAO JOAO',
      emitenteUf: 'SP',
      destinatarioDocumento: '11222333000181',
      naturezaOperacao: 'VENDA DE PRODUCAO',
      valorProdutos: 125,
      valorFrete: 7,
      valorSeguro: 1.5,
      valorDespesa: 2,
      valorDesconto: 5,
      tipoFrete: 'C',
      transportadorDocumento: '44555666000177',
      placa: 'ABC1D23',
      pesoLiquido: 11.5,
      pesoBruto: 13,
      volumes: [
        { especie: 'CAIXA', quantidade: 3 },
        { especie: 'PALETE', quantidade: 1 },
      ],
      observacao: 'Pedido 815 conferir',
    });
    expect(d.itens).toEqual([
      {
        numeroItem: 1,
        codigo: 'ABC-1',
        descricao: 'AGUA 5. GRAU',
        ncm: '48191000',
        cfop: '6102',
        unidade: 'CX',
        quantidade: 10,
        valorUnitario: 12.5,
        valorTotal: 125,
        valorDesconto: 5,
        valorFrete: 7,
        valorSeguro: 1.5,
        valorDespesa: 2,
        pedidoNumero: '000815',
        pedidoItem: '1',
      },
    ]);
  });

  it('complemento de ST com preço zero usa o ST do item', () => {
    const d = montarDocumentoErp(
      nfe({
        finNFe: '2',
        valores: '<qCom>0</qCom><vUnCom>0</vUnCom><vProd>0.00</vProd>',
      }),
    );
    expect(d.tipo).toBe('C');
    expect(d.itens[0]).toMatchObject({ valorUnitario: 8, valorTotal: 8 });
    expect(d.valorProdutos).toBe(8);
  });

  it('devolução é tipo D', () => {
    expect(montarDocumentoErp(nfe({ finNFe: '4' })).tipo).toBe('D');
  });

  it('recusa ajuste e nota de entrada do emitente', () => {
    expect(() => montarDocumentoErp(nfe({ finNFe: '3' }))).toThrow(
      DocumentoNaoVaiAoErpError,
    );
    expect(() => montarDocumentoErp(nfe({ tpNF: '0' }))).toThrow(
      DocumentoNaoVaiAoErpError,
    );
  });
});

const CTE = '50261244555666000177570010000012341000012345';
const cte = (
  o: { mod?: string; tpCTe?: string; valor?: string } = {},
) => `<?xml version="1.0" encoding="UTF-8"?>
<cteProc versao="4.00"><CTe><infCte Id="CTe${CTE}" versao="4.00">
<ide><CFOP>5353</CFOP><natOp>TRANSPORTE</natOp><mod>${o.mod ?? '57'}</mod><serie>1</serie><nCT>1234</nCT><dhEmi>2026-12-06T10:00:00-04:00</dhEmi><tpCTe>${o.tpCTe ?? '0'}</tpCTe><toma3><toma>0</toma></toma3></ide>
<emit><CNPJ>44555666000177</CNPJ><xNome>TRANSPORTADORA</xNome><enderEmit><UF>MS</UF></enderEmit></emit>
<rem><CNPJ>11222333000181</CNPJ><xNome>EMPRESA</xNome></rem>
<vPrest><vTPrest>${o.valor ?? '350.40'}</vTPrest></vPrest>
<infCTeNorm><infDoc><infNFe><chave>${CHAVE}</chave></infNFe></infDoc></infCTeNorm>
</infCte></CTe><protCTe><infProt><cStat>100</cStat></infProt></protCTe></cteProc>`;

describe('CT-e para o ERP', () => {
  it('vira um item de frete com o valor da prestação', () => {
    const d = montarDocumentoErp(cte());
    expect(d).toMatchObject({
      chave: CTE,
      modelo: '57',
      tipo: 'N',
      numero: '1234',
      dtEmissao: '2026-12-06',
      emitenteDocumento: '44555666000177',
      destinatarioDocumento: '11222333000181',
      valorProdutos: 350.4,
      valorFrete: 0,
      observacao: `Documentos originarios: ${CHAVE}`,
    });
    expect(d.itens).toHaveLength(1);
    expect(d.itens[0]).toMatchObject({
      codigo: 'FRETE',
      quantidade: 1,
      valorUnitario: 350.4,
      valorTotal: 350.4,
      cfop: '5353',
    });
  });

  it('recusa CT-e OS, anulação e prestação sem valor', () => {
    for (const o of [{ mod: '67' }, { tpCTe: '2' }, { valor: '0.00' }]) {
      expect(() => montarDocumentoErp(cte(o))).toThrow(
        DocumentoNaoVaiAoErpError,
      );
    }
  });
});

describe('texto e arquivo para o ERP', () => {
  it('tira acento, quebra de linha e o que não é ASCII', () => {
    expect(textoErp('Ação\r\n “teste” n° 1')).toBe('Acao teste n. 1');
    expect(textoErp('  ')).toBeNull();
  });

  it('grava na codificação do prólogo', () => {
    expect(
      xmlParaArquivo(
        '<?xml version="1.0" encoding="ISO-8859-1"?><a>ã</a>',
      ).includes(0xe3),
    ).toBe(true);
    expect(
      xmlParaArquivo('<?xml version="1.0" encoding="UTF-8"?><a>ã</a>').toString(
        'utf8',
      ),
    ).toContain('ã');
  });
});
