import { quemEntrega, type Transporte } from './entrega';
import { transporteDaCompra } from './entrega-compra';

const quemLeva = (t: Transporte) =>
  quemEntrega(t, new Set(['11111111']), ['NOSSO CARRO']);
const nota = (over: object) => ({
  modalidadeFrete: '0',
  transportadoraNome: 'EXPRESSO TAL',
  transportadoraDocumento: '22222222000100',
  emitenteDocumento: '33333333000100',
  ...over,
});

describe('transporteDaCompra', () => {
  it.each([
    ['transportadora da nota', {}, null, 'transportadora', 'EXPRESSO TAL'],
    [
      'o próprio fornecedor (outra filial)',
      { transportadoraDocumento: '33333333000281' },
      null,
      'propria',
      'EXPRESSO TAL',
    ],
    [
      'veículo próprio pela modalidade',
      { modalidadeFrete: '3' },
      null,
      'propria',
      'EXPRESSO TAL',
    ],
    [
      'empresa do grupo',
      { transportadoraDocumento: '11111111000100' },
      null,
      'propria',
      'EXPRESSO TAL',
    ],
    ['sem frete', { modalidadeFrete: '9' }, null, null, null],
    ['sem transportadora', { transportadoraNome: null }, null, null, null],
    [
      'sem transportadora, com CT-e',
      { transportadoraNome: null },
      'TRANSP DO CTE',
      'transportadora',
      'TRANSP DO CTE',
    ],
  ])('%s', (_, over, cte, quem, nome) => {
    expect(transporteDaCompra(nota(over), cte, quemLeva)).toEqual({
      quem,
      nome,
    });
  });
});
