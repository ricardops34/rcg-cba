import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { montarDocumentoErp } from './documento-erp';
import {
  ehContraEmpresa,
  lerDocumentoFiscal,
  lerEmitente,
} from './documento-xml';
import { canceladaNfse } from './nfse-xml';
import { lerRetornoAdn } from './sefaz/adn-cliente';

/** Segue o NFSe_v1.02.xsd oficial, sem a assinatura; dados fictícios. */
const XML = readFileSync(join(__dirname, 'nfse-exemplo.xml'), 'utf8');
const CHAVE = '35503081212345678000195000000000012326120000000011';

const evento = (tipo: string) =>
  `<evento versao="1.02"><infEvento Id="EVT"><pedRegEvento versao="1.02"><infPedReg Id="PRE"><chNFSe>${CHAVE}</chNFSe><${tipo}><xDesc>x</xDesc></${tipo}></infPedReg></pedRegEvento></infEvento></evento>`;

describe('NFS-e do padrão nacional', () => {
  it('lê a nota: chave de 50, valores, ISS e retenções', () => {
    const d = lerDocumentoFiscal(XML);
    expect(d).toMatchObject({
      chave: CHAVE,
      modelo: 'NFSE',
      numero: '123',
      serie: null,
      dtEmissao: '2026-12-10',
      valorTotal: 950,
      valorProdutos: 1000,
      valorDesconto: 50,
      situacaoSefaz: 'autorizada',
      emitente: { documento: '12345678000195', uf: 'SP' },
      destinatario: { documento: '98765432000198', uf: 'MG' },
    });
    expect(d.servico).toMatchObject({
      codigoNacional: '140101',
      competencia: '2026-12-01',
      aliquotaIss: 5,
      valorIss: 47.5,
      issRetidoPor: 'tomador',
      retencaoIrrf: 14.25,
      totalRetido: 61.75,
      valorLiquido: 888.25,
    });
    expect(d.itens[0].pedidoNumero).toBe('4500');
  });

  it('chave com letras é aceita e não perde as letras', () => {
    const chave = CHAVE.slice(0, 45) + 'A0B1' + CHAVE.slice(49);
    expect(lerDocumentoFiscal(XML.replace(CHAVE, chave)).chave).toBe(chave);
  });

  it('só interessa a nota em que a empresa é a tomadora', () => {
    const d = lerDocumentoFiscal(XML);
    expect(ehContraEmpresa(d, '98765432000198')).toBe(true);
    expect(ehContraEmpresa(d, '12345678000195')).toBe(false);
  });

  it('emitida pelo tomador: o fornecedor é o prestador da DPS', () => {
    const xml = XML.replace('<tpEmit>1<', '<tpEmit>2<').replace(
      '<prest><CNPJ>12345678000195</CNPJ>',
      '<prest><CNPJ>11222333000181</CNPJ><xNome>PRESTADOR DA DPS</xNome>',
    );
    expect(lerDocumentoFiscal(xml).emitente).toMatchObject({
      documento: '11222333000181',
      nome: 'PRESTADOR DA DPS',
    });
    expect(lerEmitente(xml).cnpjCpf).toBe('11222333000181');
  });

  it('cadastro do fornecedor sai do prestador', () => {
    expect(lerEmitente(XML)).toMatchObject({
      cnpjCpf: '12345678000195',
      razaoSocial: 'OFICINA EXEMPLO LTDA',
      endereco: 'RUA DAS FLORES, 10',
      codigoMunicipio: '3550308',
      municipio: 'São Paulo',
      uf: 'SP',
      inscricaoEstadual: null,
    });
  });

  it('não vai ao ERP pela fila', () => {
    expect(() => montarDocumentoErp(XML)).toThrow(/NFS-e ainda não é enviada/);
  });

  it('leiaute antigo de prefeitura é recusado com o motivo', () => {
    expect(() =>
      lerDocumentoFiscal('<CompNfse><Nfse><InfNfse/></Nfse></CompNfse>'),
    ).toThrow(/leiaute da prefeitura/);
  });

  it('só os eventos de cancelamento cancelam', () => {
    for (const t of ['e101101', 'e105102', 'e105104', 'e305101'])
      expect(canceladaNfse(evento(t))).toEqual({
        chave: CHAVE,
        situacao: t === 'e105102' ? 'substituida' : 'cancelada',
      });
    for (const t of ['e101103', 'e105105', 'e203202', 'e305102'])
      expect(canceladaNfse(evento(t))).toBeNull();
  });
});

describe('Portal nacional (ADN)', () => {
  const doc = (NSU: number, TipoDocumento: string, xml: string) => ({
    NSU,
    TipoDocumento,
    ChaveAcesso: CHAVE,
    ArquivoXml: gzipSync(xml).toString('base64'),
  });

  it('descompacta o lote, em ordem de NSU', () => {
    const r = lerRetornoAdn(
      200,
      JSON.stringify({
        StatusProcessamento: 'DOCUMENTOS_LOCALIZADOS',
        LoteDFe: [
          doc(12, 'EVENTO', '<evento/>'),
          doc(9, 'NFSE', XML),
          { NSU: 10, TipoDocumento: 'NFSE', ArquivoXml: 'lixo' },
        ],
      }),
    );
    expect(r).toMatchObject({ situacao: 'documentos', ultNsu: '12' });
    expect(r.documentos.map((d) => d.nsu)).toEqual(['9', '10', '12']);
    expect(r.documentos[0].xml).toBe(XML);
    // Ilegível não derruba o lote.
    expect(r.documentos[1].xml).toBeNull();
  });

  it('404 com E2220 é fim da fila, não erro', () => {
    const r = lerRetornoAdn(
      404,
      JSON.stringify({
        StatusProcessamento: 'NENHUM_DOCUMENTO_LOCALIZADO',
        Erros: [{ Codigo: 'E2220', Descricao: 'Nenhum documento localizado' }],
      }),
    );
    expect(r).toMatchObject({
      situacao: 'nada',
      codigo: 'E2220',
      ultNsu: null,
    });
  });

  it('rejeição traz o código e o motivo', () => {
    expect(
      lerRetornoAdn(
        400,
        JSON.stringify({
          StatusProcessamento: 'REJEICAO',
          Erros: [{ Codigo: 'E2213', Descricao: 'Certificado expirado.' }],
        }),
      ),
    ).toMatchObject({
      situacao: 'rejeicao',
      codigo: 'E2213',
      mensagem: 'Certificado expirado.',
    });
  });

  it('429 espera; 403 e resposta estranha são falha', () => {
    expect(lerRetornoAdn(429, '').situacao).toBe('limite');
    expect(() => lerRetornoAdn(403, '')).toThrow(/recusou o certificado/);
    expect(() => lerRetornoAdn(502, '<html>')).toThrow(/HTTP 502/);
    expect(() => lerRetornoAdn(404, '{}')).toThrow(/HTTP 404/);
  });
});
