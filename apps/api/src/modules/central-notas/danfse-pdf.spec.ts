import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { juntarNumPdf } from '../notas-saida/danfe-pdf';
import { codigosDeMunicipio, extrairDanfse } from './danfse-dados';
import { desenhoDoDocumento } from './impresso';

const XML = readFileSync(join(__dirname, 'nfse-exemplo.xml'), 'utf8');
const MUNICIPIOS = new Map([
  ['3550308', 'São Paulo'],
  ['3106200', 'Belo Horizonte'],
]);
const trocar = (de: string, para: string, xml = XML) => {
  expect(xml).toContain(de);
  return xml.replace(de, para);
};
const ler = (xml = XML) => extrairDanfse(xml, MUNICIPIOS);
const gerar = (xml = XML, situacaoSefaz = 'autorizada') =>
  juntarNumPdf([
    desenhoDoDocumento(
      { modelo: 'NFSE', situacaoSefaz, xml: { conteudo: xml } },
      MUNICIPIOS,
    )!,
  ]);
const texto = (pdf: Buffer) => pdf.toString('latin1');
const paginas = (pdf: Buffer) =>
  (texto(pdf).match(/\/Type \/Page\b(?!s)/g) ?? []).length;

describe('DANFSe', () => {
  it('lê do XML o que imprime, com traço no que não veio', () => {
    const d = ler();
    expect(codigosDeMunicipio(XML)).toEqual(['3550308', '3106200']);
    expect(d).toMatchObject({
      numero: '123',
      competencia: '01/12/2026',
      municipio: 'São Paulo / SP',
      emitente: 'Prestador',
      situacao: 'NFS-e Gerada',
      // Nome e endereço do prestador só vêm no `emit`.
      prestador: {
        documento: '12.345.678/0001-95',
        nome: 'OFICINA EXEMPLO LTDA',
        municipio: 'São Paulo / SP',
        ibgeCep: '3550308 / 01.001-000',
        telefone: '(11) 3333-4444',
        endereco: 'RUA DAS FLORES, 10, CENTRO',
        email: '-',
      },
      tomador: { municipio: 'Belo Horizonte / MG' },
      destinatario: null,
      destinatarioEhTomador: true,
      intermediario: null,
      servico: { tributacao: '14.01.01', local: 'Belo Horizonte / MG / -' },
      iss: {
        incidencia: 'São Paulo / SP / -',
        aliquota: '5,00 %',
        regime: null,
      },
      federal: { irrf: 'R$ 14,25', previdencia: '-', contribuicoes: '-' },
      simples: null,
      // Sem IBS/CBS na DPS, o líquido com os dois repete o líquido.
      total: { liquido: 'R$ 888,25', liquidoComIbsCbs: 'R$ 888,25' },
      informacoes: { itens: ['Núm. Ped.: 4500'] },
    });
  });

  it('lê o leiaute 1.01, que ainda circula', () => {
    let xml = trocar('<finNFSe>0</finNFSe>', '');
    xml = trocar('<indDest>0</indDest>', '', xml);
    xml = trocar(
      '</valores></infDPS>',
      '</valores><IBSCBS><finNFSe>0</finNFSe><cIndOp>100301</cIndOp><indDest>0</indDest><valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores></IBSCBS></infDPS>',
      xml,
    );
    expect(ler(xml)).toMatchObject({
      finalidade: 'NFS-e regular',
      destinatarioEhTomador: true,
      ibsCbs: { classificacao: '000 / 000001' },
    });
  });

  it('PIS e COFINS retidos somam às contribuições e zeram o débito próprio', () => {
    const com = (tipo: string) =>
      ler(
        trocar(
          '<tribFed>',
          `<tribFed><piscofins><CST>01</CST><vPis>6.50</vPis><vCofins>30.00</vCofins><tpRetPisCofins>${tipo}</tpRetPisCofins></piscofins><vRetCSLL>10.00</vRetCSLL>`,
        ),
      ).federal;
    expect(com('1')).toMatchObject({
      contribuicoes: 'R$ 46,50',
      proprias: { pis: 'R$ 0,00', cofins: 'R$ 0,00' },
    });
    expect(com('2')).toMatchObject({
      contribuicoes: 'R$ 10,00',
      proprias: { pis: 'R$ 6,50', cofins: 'R$ 30,00' },
    });
  });

  it('a linha de PIS/COFINS acaba na competência de 2026', () => {
    const xml = trocar('2026-12-01</dCompet>', '2027-01-01</dCompet>');
    expect(ler(xml).federal.proprias).toBeNull();
  });

  it('código 99 usa o DANFSe Especial e é recusado', () => {
    expect(() => ler(trocar('<cTribNac>140101', '<cTribNac>990101'))).toThrow(
      'DANFSe Especial',
    );
  });

  it('textos longos e todos os blocos cabem em uma página', async () => {
    const parte = (tag: string) =>
      `<${tag}><CNPJ>11222333000181</CNPJ><xNome>${'PARTE COM NOME COMPRIDO '.repeat(7)}</xNome><end><endNac><cMun>3106200</cMun><CEP>30110000</CEP></endNac><xLgr>AV CENTRAL</xLgr><nro>1</nro><xBairro>CENTRO</xBairro></end></${tag}>`;
    let xml = trocar(
      '<indDest>0</indDest>',
      `${parte('interm')}<indDest>1</indDest>${parte('dest')}`,
    );
    xml = trocar(
      'Revisão da empilhadeira',
      'Revisão completa\n'.repeat(110),
      xml,
    );
    xml = trocar('Vencimento em 30 dias', 'Observação '.repeat(170), xml);
    xml = trocar('<opSimpNac>1<', '<opSimpNac>3<', xml);
    const pdf = await gerar(xml);
    expect(paginas(pdf)).toBe(1);
    // O que a norma manda sair inteiro não é cortado pelos textos livres.
    expect(texto(pdf)).toContain('4500');
    expect(texto(pdf)).toContain('12.741/2012');
  });

  it('a cancelada e a substituída saem marcadas', async () => {
    expect(texto(await gerar())).not.toMatch(/CANCELADA|SUBSTITU/);
    expect(texto(await gerar(XML, 'cancelada'))).toContain('CANCELADA');
    expect(texto(await gerar(XML, 'substituida'))).toContain('SUBSTITU');
  });
});
