import { anosAGarantir } from './feriados-varredura.service';
import { FeriadosService } from './feriados.service';

describe('feriados nacionais automáticos', () => {
  it('até outubro garante só o ano atual', () => {
    expect(anosAGarantir(new Date('2026-10-31T12:00:00Z'))).toEqual([2026]);
  });

  it('a partir de novembro garante também o ano seguinte', () => {
    expect(anosAGarantir(new Date('2026-11-01T12:00:00Z'))).toEqual([
      2026, 2027,
    ]);
    expect(anosAGarantir(new Date('2026-12-02T12:00:00Z'))).toEqual([
      2026, 2027,
    ]);
  });

  it('usa o fuso da empresa: 01/01 às 02h UTC ainda é 31/12 em Campo Grande', () => {
    expect(anosAGarantir(new Date('2027-01-01T02:00:00Z'))).toEqual([
      2026, 2027,
    ]);
  });

  describe('garantirNacionaisDoAno', () => {
    const montar = (existentes: number) => {
      const tx = {
        feriado: {
          count: jest.fn().mockResolvedValue(existentes),
          createMany: jest
            .fn()
            .mockImplementation(({ data }: { data: unknown[] }) => ({
              count: data.length,
            })),
        },
      };
      const prisma = {
        withTenant: (_e: string, fn: (t: typeof tx) => unknown) => fn(tx),
      };
      const horarios = { invalidarFeriados: jest.fn() };
      const service = new FeriadosService(prisma as never, horarios as never);
      return { tx, horarios, service };
    };

    it('ano sem nenhum nacional: gera todos', async () => {
      const { tx, horarios, service } = montar(0);
      const criados = await service.garantirNacionaisDoAno('e1', 2027);
      expect(criados).toBeGreaterThanOrEqual(12);
      expect(tx.feriado.createMany).toHaveBeenCalledTimes(1);
      expect(horarios.invalidarFeriados).toHaveBeenCalledWith('e1');
    });

    it('ano já gerado (mesmo com feriado excluído à mão): não mexe', async () => {
      const { tx, horarios, service } = montar(11);
      await expect(service.garantirNacionaisDoAno('e1', 2027)).resolves.toBe(0);
      expect(tx.feriado.createMany).not.toHaveBeenCalled();
      expect(horarios.invalidarFeriados).not.toHaveBeenCalled();
    });
  });
});
