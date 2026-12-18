import { formularioProprioDaChave } from './integracao-notas-entrada.service';

describe('formularioProprioDaChave', () => {
  it('lê o F1_FORMUL da 6ª parte da chave', () => {
    expect(formularioProprioDaChave('01-000012345-1  -000123-01-S-D')).toBe(
      true,
    );
    expect(formularioProprioDaChave('01-000012345-1  -000123-01- -N')).toBe(
      false,
    );
    expect(formularioProprioDaChave('01-000012345-1  -000123-01-N-N')).toBe(
      false,
    );
  });

  it('chave curta não é formulário próprio', () => {
    expect(formularioProprioDaChave('01-000012345')).toBe(false);
  });
});
