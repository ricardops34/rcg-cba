import { dadosDoVendedor } from './dados-do-vendedor';

describe('Dados do vendedor na criação do usuário', () => {
  const vendedor = {
    codigoErp: '000123',
    nomeReduzido: ' Ana ',
    telefone: '6533334444',
  };
  it('copia os campos compatíveis e preserva zeros do código', () => {
    expect(dadosDoVendedor([vendedor])).toEqual({
      ...vendedor,
      nomeReduzido: 'Ana',
      celular: vendedor.telefone,
    });
  });
  it('usa o telefone como WhatsApp e não copia acesso ou credenciais', () => {
    const dados = dadosDoVendedor([vendedor]);
    expect(dados.celular).toBe(vendedor.telefone);
    expect(dados).not.toHaveProperty('perfilId');
    expect(dados).not.toHaveProperty('senhaHash');
  });
  it('usa valores disponíveis quando a outra empresa não possui o dado', () => {
    expect(
      dadosDoVendedor([
        vendedor,
        {
          codigoErp: null,
          nomeReduzido: '',
          telefone: null,
        },
      ]),
    ).toEqual({ ...vendedor, nomeReduzido: 'Ana', celular: vendedor.telefone });
  });
  it('não escolhe arbitrariamente dados divergentes entre empresas', () => {
    expect(
      dadosDoVendedor([
        vendedor,
        {
          ...vendedor,
          codigoErp: '000999',
        },
      ]),
    ).toEqual({
      ...vendedor,
      nomeReduzido: 'Ana',
      codigoErp: null,
      celular: vendedor.telefone,
    });
  });
  it('aceita criação sem vendedor correspondente', () => {
    expect(dadosDoVendedor([])).toEqual({
      codigoErp: null,
      nomeReduzido: null,
      telefone: null,
      celular: null,
    });
  });
});
