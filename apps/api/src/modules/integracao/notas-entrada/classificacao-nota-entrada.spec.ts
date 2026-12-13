import { classificacaoDe } from './classificacao-nota-entrada';

describe('classificacaoDe', () => {
  it('integração que não manda o F1_STATUS: não afirma nada', () => {
    expect(classificacaoDe(null, [{ tes: '001' }])).toBeNull();
  });

  it('sem itens ativos: não afirma nada', () => {
    expect(classificacaoDe('', [])).toBeNull();
  });

  it('todo item com TES: classificada (F1_STATUS vazio ou não)', () => {
    expect(classificacaoDe('A', [{ tes: '001' }, { tes: '102' }])).toBe(
      'classificada',
    );
    expect(classificacaoDe('', [{ tes: '001' }])).toBe('classificada');
  });

  it('item sem TES: pré-nota', () => {
    expect(classificacaoDe('', [{ tes: null }])).toBe('pre_nota');
    expect(classificacaoDe('', [{ tes: '001' }, { tes: '  ' }])).toBe(
      'pre_nota',
    );
  });
});
