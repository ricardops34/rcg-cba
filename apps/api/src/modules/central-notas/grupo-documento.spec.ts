import { grupoDe } from './central-notas.service';

const doc = (modelo: string, classificacao?: string | null) =>
  grupoDe({
    modelo,
    situacaoSefaz: 'autorizada',
    situacao: 'recebido',
    notaEntrada: classificacao === undefined ? null : { classificacao },
  });

describe('grupo do documento na Central', () => {
  it('pré-nota ainda não é lançada; classificada é', () => {
    expect(doc('55')).toBe('nao_lancado');
    expect(doc('55', 'pre_nota')).toBe('nao_lancado');
    expect(doc('55', 'classificada')).toBe('lancado');
    // Integração antiga, sem a informação da TES.
    expect(doc('55', null)).toBe('lancado');
  });

  it('frete não passa por pré-nota', () => {
    expect(doc('57', 'pre_nota')).toBe('lancado');
    expect(doc('57')).toBe('nao_lancado');
  });
});
