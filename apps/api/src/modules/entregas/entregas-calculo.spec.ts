import type { EntregaLinha, EventoEntrega } from '@plataforma/contracts';
import {
  chaveTransportadora,
  prazoHistorico,
  ratearFrete,
  resumirTransportadoras,
  situarEntrega,
  ultimoAndamento,
} from './entregas-calculo';

const evento = (em: string): EventoEntrega => ({
  em,
  tipo: 'Informativo',
  descricao: 'x',
  cidade: null,
  recebedor: null,
});
const base = {
  dtEmissao: '2026-12-01',
  situacao: 'em_transito' as const,
  entregueEm: null,
  eventos: [evento('2026-12-03T10:00:00')],
  ctes: [],
  prazoDias: 5,
  hoje: '2026-12-15',
};

describe('Entregas — cálculo', () => {
  it('transportadora é o CNPJ; sem ele, o nome sem acento', () => {
    expect(chaveTransportadora('12.345.678/0001-90', 'X')).toBe(
      '12345678000190',
    );
    expect(chaveTransportadora(null, ' Expresso  São José')).toBe(
      'EXPRESSO SAO JOSE',
    );
  });

  it('prazo histórico: 9 em cada 10; com poucas entregas não há prazo', () => {
    expect(prazoHistorico([1, 2, 3, 4])).toBeNull();
    expect(prazoHistorico([2, 2, 3, 3, 3, 4, 4, 4, 5, 30])).toBe(5);
    expect(prazoHistorico([0, 0, 0, 0, 0])).toBe(1);
  });

  it('coleta pelo CT-e; sem ele, pelo primeiro andamento', () => {
    expect(situarEntrega({ ...base, ctes: ['2026-12-02'] })).toMatchObject({
      coletaEm: '2026-12-02',
      diasColeta: 1,
    });
    expect(situarEntrega(base)).toMatchObject({
      coletaEm: '2026-12-03',
      diasColeta: 2,
      fase: 'em_transito',
      dias: 14,
      atrasada: true,
    });
  });

  it('sem andamento não se afirma atraso', () => {
    expect(
      situarEntrega({ ...base, situacao: 'aguardando', eventos: [] }),
    ).toMatchObject({ fase: 'sem_coleta', atrasada: false, coletaEm: null });
    expect(
      situarEntrega({
        ...base,
        situacao: 'aguardando',
        eventos: [],
        ctes: ['2026-12-02'],
      }),
    ).toMatchObject({ fase: 'em_transito', atrasada: false });
  });

  it('entregue conta até a entrega, e não até hoje', () => {
    const e = { ...base, situacao: 'entregue' as const };
    expect(situarEntrega({ ...e, entregueEm: '2026-12-06' })).toMatchObject({
      fase: 'entregue',
      dias: 5,
      atrasada: false,
    });
    expect(situarEntrega({ ...e, entregueEm: '2026-12-07' }).atrasada).toBe(
      true,
    );
    expect(
      situarEntrega({ ...e, entregueEm: '2026-12-30', prazoDias: null })
        .atrasada,
    ).toBe(false);
  });

  it('frete pelo valor das notas; faltando uma, partes iguais', () => {
    const ctes = [{ valorTotal: 100, chaves: ['a', 'b'] }];
    const valor = new Map([
      ['a', 300],
      ['b', 100],
    ]);
    expect([...ratearFrete(ctes, valor)]).toEqual([
      ['a', 75],
      ['b', 25],
    ]);
    valor.delete('b');
    expect([...ratearFrete(ctes, valor)]).toEqual([
      ['a', 50],
      ['b', 50],
    ]);
  });

  it('resumo: % no prazo só das entregues, frete só das que têm CT-e', () => {
    const l = (o: Partial<EntregaLinha>) =>
      ({
        transportadoraChave: 'T',
        fase: 'entregue',
        entregueEm: '2026-12-05',
        dias: 4,
        diasColeta: 1,
        prazoDias: 5,
        atrasada: false,
        vlrNota: 1000,
        vlrFrete: null,
        ...o,
      }) as EntregaLinha;
    const [r] = resumirTransportadoras(
      [
        l({ vlrFrete: 50 }),
        l({ dias: 8, atrasada: true }),
        l({ fase: 'em_transito', entregueEm: null, atrasada: true }),
        l({ fase: 'ocorrencia', entregueEm: null }),
      ],
      new Map([
        [
          'T',
          {
            nome: 'T',
            documento: null,
            transportadoraId: null,
            fornecedor: null,
            prazoDias: 5,
            prazoOrigem: 'historico' as const,
          },
        ],
      ]),
    );
    expect(r).toMatchObject({
      notas: 4,
      entregues: 2,
      atrasadas: 1,
      ocorrencias: 1,
      mediaEntrega: 6,
      percNoPrazo: 50,
      vlrNotas: 4000,
      vlrFrete: 50,
      percFrete: 5,
    });
  });
});

describe('ultimoAndamento', () => {
  it('traz o mais recente, fora de ordem, sem quem recebeu', () => {
    const evento = (em: string, descricao: string) =>
      ({ em, descricao, cidade: 'Dourados', recebedor: 'Fulano' }) as never;
    expect(
      ultimoAndamento([
        evento('2026-12-10T10:00:00', 'Cliente ausente'),
        evento('2026-12-08T10:00:00', 'Coletada'),
      ]),
    ).toEqual({
      em: '2026-12-10T10:00:00',
      descricao: 'Cliente ausente',
      cidade: 'Dourados',
    });
    expect(ultimoAndamento([])).toBeNull();
  });
});
