import { escopoDeLeituraDoDocumento, foraDoTime } from './escopo-vendedores';

/**
 * O que é do cliente (título, orçamento, histórico) segue o acesso ao cliente
 * — decisão de 23/11/2026. Ler alcança o documento do time **ou** o de
 * cliente da carteira; alterar continua pelo vendedor do documento.
 */
describe('escopoDeLeituraDoDocumento', () => {
  it('sem restrição: nenhuma condição', () => {
    expect(escopoDeLeituraDoDocumento(null)).toEqual([]);
  });

  it('com escopo: documento do time ou de cliente da carteira', () => {
    expect(escopoDeLeituraDoDocumento(['v1'])).toEqual([
      {
        OR: [
          { vendedorId: { in: ['v1'] } },
          { cliente: { is: { vendedorId: { in: ['v1'] } } } },
        ],
      },
    ]);
  });

  it('o filtro de vendedor soma, nunca alarga', () => {
    const condicoes = escopoDeLeituraDoDocumento(['v1'], 'v9');
    expect(condicoes).toHaveLength(2);
    expect(condicoes[1]).toEqual({ vendedorId: 'v9' });
  });
});

describe('foraDoTime', () => {
  it('sem restrição nunca está fora', () => {
    expect(foraDoTime(null, 'v9')).toBe(false);
  });
  it('vendedor do time: dentro', () => {
    expect(foraDoTime(['v1', 'v2'], 'v2')).toBe(false);
  });
  it('outro vendedor ou nenhum: fora', () => {
    expect(foraDoTime(['v1'], 'v9')).toBe(true);
    expect(foraDoTime(['v1'], null)).toBe(true);
  });
});
