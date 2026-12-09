import {
  contatoVazioNoCadastro,
  separarPreenchimentoLivre,
} from './preenchimento-livre';

describe('preenchimento livre do cliente (2026-12-09)', () => {
  const cliente = {
    telefone: null,
    email: 'a@b.com',
    contato1Nome: 'Ana',
    contato1Telefone: '',
    contato1Email: null,
    contato1Tipo: 'comprador',
    contato1Whatsapp: false,
    contato2Nome: null,
    contato2Telefone: null,
    contato2Email: '',
    contato2Tipo: null,
    contato2Whatsapp: null,
    razaoSocial: 'X',
  };

  it('contato vazio é livre; preenchido não', () => {
    expect(contatoVazioNoCadastro(cliente, 'telefone')).toBe(true);
    expect(contatoVazioNoCadastro(cliente, 'email')).toBe(false);
    expect(contatoVazioNoCadastro(cliente, 'contato1Telefone')).toBe(true);
    expect(contatoVazioNoCadastro(cliente, 'contato1Nome')).toBe(false);
    expect(contatoVazioNoCadastro(cliente, 'razaoSocial')).toBe(false);
  });

  it('tipo e WhatsApp só contam como vazios com o contato inteiro vazio', () => {
    expect(contatoVazioNoCadastro(cliente, 'contato1Tipo')).toBe(false);
    expect(contatoVazioNoCadastro(cliente, 'contato1Whatsapp')).toBe(false);
    expect(contatoVazioNoCadastro(cliente, 'contato2Tipo')).toBe(true);
    expect(contatoVazioNoCadastro(cliente, 'contato2Whatsapp')).toBe(true);
  });

  it('separa o que grava direto do que vai para aprovação', () => {
    const { livres, resto } = separarPreenchimentoLivre(cliente, {
      telefone: '6733334444',
      email: 'novo@b.com',
      contato1Telefone: '67999998888',
      contato1Nome: 'Ana Maria',
      contato2Nome: 'Bruno',
      contato2Tipo: 'financeiro',
      contato2Whatsapp: true,
      contato2Email: null,
      razaoSocial: 'Y',
      atendidoConcorrente: true,
      concorrenteId: 'c1',
    });
    expect(Object.keys(livres).sort()).toEqual(
      [
        'atendidoConcorrente',
        'concorrenteId',
        'contato1Telefone',
        'contato2Nome',
        'contato2Tipo',
        'contato2Whatsapp',
        'telefone',
      ].sort(),
    );
    expect(Object.keys(resto).sort()).toEqual(
      ['contato1Nome', 'contato2Email', 'email', 'razaoSocial'].sort(),
    );
  });

  it('"é WhatsApp" desmarcado num contato vazio não grava nada direto', () => {
    const { livres, resto } = separarPreenchimentoLivre(cliente, {
      contato2Whatsapp: false,
      contato2Nome: '',
    });
    expect(livres).toEqual({});
    expect(Object.keys(resto).sort()).toEqual([
      'contato2Nome',
      'contato2Whatsapp',
    ]);
  });
});
