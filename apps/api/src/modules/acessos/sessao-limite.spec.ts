import { AcessosService } from './acessos.service';

/** Limite de horas da sessão, por tipo de aparelho (SESSAO_HORAS_*). */
describe('AcessosService — tempo limite da sessão', () => {
  const montar = (
    sessao: { aparelho: string; horasAberta: number },
    limites: Record<string, number> = {},
  ) => {
    const linha = {
      id: 's1',
      usuarioId: 'u1',
      empresaId: 'e1',
      encerradaEm: null,
      motivoFim: null,
      aparelho: sessao.aparelho,
      iniciadaEm: new Date(Date.now() - sessao.horasAberta * 3_600_000),
    };
    const prisma = {
      sessao: {
        findUnique: jest.fn().mockResolvedValue(linha),
        findMany: jest.fn().mockResolvedValue([linha]),
        updateMany: jest.fn(),
      },
      refreshToken: { updateMany: jest.fn() },
      $transaction: jest.fn(),
    };
    const parametros = {
      obterNumero: jest.fn((_e: string, p: string, padrao: number) =>
        Promise.resolve(limites[p] ?? padrao),
      ),
    };
    return {
      prisma,
      servico: new AcessosService(prisma as never, parametros as never),
    };
  };

  it('computador: passou das 12 horas padrão, encerra e revoga a renovação', async () => {
    const { servico, prisma } = montar({ aparelho: 'computador', horasAberta: 12.1 });
    expect(await servico.situacaoSessao('s1')).toEqual({
      aberta: false,
      motivo: 'tempo_limite',
    });
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
  });

  it('dentro do limite segue aberta', async () => {
    const { servico, prisma } = montar({ aparelho: 'computador', horasAberta: 11.9 });
    expect((await servico.situacaoSessao('s1')).aberta).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('celular não tem limite por padrão', async () => {
    const { servico } = montar({ aparelho: 'celular', horasAberta: 200 });
    expect((await servico.situacaoSessao('s1')).aberta).toBe(true);
  });

  it('vale o que a empresa definiu, e 0 não desconecta', async () => {
    const oito = montar({ aparelho: 'computador', horasAberta: 9 }, { SESSAO_HORAS_COMPUTADOR: 8 });
    expect((await oito.servico.situacaoSessao('s1')).aberta).toBe(false);
    const zero = montar({ aparelho: 'computador', horasAberta: 200 }, { SESSAO_HORAS_COMPUTADOR: 0 });
    expect((await zero.servico.situacaoSessao('s1')).aberta).toBe(true);
  });
});
