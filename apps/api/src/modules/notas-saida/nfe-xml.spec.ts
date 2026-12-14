import { extrairNfe, lerXml, NfeXmlInvalidoError } from './nfe-xml';
import { desenharDanfe, juntarNumPdf, montarDanfePdf } from './danfe-pdf';

/**
 * NF-e reduzida, mas com as armadilhas reais do arquivo que o ERP manda:
 * namespace, `nfeProc` envolvendo nota e protocolo, entidade (`&amp;`),
 * CDATA com `<` dentro, e dois itens com grupos de ICMS diferentes (ICMS00 e
 * ICMSSN102) — o segundo é o que quebra parser que assume nome fixo.
 */
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
<NFe><infNFe Id="NFe50260600000000000191550010001160671000116060" versao="4.00">
<ide><nNF>116067</nNF><serie>1</serie><mod>55</mod><natOp>VENDA DE MERCADORIA</natOp><dhEmi>2026-06-30T10:15:00-04:00</dhEmi><tpNF>1</tpNF></ide>
<emit><CNPJ>00000000000191</CNPJ><xNome>RCG COMERCIO LTDA</xNome>
<enderEmit><xLgr>AV BRASIL</xLgr><nro>1500</nro><xMun>CAMPO GRANDE</xMun><UF>MS</UF></enderEmit><IE>123456789</IE><IEST>987654321</IEST></emit>
<dest><CNPJ>11222333000181</CNPJ><xNome>MERCADO DO JOAO LTDA</xNome>
<enderDest><xLgr>RUA DAS FLORES</xLgr><xMun>DOURADOS</xMun><UF>MS</UF></enderDest></dest>
<det nItem="1"><prod><cProd>P-1</cProd><xProd>PARAFUSO 3/8 &amp; PORCA</xProd><NCM>73181500</NCM><CFOP>5102</CFOP><uCom>PC</uCom><qCom>100.0000</qCom><vUnCom>2.5000</vUnCom><vProd>250.00</vProd></prod>
<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>250.00</vBC><pICMS>17.00</pICMS><vICMS>42.50</vICMS></ICMS00></ICMS><IPI><IPITrib><pIPI>5.00</pIPI><vIPI>12.50</vIPI></IPITrib></IPI></imposto></det>
<det nItem="2"><prod><cProd>P-2</cProd><xProd><![CDATA[ARRUELA <LISA> 3/8]]></xProd><NCM>73182200</NCM><CFOP>5102</CFOP><uCom>PC</uCom><qCom>50.0000</qCom><vUnCom>0.8000</vUnCom><vProd>40.00</vProd></prod>
<imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
<total><ICMSTot><vBC>250.00</vBC><vICMS>42.50</vICMS><vProd>290.00</vProd><vFrete>10.00</vFrete><vIPI>12.50</vIPI><vNF>312.50</vNF></ICMSTot></total>
<transp><modFrete>0</modFrete><transporta><xNome>TRANSPORTES XYZ</xNome><CNPJ>99888777000166</CNPJ><IE>ISENTO</IE><xEnder>R. 13 DE MAIO, 1472</xEnder><xMun>CAMPO GRANDE</xMun><UF>MS</UF></transporta><veicTransp><placa>ABC1D23</placa><UF>MS</UF><RNTC>12345678</RNTC></veicTransp><vol><qVol>2</qVol><esp>CX</esp><nVol>1-2</nVol><pesoB>15.500</pesoB></vol></transp>
<cobr><dup><nDup>001</nDup><dVenc>2026-07-28</dVenc><vDup>312.50</vDup></dup></cobr>
<infAdic><infAdFisco>Operacao sujeita a LC 224</infAdFisco><infCpl>Pedido 4455.</infCpl></infAdic>
</infNFe></NFe>
<protNFe><infProt><cStat>100</cStat><nProt>150260000123456</nProt><dhRecbto>2026-06-30T10:20:00-04:00</dhRecbto></infProt></protNFe>
</nfeProc>`;

/**
 * A mesma nota emitida em dezembro/2026, com os grupos da Reforma Tributária
 * como o ERP já manda (IBSCBS por item, IBSCBSTot), mais o que ainda não
 * apareceu na produção: redução de alíquota (gRed), IS e monofásico.
 */
const XML_RTC = XML.replace(
  '<dhEmi>2026-06-30T10:15:00-04:00</dhEmi>',
  '<dhEmi>2026-12-01T08:00:00-04:00</dhEmi>',
)
  .replace(
    '<IEST>987654321</IEST></emit>',
    '<IEST>987654321</IEST><CRT>3</CRT></emit>',
  )
  .replace(
    '</IPI></imposto></det>',
    '</IPI><IS><CSTIS>000</CSTIS><cClassTribIS>000001</cClassTribIS><vBCIS>250.00</vBCIS><pIS>2.0000</pIS><vIS>5.00</vIS></IS>' +
      '<IBSCBS><CST>200</CST><cClassTrib>200034</cClassTrib><gIBSCBS><vBC>250.00</vBC>' +
      '<gIBSUF><pIBSUF>0.1000</pIBSUF><gRed><pRedAliq>60.0000</pRedAliq><pAliqEfet>0.0400</pAliqEfet></gRed><vIBSUF>0.10</vIBSUF></gIBSUF>' +
      '<gIBSMun><pIBSMun>0</pIBSMun><vIBSMun>0</vIBSMun></gIBSMun><vIBS>0.10</vIBS>' +
      '<gCBS><pCBS>0.9000</pCBS><gRed><pRedAliq>60.0000</pRedAliq><pAliqEfet>0.3600</pAliqEfet></gRed><vCBS>0.90</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>',
  )
  .replace(
    '</ICMSTot></total>',
    '</ICMSTot><ISTot><vIS>5.00</vIS></ISTot><IBSCBSTot><vBCIBSCBS>250.00</vBCIBSCBS>' +
      '<gIBS><gIBSUF><vDif>0</vDif><vDevTrib>0</vDevTrib><vIBSUF>0.10</vIBSUF></gIBSUF><gIBSMun><vDif>0</vDif><vDevTrib>0</vDevTrib><vIBSMun>0</vIBSMun></gIBSMun><vIBS>0.10</vIBS></gIBS>' +
      '<gCBS><vDif>0</vDif><vDevTrib>0</vDevTrib><vCBS>0.90</vCBS></gCBS>' +
      '<gMono><vIBSMono>1.11</vIBSMono><vCBSMono>2.22</vCBSMono><vIBSMonoReten>3.33</vIBSMonoReten><vCBSMonoReten>4.44</vCBSMonoReten></gMono>' +
      '</IBSCBSTot><vNFTot>318.50</vNFTot></total>',
  );

describe('extrairNfe — Reforma Tributária', () => {
  const nfe = extrairNfe(XML_RTC);

  it('lê o CRT e os tributos do item, com a alíquota efetiva quando há redução', () => {
    expect(nfe.crt).toBe('3');
    expect(nfe.itens[0].rtc).toEqual({
      cst: '200',
      classificacao: '200034',
      base: 250,
      aliquotaIbsUf: 0.04,
      valorIbsUf: 0.1,
      aliquotaIbsMun: 0,
      valorIbsMun: 0,
      aliquotaCbs: 0.36,
      valorCbs: 0.9,
      baseIs: 250,
      aliquotaIs: 2,
      valorIs: 5,
    });
    // Item sem os grupos: nada inventado.
    expect(nfe.itens[1].rtc).toBeNull();
  });

  it('lê os totais de IBS/CBS/IS e os monofásicos', () => {
    expect(nfe.totaisRtc).toEqual({
      valorCbs: 0.9,
      valorIbsUf: 0.1,
      valorIbsMun: 0,
      valorIs: 5,
      monofasico: {
        valorIbs: 1.11,
        valorCbs: 2.22,
        valorIbsRetencao: 3.33,
        valorCbsRetencao: 4.44,
      },
    });
  });

  it('nota sem os grupos não tem totais da Reforma', () => {
    expect(extrairNfe(XML).totaisRtc).toBeNull();
  });
});

describe('extrairNfe', () => {
  const nfe = extrairNfe(XML);

  it('lê o que o quadro de transporte e os dados adicionais do DANFE pedem', () => {
    expect(nfe.emitente.inscricaoEstadualSt).toBe('987654321');
    expect(nfe.transporte).toMatchObject({
      inscricaoEstadual: 'ISENTO',
      endereco: 'R. 13 DE MAIO, 1472',
      municipio: 'CAMPO GRANDE',
      placa: 'ABC1D23',
      placaUf: 'MS',
      codigoAntt: '12345678',
      numeracao: '1-2',
    });
    expect(nfe.informacoesFisco).toBe('Operacao sujeita a LC 224');
  });

  it('lê a chave de acesso do atributo Id, sem o prefixo NFe', () => {
    expect(nfe.chave).toBe('50260600000000000191550010001160671000116060');
    expect(nfe.chave).toHaveLength(44);
  });

  it('lê identificação, emitente e destinatário apesar do namespace', () => {
    expect(nfe.numero).toBe('116067');
    expect(nfe.serie).toBe('1');
    expect(nfe.naturezaOperacao).toBe('VENDA DE MERCADORIA');
    expect(nfe.emitente.nome).toBe('RCG COMERCIO LTDA');
    expect(nfe.emitente.endereco.municipio).toBe('CAMPO GRANDE');
    expect(nfe.destinatario.documento).toBe('11222333000181');
  });

  it('lê o protocolo de autorização do nfeProc', () => {
    expect(nfe.protocolo).toBe('150260000123456');
    expect(nfe.cancelada).toBe(false);
  });

  it('decodifica entidade e CDATA na descrição do produto', () => {
    expect(nfe.itens[0].descricao).toBe('PARAFUSO 3/8 & PORCA');
    expect(nfe.itens[1].descricao).toBe('ARRUELA <LISA> 3/8');
  });

  it('lê o ICMS qualquer que seja o grupo de tributação', () => {
    expect(nfe.itens[0].cst).toBe('000');
    expect(nfe.itens[0].aliquotaIcms).toBe(17);
    // Simples Nacional: CSOSN no lugar de CST, e sem base/valor de ICMS.
    expect(nfe.itens[1].cst).toBe('0102');
    expect(nfe.itens[1].valorIcms).toBeNull();
  });

  it('lê totais, duplicatas e transporte', () => {
    expect(nfe.totais.valorTotal).toBe(312.5);
    expect(nfe.totais.valorProdutos).toBe(290);
    expect(nfe.duplicatas).toEqual([
      { numero: '001', vencimento: '2026-07-28', valor: 312.5 },
    ]);
    expect(nfe.transporte.transportador).toBe('TRANSPORTES XYZ');
    expect(nfe.transporte.pesoBruto).toBe(15.5);
  });

  it('marca como cancelada quando o protocolo é de cancelamento', () => {
    const cancelada = extrairNfe(
      XML.replace('<cStat>100</cStat>', '<cStat>101</cStat>'),
    );
    expect(cancelada.cancelada).toBe(true);
  });

  it('recusa XML que não é NF-e', () => {
    expect(() => extrairNfe('<pedido><item/></pedido>')).toThrow(
      NfeXmlInvalidoError,
    );
  });

  it('recusa NF-e sem chave de 44 dígitos', () => {
    expect(() =>
      extrairNfe('<NFe><infNFe Id="NFe123"><ide/></infNFe></NFe>'),
    ).toThrow(NfeXmlInvalidoError);
  });
});

describe('lerXml', () => {
  it('descarta DOCTYPE sem resolver entidade externa (XXE)', () => {
    const raiz = lerXml(
      '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a><b>ok</b></a>',
    );
    expect(raiz.filhos[0].nome).toBe('a');
    expect(raiz.filhos[0].filhos[0].texto).toBe('ok');
  });

  it('trata tag vazia sem desbalancear a árvore', () => {
    const raiz = lerXml('<a><b/><c>2</c></a>');
    expect(raiz.filhos[0].filhos.map((f) => f.nome)).toEqual(['b', 'c']);
  });
});

describe('montarDanfePdf', () => {
  const texto = (pdf: Buffer) => pdf.toString('latin1');

  it('em lote, junta os dois leiautes, cada DANFE contando as próprias folhas', async () => {
    const pdf = texto(
      await juntarNumPdf(
        [XML, XML_RTC].map((x) => (doc) => desenharDanfe(doc, extrairNfe(x))),
      ),
    );
    expect(pdf.match(/FOLHA 01\/01/g)).toHaveLength(2);
    expect(pdf).not.toContain('FOLHA 02');
  });

  it('imprime como o DANFE do ERP: número com 9 dígitos, frete, folha e datas do XML', () => {
    const pdf = texto(montarDanfePdf(extrairNfe(XML)));
    expect(pdf.startsWith('%PDF')).toBe(true);
    expect(pdf).toContain('N. 000116067');
    expect(pdf).toContain('0-REMETENTE');
    expect(pdf).toContain('FOLHA 01/01');
    // Datas lidas como estão no XML: sem fuso, o vencimento não volta um dia
    // (o gerador antigo convertia pelo fuso do servidor, e abaixo de UTC
    // imprimia 27/07 para um dVenc 2026-07-28).
    expect(pdf).toContain('28/07/2026');
    // Protocolo com data e hora, como no ERP.
    expect(pdf).toContain('150260000123456 30/06/2026 10:20:00');
    // infAdFisco em "Informações complementares", antes do protocolo;
    // "Reservado ao fisco" em branco — nos dois leiautes.
    const reservado = pdf.indexOf('RESERVADO AO FISCO');
    expect(pdf.indexOf('Operacao sujeita a LC 224')).toBeGreaterThan(-1);
    expect(pdf.indexOf('Operacao sujeita a LC 224')).toBeLessThan(
      pdf.indexOf('Protocolo: 150260000123456'),
    );
    expect(pdf.indexOf('Operacao sujeita a LC 224', reservado)).toBe(-1);
  });

  it('emitida a partir de 01/12/2026 sai no leiaute da NT 2026.010', () => {
    const pdf = texto(montarDanfePdf(extrairNfe(XML_RTC)));
    // 4.2: CRT e a área reservada do regime de apuração (sem conteúdo).
    expect(pdf).toContain('DIGO DO REGIME TRIBUT');
    expect(pdf).toContain('3 - REGIME NORMAL');
    expect(pdf).toContain('TIPO DE REGIME DE APURA');
    // 4.1: os três blocos de totais, na ordem do modelo.
    const produtos = pdf.indexOf('TOTAL DOS PRODUTOS E TOTAL DA NOTA');
    const icms = pdf.indexOf('TOTAL DO ICMS / IPI');
    const rtc = pdf.indexOf('TOTAL DO IBS / CBS / IS');
    expect(produtos).toBeGreaterThan(-1);
    expect(icms).toBeGreaterThan(produtos);
    expect(rtc).toBeGreaterThan(icms);
    expect(pdf).toContain('VALOR DO IMPOSTO SELETIVO');
    expect(pdf).toContain('VALOR DA CBS MONOF');
    expect(pdf).toContain('4,44');
    // 4.3: colunas novas dos itens.
    expect(pdf).toContain('BASES DE C');
    expect(pdf).toContain('VALOR DOS TRIBUTOS');
    expect(pdf).toContain('IBS MUN');
    // Item no estilo do ERP: cClassTrib, rótulo pontilhado e a alíquota
    // efetiva (não a cheia) quando há gRed.
    expect(pdf).toContain('cClassTrib 200034');
    expect(pdf).toContain('CST....000');
    expect(pdf).toContain('CBS......0,3600%');
    expect(pdf).toContain('IBS UF...0,0400%');
    expect(pdf).not.toContain('0,9000%');
    // Como o ERP: linhas condicionais e ISSQN saem sempre, em branco.
    expect(pdf).toContain('VALOR DO FCP');
    expect(pdf).toContain('ICMS MONOF');
    expect(pdf).toContain('ISSQN');
    // Protocolo com o fuso, como o ERP imprime.
    expect(pdf).toContain('150260000123456 30/06/2026 10:20:00-04:00');
    // infAdFisco em "Informações complementares", antes do infCpl e do
    // protocolo; "Reservado ao fisco" em branco, como no ERP.
    const fisco = pdf.indexOf('Operacao sujeita a LC 224');
    const complementar = pdf.indexOf('Pedido 4455.');
    const protocolo = pdf.indexOf('Protocolo: 150260000123456');
    const reservado = pdf.indexOf('RESERVADO AO FISCO');
    expect(fisco).toBeGreaterThan(-1);
    expect(complementar).toBeGreaterThan(fisco);
    expect(protocolo).toBeGreaterThan(complementar);
    expect(reservado).toBeGreaterThan(protocolo);
    expect(pdf.indexOf('Operacao sujeita a LC 224', reservado)).toBe(-1);
  });

  it('emitida antes de 01/12/2026 mantém o leiaute antigo', () => {
    const pdf = texto(
      montarDanfePdf(
        extrairNfe(
          XML_RTC.replace(
            '<dhEmi>2026-12-01T08:00:00-04:00</dhEmi>',
            '<dhEmi>2026-11-30T23:59:59-04:00</dhEmi>',
          ),
        ),
      ),
    );
    expect(pdf).not.toContain('TOTAL DO IBS / CBS / IS');
    expect(pdf).not.toContain('REGIME TRIBUT');
    expect(pdf).toContain('COD. PROD');
    expect(pdf).not.toContain('cClassTrib');
  });

  it('no leiaute novo, nota sem os grupos imprime o quadro em branco', () => {
    const pdf = texto(
      montarDanfePdf(
        extrairNfe(
          XML.replace(
            '<dhEmi>2026-06-30T10:15:00-04:00</dhEmi>',
            '<dhEmi>2026-12-05T08:00:00-04:00</dhEmi>',
          ),
        ),
      ),
    );
    expect(pdf).toContain('TOTAL DO IBS / CBS / IS');
    // Sem os grupos, nenhum valor da Reforma: só os rótulos.
    expect(pdf).not.toContain('cClassTrib');
    expect(pdf).not.toContain('0,1000%');
  });

  it('no leiaute novo, FCP/DIFAL e informação adicional do item saem quando o XML traz', () => {
    const pdf = texto(
      montarDanfePdf(
        extrairNfe(
          XML_RTC.replace(
            '<vNF>312.50</vNF>',
            '<vFCP>2.50</vFCP><vICMSUFDest>7.10</vICMSUFDest><vNF>312.50</vNF>',
          )
            .replace('</prod>', '</prod><infAdProd>LOTE 42</infAdProd>')
            .replace(/<cobr>.*?<\/cobr>/s, ''),
        ),
      ),
    );
    expect(pdf).toContain('VALOR DO FCP');
    expect(pdf).toContain('7,10');
    expect(pdf).toContain('LOTE 42');
    // Fatura na faixa do leiaute antigo, com o título novo, mesmo vazia.
    expect(pdf).toContain('FATURA / DUPLICATAS');
  });

  it('no leiaute novo, itens continuam na folha seguinte com o cabeçalho e o CRT', () => {
    const nfe = extrairNfe(XML_RTC);
    nfe.itens = Array.from({ length: 40 }, (_, i) => ({
      ...nfe.itens[0],
      codigo: `P-${i + 1}`,
    }));
    const pdf = texto(montarDanfePdf(nfe));
    // Cinco linhas por item (as alíquotas): várias folhas, numeradas.
    const total = /FOLHA 01\/(\d{2})/.exec(pdf)?.[1];
    expect(Number(total)).toBeGreaterThan(1);
    expect(pdf).toContain(`FOLHA ${total}/${total}`);
    expect(pdf).toContain('P-40');
  });

  it('só imprime o que o XML traz: nada de texto acrescentado pela plataforma', () => {
    for (const xml of [XML, XML_RTC]) {
      const pdf = texto(montarDanfePdf(extrairNfe(xml)));
      expect(pdf).not.toContain('REIMPRESSO');
      expect(pdf).not.toContain('2ª VIA');
    }
    // Sem protocolo no XML: campo vazio e o carimbo, sem texto inventado.
    const semProtocolo = texto(
      montarDanfePdf(extrairNfe(XML.replace(/<protNFe>.*?<\/protNFe>/s, ''))),
    );
    expect(semProtocolo).not.toContain('NOTA SEM PROTOCOLO');
    expect(semProtocolo).toContain('SEM VALOR FISCAL');
  });

  it('itens que não cabem na primeira folha continuam na seguinte', () => {
    const nfe = extrairNfe(XML);
    nfe.itens = Array.from({ length: 60 }, (_, i) => ({
      ...nfe.itens[0],
      codigo: `P-${i + 1}`,
    }));
    const pdf = texto(montarDanfePdf(nfe));
    expect(pdf).toContain('FOLHA 01/02');
    expect(pdf).toContain('FOLHA 02/02');
    expect(pdf).toContain('P-60');
  });
});
