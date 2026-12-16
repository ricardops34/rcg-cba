import {
  mesDaCopiaAutomatica,
  ObjetivosVarreduraService,
} from './objetivos-varredura.service';
import { AUTOR_COPIA_AUTOMATICA, ObjetivosService } from './objetivos.service';

// Campo Grande é UTC-4: 01:00 local = 05:00Z.
describe('mesDaCopiaAutomatica', () => {
  it.each([
    ['2027-01-01T04:59:00Z', null],
    ['2027-01-01T05:00:00Z', { mes: 1, ano: 2027 }],
    ['2027-01-02T03:59:00Z', { mes: 1, ano: 2027 }],
    ['2027-01-02T04:00:00Z', null],
    ['2027-01-01T01:00:00Z', null], // ainda 31/12 no horário local
    ['2026-12-16T15:00:00Z', null],
  ])('%s', (agora, esperado) => {
    expect(mesDaCopiaAutomatica(new Date(agora))).toEqual(esperado);
  });
});

describe('ObjetivosVarreduraService', () => {
  it('a falha de uma empresa não impede as outras', async () => {
    const copiarAutomatico = jest
      .fn()
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValueOnce(2);
    const varredura = new ObjetivosVarreduraService(
      { empresa: { findMany: () => [{ id: 'a' }, { id: 'b' }] } } as never,
      { copiarAutomatico } as never,
    );
    (varredura as unknown as { logger: object }).logger = {
      log: jest.fn(),
      error: jest.fn(),
    };
    await varredura.varrer(new Date('2027-01-01T05:00:00Z'));
    expect(copiarAutomatico).toHaveBeenCalledTimes(2);
    copiarAutomatico.mockClear();
    await varredura.varrer(new Date('2027-01-05T05:00:00Z'));
    expect(copiarAutomatico).not.toHaveBeenCalled();
  });
});

describe('ObjetivosService.copiarAutomatico', () => {
  const objetivo = (vendedorId: string) => ({
    empresaId: 'e',
    vendedorId,
    mes: 12,
    ano: 2026,
    valor: 1000.5,
    numeroCliente: 10,
    novoCliente: null,
    tipo: null,
    ativo: true,
    categorias: [{ categoriaId: 'c', valor: 300 }],
  });

  it('repete o mês anterior sem reajuste só para quem não tem registro no mês', async () => {
    const create = jest.fn<unknown, [{ data: object }]>();
    const findMany = jest
      .fn<Promise<unknown>, [{ where: object }]>()
      .mockResolvedValueOnce([objetivo('v1'), objetivo('v2')])
      .mockResolvedValueOnce([{ vendedorId: 'v2' }]);
    const tx = { objetivoVendedorMes: { findMany, create } };
    const service = new ObjetivosService(
      {
        withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
      } as never,
      {} as never,
    );

    expect(await service.copiarAutomatico('e', { mes: 1, ano: 2027 })).toBe(1);
    // Virada de ano, e o excluído do mês também conta como já tratado.
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      mes: 12,
      ano: 2026,
    });
    expect(findMany.mock.calls[1][0].where).not.toHaveProperty('deletedAt');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({
      vendedorId: 'v1',
      mes: 1,
      ano: 2027,
      valor: 1000.5,
      origem: 'automatico',
      createdBy: AUTOR_COPIA_AUTOMATICA,
      origemParametros: {
        mesOrigem: 12,
        anoOrigem: 2026,
        percentual: 0,
        valorOrigem: 1000.5,
        valorCalculado: 1000.5,
      },
      categorias: { create: [{ categoriaId: 'c', valor: 300 }] },
    });
  });
});
