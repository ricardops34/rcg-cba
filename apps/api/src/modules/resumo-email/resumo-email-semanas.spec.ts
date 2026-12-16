import { diasDoMes } from './resumo-email-config.service';
import { metasPorSemana, semanasDoMes } from './resumo-email-semanas';

const util = (d: string) => {
  const s = new Date(`${d}T12:00:00Z`).getUTCDay();
  return s !== 0 && s !== 6 && d !== '2026-12-25';
};
const semanas = (dia: string) => semanasDoMes(diasDoMes(dia), util);

describe('o mês da meta em semanas', () => {
  it('dezembro/2026: de segunda a domingo, cortado nas pontas, sem o feriado', () => {
    expect(
      semanas('2026-12-01').map((s) => [s.de, s.ate, s.uteis.length]),
    ).toEqual([
      ['2026-12-01', '2026-12-06', 4],
      ['2026-12-07', '2026-12-13', 5],
      ['2026-12-14', '2026-12-20', 5],
      ['2026-12-21', '2026-12-27', 4],
      ['2026-12-28', '2026-12-31', 4],
    ]);
  });

  it('ponta sem dia útil junta com a vizinha e todo dia fica em uma semana', () => {
    // Agosto/2026 começa no sábado.
    expect(semanas('2026-08-01')[0]).toMatchObject({
      de: '2026-08-01',
      ate: '2026-08-09',
    });
    // Janeiro/2027 termina num domingo; maio/2027 começa no sábado.
    for (const mes of ['2026-08', '2027-01', '2027-05', '2026-02']) {
      const dias = diasDoMes(`${mes}-01`);
      const s = semanas(`${mes}-01`);
      expect(s[0].de).toBe(dias[0]);
      expect(s.at(-1)?.ate).toBe(dias.at(-1));
      expect(s.every((x) => x.uteis.length)).toBe(true);
    }
  });

  it('meta pelos dias úteis; encerrada é o vendido; as outras, pela média', () => {
    const r = metasPorSemana(
      semanas('2026-12-01'),
      '2026-12-16',
      22_000,
      // 11 dias úteis encerrados, 11.000 vendidos: 1.000 por dia útil.
      new Map([
        ['2026-12-02', 5000],
        ['2026-12-09', 4000],
        ['2026-12-14', 2000],
      ]),
    );
    expect(r.semanas.map((s) => s.meta)).toEqual([
      4000, 5000, 5000, 4000, 4000,
    ]);
    expect(r.semanas.map((s) => s.situacao)).toEqual([
      'encerrada',
      'encerrada',
      'andamento',
      'futura',
      'futura',
    ]);
    // Terceira: 2.000 vendidos e 3 dias úteis pela frente.
    expect(r.semanas.map((s) => s.projecao)).toEqual([
      5000, 4000, 5000, 4000, 4000,
    ]);
    expect(r.projecao).toBe(22_000);
  });

  it('no começo do mês não projeta', () => {
    const r = metasPorSemana(
      semanas('2026-12-01'),
      '2026-12-03',
      22_000,
      new Map([['2026-12-01', 9000]]),
    );
    expect(r.projecao).toBeNull();
    expect(r.semanas[0]).toMatchObject({ realizado: 9000, projecao: null });
  });

  it('venda de hoje acima da média não diminui a projeção', () => {
    const r = metasPorSemana(
      semanas('2026-12-01'),
      '2026-12-31',
      22_000,
      new Map([
        ['2026-12-02', 2100],
        ['2026-12-31', 9000],
      ]),
    );
    expect(r.semanas[4].projecao).toBe(9000);
  });
});
