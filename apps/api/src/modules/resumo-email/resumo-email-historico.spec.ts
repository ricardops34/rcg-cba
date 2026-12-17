import { ResumoEmailEnvioService } from './resumo-email-envio.service';

describe('Histórico dos e-mails automáticos', () => {
  const montar = () => {
    const tx = {
      resumoEmailEnvio: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      emailEnviado: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      vendedor: { findMany: jest.fn().mockResolvedValue([]) },
      usuario: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const prisma = {
      withTenant: (_: string, f: (t: typeof tx) => unknown) => f(tx),
      empresa: { findMany: () => Promise.resolve([{ id: 'e' }]) },
    };
    const desligado = { ativo: false, mensal: false };
    const config = {
      mesesDeHistorico: () => Promise.resolve(6),
      ler: () =>
        Promise.resolve({
          ativo: false,
          aniversario: desligado,
          metas: desligado,
          central: desligado,
          fretes: desligado,
        }),
    };
    const s = new ResumoEmailEnvioService(
      prisma as never,
      {} as never,
      {} as never,
      config as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { s, tx };
  };
  beforeAll(() => {
    jest.useFakeTimers({ now: new Date('2026-12-17T01:00:00Z') });
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  it('o período é em dias locais, com os dois extremos', async () => {
    const { s, tx } = montar();
    await s.historico('e', { de: '2026-12-01', ate: '2026-12-15' });
    expect(tx.resumoEmailEnvio.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          empresaId: 'e',
          ocultoEm: null,
          createdAt: {
            gte: new Date('2026-12-01T04:00:00Z'),
            lt: new Date('2026-12-16T04:00:00Z'),
          },
        },
      }),
    );
  });

  it('a abertura vem do registro do envio', async () => {
    const { s, tx } = montar();
    const linha = (id: string) => ({
      id,
      usuarioId: 'u',
      periodo: '2026-12-16',
      emailEnviadoId: `m${id}`,
      comLeitura: true,
      createdAt: new Date(),
    });
    tx.resumoEmailEnvio.findMany.mockResolvedValue([linha('1'), linha('2')]);
    tx.emailEnviado.findMany.mockResolvedValue([
      { id: 'm1', statusEm: new Date('2026-12-16T13:00:00Z') },
    ]);
    const r = await s.historico('e');
    expect(r.map((l) => l.abertoEm)).toEqual([
      '2026-12-16T13:00:00.000Z',
      null,
    ]);
  });

  it('o vendedor aparece pelo nome reduzido; sem ele, pelo completo', async () => {
    const { s, tx } = montar();
    const linha = (id: string, vendedorId: string | null) => ({
      id,
      usuarioId: 'u',
      vendedorId,
      periodo: '2026-12-16',
      createdAt: new Date(),
    });
    tx.resumoEmailEnvio.findMany.mockResolvedValue([
      linha('1', 'v1'),
      linha('2', 'v2'),
      linha('3', null),
    ]);
    tx.vendedor.findMany.mockResolvedValue([
      { id: 'v1', nome: 'CARLOS SILVA', nomeReduzido: 'CARLOS' },
      { id: 'v2', nome: 'ANA SOUZA', nomeReduzido: null },
    ]);
    const r = await s.historico('e');
    expect(r.map((l) => l.usuarioNome)).toEqual(['CARLOS', 'ANA SOUZA', null]);
  });

  it('limpa uma vez por dia o que passou dos meses guardados, com tudo desligado', async () => {
    const { s, tx } = montar();
    await s.varrer(new Date('2026-12-16T12:00:00Z'));
    await s.varrer(new Date('2026-12-16T12:05:00Z'));
    const antes = { lt: new Date('2026-06-16T12:00:00Z') };
    expect(tx.resumoEmailEnvio.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.resumoEmailEnvio.deleteMany).toHaveBeenCalledWith({
      where: {
        empresaId: 'e',
        OR: [
          { createdAt: antes },
          {
            ocultoEm: { not: null },
            createdAt: { lt: new Date('2026-12-16T04:00:00Z') },
          },
        ],
      },
    });
    // O registro dos e-mails a cliente não entra.
    expect(tx.emailEnviado.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        createdAt: antes,
        clienteId: null,
        tipo: { in: expect.not.arrayContaining(['nota', 'boleto']) as unknown },
      }) as unknown,
    });
  });

  it('o envio de hoje só some da tela: sem a linha, o e-mail sairia de novo', async () => {
    const { s, tx } = montar();
    // 21h do dia 16 na operação: hoje ainda é 16.
    const r = await s.excluirHistorico('e', ['a', 'b', 'c']);
    expect(r).toEqual({ excluidos: 2, ignorados: 1 });
    expect(tx.resumoEmailEnvio.deleteMany).toHaveBeenCalledWith({
      where: {
        empresaId: 'e',
        id: { in: ['a', 'b', 'c'] },
        ocultoEm: null,
        OR: [
          { teste: true },
          { createdAt: { lt: new Date('2026-12-16T04:00:00Z') } },
        ],
      },
    });
    expect(tx.resumoEmailEnvio.updateMany).toHaveBeenCalledWith({
      where: { empresaId: 'e', id: { in: ['a', 'b', 'c'] }, ocultoEm: null },
      data: { ocultoEm: new Date() },
    });
  });
});
