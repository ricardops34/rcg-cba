import { ForbiddenException } from '@nestjs/common';
import { OportunidadesCarteiraService } from './oportunidades-carteira.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

jest.mock('../../common/escopo/escopo-vendedores', () => ({
  resolverEscopoVendedores: jest.fn(),
}));
jest.mock('../resumo-email/resumo-email-carteira', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '../resumo-email/resumo-email-carteira',
  ),
  historicoDaCarteira: jest.fn(),
}));
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import { historicoDaCarteira } from '../resumo-email/resumo-email-carteira';

const user = { id: 'u1' } as unknown as AuthenticatedUser;
const dias = (n: number) => new Date(Date.now() - n * 86_400_000);

function montar(acompanhamento: object = {}) {
  const ok = <T>(v: T) => Promise.resolve(v);
  const tx = {
    $queryRaw: () => ok([{ carteira: 10, fornecedores: 2 }]),
    usuario: {
      findFirst: () => Promise.resolve({ perfil: { tipo: 'vendedor' } }),
    },
    vendedor: {
      findMany: () => ok([{ id: 'v1', nome: 'RUBENS', nomeReduzido: null }]),
    },
    cliente: {
      findMany: () =>
        ok([
          {
            id: 'c1',
            razaoSocial: 'PADARIA A',
            nomeFantasia: null,
            codigoErp: '001',
            municipio: 'X',
            uf: 'MS',
          },
          {
            id: 'c2',
            razaoSocial: 'MERCADO B',
            nomeFantasia: null,
            codigoErp: '002',
            municipio: 'Y',
            uf: 'MS',
          },
        ]),
    },
  };
  const prisma = {
    withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
  };
  const parametros = { obterNumero: () => ok(30) };
  return new OportunidadesCarteiraService(
    prisma as never,
    acompanhamento as never,
    parametros as never,
  );
}

describe('OportunidadesCarteiraService', () => {
  it('vendedor não vê a carteira de outro', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue(['v1']);
    await expect(
      montar().listar('emp', user, { tipo: 'chance', vendedorIds: ['v9'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lista quem tem chance de compra, do maior potencial para o menor', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue(['v1']);
    (historicoDaCarteira as jest.Mock).mockResolvedValue([
      {
        clienteId: 'c1',
        vendedorId: 'v1',
        compras: 6,
        meses: 6,
        valor: 6000,
        primeira: dias(200),
        ultima: dias(50),
        contatado: false,
      },
      {
        clienteId: 'c2',
        vendedorId: 'v1',
        compras: 6,
        meses: 6,
        valor: 12000,
        primeira: dias(200),
        ultima: dias(50),
        contatado: false,
      },
      // Atendido na janela: não entra.
      {
        clienteId: 'c3',
        vendedorId: 'v1',
        compras: 6,
        meses: 6,
        valor: 9000,
        primeira: dias(200),
        ultima: dias(50),
        contatado: true,
      },
    ]);
    const r = await montar().listar('emp', user, { tipo: 'chance' });
    expect(r.clientes.map((c) => [c.nome, c.valor, c.ciclo])).toEqual([
      ['MERCADO B', 2000, 30],
      ['PADARIA A', 1000, 30],
    ]);
    // 10 na carteira: 2 na lista, 1 atendido, 2 fornecedores, 5 sem compra.
    expect(r.carteira).toBe(10);
    expect(r.fora).toEqual([
      { motivo: 'não compraram nos últimos 12 meses', clientes: 5 },
      { motivo: 'também são fornecedores', clientes: 2 },
      { motivo: 'foram atendidos nos últimos 30 dias', clientes: 1 },
    ]);
  });

  it('comodato: pede a lista sem corte e filtra pelo vendedor', async () => {
    const comodato = jest.fn().mockResolvedValue({
      periodoDias: 30,
      linhas: [
        { vendedorId: 'v1', vendedor: 'ANA', comComodato: 3 },
        { vendedorId: 'v2', vendedor: 'ANA', comComodato: 9 },
      ],
      detalhe: [
        { clienteId: 'c1', vendedorId: 'v1', vendedor: 'ANA', cliente: 'A' },
        { clienteId: 'c2', vendedorId: 'v2', vendedor: 'ANA', cliente: 'B' },
      ],
    });
    const r = await montar({ comodato }).listar('emp', user, {
      tipo: 'comodato',
      vendedorIds: ['v1'],
    });
    expect(comodato).toHaveBeenCalledWith('emp', user, null);
    expect(r.clientes.map((c) => c.clienteId)).toEqual(['c1']);
    expect(r.carteira).toBe(3);
  });
});
