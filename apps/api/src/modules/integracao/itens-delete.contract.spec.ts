import {
  integracaoNotaEntradaItemSchema,
  integracaoNotaSaidaItemSchema,
  integracaoOrcamentoItemSchema,
  integracaoRegraDescontoFaixaSchema,
  integracaoTabelaPrecoItemSchema,
  parcial,
} from '@plataforma/contracts';

describe('contratos de exclusao de itens da integracao', () => {
  it.each([
    ['tabela de preco', integracaoTabelaPrecoItemSchema],
    ['nota de saida', integracaoNotaSaidaItemSchema],
    ['nota de entrada', integracaoNotaEntradaItemSchema],
    ['orcamento', integracaoOrcamentoItemSchema],
    ['regra de desconto', integracaoRegraDescontoFaixaSchema],
  ])('aceita delete booleano nos itens de %s', (_nome, item) => {
    const schema = item as Parameters<typeof parcial>[0];
    expect(parcial(schema).parse({ delete: true })).toEqual({ delete: true });
    expect(() => parcial(schema).parse({ delete: 'DELETE' })).toThrow();
  });
});
