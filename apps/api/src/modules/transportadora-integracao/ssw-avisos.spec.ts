import {
  lerCanhoto,
  lerFaturas,
  lerLink,
  lerOcorrencia,
  tipoDaOcorrencia,
} from './ssw-avisos';

const CHAVE = '5'.repeat(44);

describe('ocorrência da transportadora', () => {
  it.each([
    ['MERCADORIA ENTREGUE', 'Entrega'],
    ['Entrega realizada normalmente', 'Entrega'],
    ['MERCADORIA ENTREGUE AO PARCEIRO', 'Informativo'],
    ['MERCADORIA NÃO ENTREGUE', 'Ocorrência'],
    ['ENTREGA RECUSADA PELO CLIENTE', 'Ocorrência'],
    ['SAIDA DE UNIDADE', 'Informativo'],
    ['ALGO QUE NINGUEM PREVIU', 'Ocorrência'],
  ])('%s é %s', (texto, tipo) => {
    expect(tipoDaOcorrencia(texto)).toBe(tipo);
  });

  it('lê a nota, a data local e o complemento, sem o documento do recebedor', () => {
    const r = lerOcorrencia({
      nf: { chaveNFe: CHAVE, numeroNFe: '000123', serieNFe: '1' },
      ocorrencia: {
        dataHoraEvento: '18-06-2019 16:20:41',
        descricao: 'MERCADORIA ENTREGUE',
        complemento: 'na portaria',
        nomeRecebedor: 'Fulano',
        docRecebedor: '12345678900',
      },
    });
    expect(r).toMatchObject({
      chaveNfe: CHAVE,
      numero: '123',
      evento: {
        em: '2019-06-18T16:20:41',
        tipo: 'Entrega',
        descricao: 'MERCADORIA ENTREGUE: na portaria',
        recebedor: 'Fulano',
        origem: 'aviso',
      },
    });
    expect(JSON.stringify(r)).not.toContain('12345678900');
  });

  it('recusa sem nota ou sem data, com o motivo', () => {
    expect(lerOcorrencia({})).toBe('OCORRENCIA SEM DATA OU DESCRICAO');
    expect(
      lerOcorrencia({
        ocorrencia: { dataHoraEvento: '18-06-2019', descricao: 'X' },
      }),
    ).toBe('NOTA FISCAL NAO INFORMADA');
  });

  it('só aceita foto de verdade e link https', () => {
    const jpg = Buffer.from('ffd8ffe000', 'hex').toString('base64');
    expect(lerCanhoto(jpg)?.extensao).toBe('jpg');
    expect(
      lerCanhoto(Buffer.from('<svg onload=x>').toString('base64')),
    ).toBeNull();
    expect(lerLink('https%3A%2F%2Fssw.inf.br%2Fa%3Fb%3D1&amp;c=2')).toBe(
      'https://ssw.inf.br/a?b=1&c=2',
    );
    expect(lerLink('javascript:alert(1)')).toBeNull();
  });
});

it('fatura: datas, valores e CT-e', () => {
  expect(lerFaturas({})).toBe('ENVIO SEM FATURA');
  expect(
    lerFaturas([
      {
        DetalheFatura: [
          {
            cnpj: '11.111.111/0001-11',
            cnpjSacado: '22222222000122',
            numeroDaFatura: 77,
            dataEmissaoDaFatura: '20220603',
            dataVencimento: '2022-06-30',
            valorTotalDaFatura: '150.5',
            ctrc: [{ ctrcChaveCte: CHAVE, ctrcValorFrete: 150.5 }],
          },
        ],
      },
    ]),
  ).toMatchObject([
    {
      numero: '77',
      emissao: '2022-06-03',
      vencimento: '2022-06-30',
      valor: 150.5,
      ctes: [{ chave: CHAVE, valor: 150.5 }],
    },
  ]);
});
