import { anotarErp, lerHistoricoErp } from './historico-erp';

describe('histórico do pedido no ERP', () => {
  const em = new Date('2026-12-14T18:00:00.000Z');

  it('acrescenta ao que já estava gravado', () => {
    const um = anotarErp(null, { evento: 'recebido', pedido: '004512' }, em);
    const dois = anotarErp(
      um,
      { evento: 'situacao', situacao: 'liberado' },
      em,
    );
    expect(lerHistoricoErp(dois).map((e) => e.evento)).toEqual([
      'recebido',
      'situacao',
    ]);
  });

  it('ignora o que não tem o formato esperado', () => {
    expect(lerHistoricoErp({ evento: 'recebido' })).toEqual([]);
    expect(lerHistoricoErp([{ evento: 'outro' }, null])).toEqual([]);
  });
});
