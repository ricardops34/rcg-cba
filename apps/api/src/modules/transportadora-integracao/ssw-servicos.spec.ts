import type { NfeDados } from '../notas-saida/nfe-xml';
import {
  enviarNota,
  lerCotacao,
  lerRespostaSoap,
  notaParaEnvio,
  pedirColeta,
} from './ssw-servicos';

// A conferência do endereço consulta o DNS.
jest.mock('../../common/external-http/url-publica', () => ({
  motivoUrlNaoPublica: () => Promise.resolve(null),
}));

const acesso = { dominio: 'ABC', usuario: 'u', senha: 's', mercadoria: 1 };
const parte = {
  documento: '11.111.111/0001-11',
  nome: 'Cliente & Cia',
  inscricaoEstadual: '123',
  endereco: {
    logradouro: 'Rua A',
    numero: '12345',
    complemento: null,
    bairro: 'Centro Histórico',
    municipio: 'Cuiabá',
    uf: 'MT',
    cep: '78000-000',
  },
};
const nfe = {
  chave: '5'.repeat(44),
  numero: '123',
  serie: '1',
  dataEmissao: '2026-12-17T10:00:00-04:00',
  emitente: parte,
  destinatario: parte,
  totais: { valorTotal: 100 },
  transporte: { modalidadeFrete: '0' },
} as unknown as NfeDados;
const pedido = {
  volumes: 1,
  pesoKg: 2,
  limite: '2026-12-18T17:00',
  solicitante: 'Fulano',
};
const responder = (corpo: string, status = 200) =>
  jest
    .spyOn(global, 'fetch')
    .mockImplementation(() => Promise.resolve(new Response(corpo, { status })));
afterEach(() => jest.restoreAllMocks());

const cotacao = (xml: string) =>
  `<Envelope><Body><cotarResponse><return>${xml.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</return></cotarResponse></Body></Envelope>`;

it('cotação: lê total, prazo e parcelas do XML de dentro', () => {
  const no = lerRespostaSoap(
    cotacao(
      '<cotacao><erro>0</erro><fretePeso>10.5</fretePeso><pedagio>0.00</pedagio><totalFrete>12.00</totalFrete><prazo>3</prazo><dataPrevisao>20122026</dataPrevisao></cotacao>',
    ),
  )!;
  expect(lerCotacao(no)).toEqual({
    total: 12,
    prazoDias: 3,
    previsao: '2026-12-20',
    componentes: [{ nome: 'Frete peso', valor: 10.5 }],
    mensagem: null,
  });
});

it('cotação recusada: diz que é o acesso, e não mostra zero', () => {
  const no = lerRespostaSoap(
    cotacao(
      '<cotacao><erro>-1</erro><mensagem>DOMINIO INVALIDO</mensagem></cotacao>',
    ),
  )!;
  expect(lerCotacao(no)).toMatchObject({
    total: null,
    mensagem: 'A transportadora recusou o domínio, o usuário ou a senha',
  });
});

it('coleta: devolve o número; recusa clara não é dúvida', async () => {
  responder(
    '<E><coletarResponse><erro>0</erro><numeroColeta>CWB1-0</numeroColeta></coletarResponse></E>',
  );
  expect(await pedirColeta('https://x', acesso, nfe, pedido)).toEqual({
    ok: true,
    numero: 'CWB1-0',
  });
  responder(
    '<E><r><erro>-2</erro><mensagem>CEP N&amp;Atilde;O ATENDIDO</mensagem></r></E>',
  );
  expect(await pedirColeta('https://x', acesso, nfe, pedido)).toEqual({
    ok: false,
    motivo: 'CEP NAO ATENDIDO',
  });
});

it('coleta com resposta ilegível ou sem resposta fica em dúvida', async () => {
  responder('<html>erro');
  expect(await pedirColeta('https://x', acesso, nfe, pedido)).toMatchObject({
    ok: false,
    duvida: true,
  });
});

it('nota: número grande vai junto da rua e os textos saem sem acento', () => {
  const [{ dados }] = notaParaEnvio(nfe, { volumes: 2, pesoKg: 3 });
  expect(dados[0].destinatario[0]).toMatchObject({
    cnpj: '11111111000111',
    endereco: { rua: 'RUA A 12345', numero: 'SN', bairro: 'CENTRO HIS' },
    nf: [{ condicaoFrete: 'CIF', dataEmissao: '17/12/2026', qtdeVolumes: 2 }],
  });
});

it('nota: sem token não chama o envio', async () => {
  const chamadas = responder('{"message":"ACESSO NEGADO"}', 401);
  const r = await enviarNota(
    { token: 'https://t', notas: 'https://n' },
    acesso,
    nfe,
    {
      volumes: 1,
      pesoKg: 1,
    },
  );
  expect(r).toMatchObject({ ok: false });
  expect(chamadas).toHaveBeenCalledTimes(1);
});
