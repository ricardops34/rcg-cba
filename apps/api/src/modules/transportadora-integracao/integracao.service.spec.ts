import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { TransportadoraIntegracaoService } from './integracao.service';
import { pedirColeta } from './ssw-servicos';

jest.mock('./ssw-servicos');
jest.mock('../notas-saida/nfe-xml', () => ({
  ...jest.requireActual<object>('../notas-saida/nfe-xml'),
  extrairNfe: () => ({ transporte: {} }),
}));

const coletar = jest.mocked(pedirColeta);
const pedido = {
  volumes: 1,
  pesoKg: 2,
  limite: '2026-12-18T17:00',
  solicitante: 'Fulano',
};
const user = {} as AuthenticatedUser;

/** Banco de uma nota só, com a trava por data que o serviço usa. */
function montar(nota: object = {}, config: object = { pedirColeta: true }) {
  const linha: Record<string, unknown> = {
    id: 'n',
    ativo: true,
    situacaoNfe: 'autorizada',
    transportadoraDocumento: '11111111000111',
    transportadoraNome: 'T',
    coletaPedidaEm: null,
    coletaNumero: null,
    ...nota,
  };
  const tx = {
    transportadora: {
      findMany: () =>
        Promise.resolve([
          {
            id: 't',
            nome: 'T',
            cnpjCpf: '11111111000222',
            integracao: config,
            acessoSenhaCifrada: null,
          },
        ]),
    },
    notaSaidaXml: { findUnique: () => Promise.resolve({ conteudo: 'x' }) },
    notaSaida: {
      updateMany: ({
        where,
        data,
      }: {
        where: { coletaPedidaEm: Date | null };
        data: object;
      }) => {
        if (linha.coletaPedidaEm !== where.coletaPedidaEm) {
          return Promise.resolve({ count: 0 });
        }
        Object.assign(linha, data);
        return Promise.resolve({ count: 1 });
      },
    },
  };
  const prisma = {
    withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
  };
  const service = new TransportadoraIntegracaoService(
    prisma as never,
    { url: () => Promise.resolve('https://x') } as never,
    {} as never,
    { findOne: () => Promise.resolve({ ...linha }) } as never,
  );
  return { linha, service };
}

beforeEach(() => coletar.mockReset());

it('dois pedidos ao mesmo tempo chamam a transportadora uma vez só', async () => {
  coletar.mockResolvedValue({ ok: true, numero: 'C1' });
  const { linha, service } = montar();
  const r = await Promise.allSettled([
    service.coleta('e', user, 'n', pedido),
    service.coleta('e', user, 'n', pedido),
  ]);
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(coletar).toHaveBeenCalledTimes(1);
  expect(linha.coletaNumero).toBe('C1');
});

it('recusada, desmarca e pode pedir de novo', async () => {
  coletar.mockResolvedValue({ ok: false, motivo: 'CEP nao atendido' });
  const { linha, service } = montar();
  await expect(service.coleta('e', user, 'n', pedido)).rejects.toThrow(
    'CEP nao atendido',
  );
  expect(linha.coletaPedidaEm).toBeNull();
});

it('sem resposta, a marca fica e só repete por decisão da pessoa', async () => {
  coletar.mockResolvedValue({ ok: false, motivo: 'caiu', duvida: true });
  const { linha, service } = montar();
  await expect(service.coleta('e', user, 'n', pedido)).rejects.toThrow(
    'confirme com ela antes de repetir',
  );
  expect(linha.coletaPedidaEm).toBeInstanceOf(Date);
  await expect(service.coleta('e', user, 'n', pedido)).rejects.toThrow(
    'já foi pedida',
  );
  expect(coletar).toHaveBeenCalledTimes(1);
  coletar.mockResolvedValue({ ok: true, numero: 'C2' });
  await service.coleta('e', user, 'n', { ...pedido, repetir: true });
  expect(linha.coletaNumero).toBe('C2');
});

it.each([
  ['recurso desligado', {}, {}],
  ['nota cancelada', { situacaoNfe: 'cancelada' }, { pedirColeta: true }],
  ['nota já entregue', { entregaSituacao: 'entregue' }, { pedirColeta: true }],
])('%s: não chama a transportadora', async (_nome, nota, config) => {
  const { service } = montar(nota, config);
  await expect(service.coleta('e', user, 'n', pedido)).rejects.toThrow();
  expect(coletar).not.toHaveBeenCalled();
});
