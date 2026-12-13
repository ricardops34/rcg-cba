import type { SituacaoEntrega } from '@plataforma/contracts';
import { resumirEntrega } from './entrega-orcamento';

const nota = (situacao: SituacaoEntrega | null, transportadora = 'T') => ({
  situacao,
  transportadora,
});

describe('resumirEntrega', () => {
  it('com várias notas, só é Entregue quando todas foram', () => {
    expect(
      resumirEntrega([nota('entregue'), nota('em_transito')], null)?.situacao,
    ).toBe('em_transito');
    expect(
      resumirEntrega([nota('entregue'), nota('entregue')], null)?.situacao,
    ).toBe('entregue');
  });

  it('antes de faturar mostra a transportadora do pedido', () => {
    expect(resumirEntrega([], 'EXPRESSO TAL')).toEqual({
      situacao: null,
      transportadora: 'EXPRESSO TAL',
    });
    expect(resumirEntrega([], null)).toBeNull();
  });
});
