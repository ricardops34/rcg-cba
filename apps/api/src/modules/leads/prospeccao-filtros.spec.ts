import {
  comparavelRua,
  passaNosFiltros,
  porteDaReceita,
  type EmpresaReceita,
  type FiltrosClassificacao,
} from './prospeccao.service';

const SEM_FILTRO: FiltrosClassificacao = {
  mei: 'todas',
  portes: [],
  ruas: [],
  ceps: [],
  comEndereco: false,
  comContato: false,
  abertaDesde: null,
};

const MEI_SEM_RUA: EmpresaReceita = {
  cnpj: '58841823000120',
  opcao_pelo_mei: true,
  codigo_porte: 1,
  logradouro: '',
  ddd_telefone_1: '000000000000',
  email: '',
  data_inicio_atividade: '2023-04-18',
};

const EMPRESA_COM_RUA: EmpresaReceita = {
  cnpj: '11222333000181',
  opcao_pelo_mei: false,
  codigo_porte: 3,
  logradouro: 'GETULIO VARGAS',
  ddd_telefone_1: '6733334444',
  email: null,
  data_inicio_atividade: '2010-01-05',
};

describe('passaNosFiltros', () => {
  it('sem filtro, passa tudo', () => {
    expect(passaNosFiltros(MEI_SEM_RUA, SEM_FILTRO)).toBe(true);
    expect(passaNosFiltros(EMPRESA_COM_RUA, SEM_FILTRO)).toBe(true);
  });

  it('sem MEI tira o optante; só MEI tira o resto (e o não informado)', () => {
    const semMei = { ...SEM_FILTRO, mei: 'sem_mei' as const };
    const soMei = { ...SEM_FILTRO, mei: 'so_mei' as const };
    expect(passaNosFiltros(MEI_SEM_RUA, semMei)).toBe(false);
    expect(passaNosFiltros(EMPRESA_COM_RUA, semMei)).toBe(true);
    expect(passaNosFiltros(MEI_SEM_RUA, soMei)).toBe(true);
    expect(passaNosFiltros(EMPRESA_COM_RUA, soMei)).toBe(false);
    expect(
      passaNosFiltros({ ...EMPRESA_COM_RUA, opcao_pelo_mei: null }, soMei),
    ).toBe(false);
  });

  it('porte pelo código da Receita', () => {
    expect(porteDaReceita(1)).toBe('me');
    expect(porteDaReceita(3)).toBe('epp');
    expect(porteDaReceita(5)).toBe('demais');
    expect(porteDaReceita(0)).toBe('nao_informado');
    expect(porteDaReceita(null)).toBe('nao_informado');
    const soEpp = { ...SEM_FILTRO, portes: ['epp' as const] };
    expect(passaNosFiltros(EMPRESA_COM_RUA, soEpp)).toBe(true);
    expect(passaNosFiltros(MEI_SEM_RUA, soEpp)).toBe(false);
  });

  it('rua: parte do nome, sem acento nem caixa, com o tipo junto', () => {
    const e = {
      ...EMPRESA_COM_RUA,
      descricao_tipo_de_logradouro: 'AVENIDA',
      logradouro: 'GETÚLIO VARGAS',
    };
    const f = (r: string) => ({ ...SEM_FILTRO, ruas: [comparavelRua(r)] });
    expect(passaNosFiltros(e, f('getulio vargas'))).toBe(true);
    expect(passaNosFiltros(e, f('Av. Getúlio'))).toBe(false); // "AV" ≠ "AVENIDA"
    expect(passaNosFiltros(e, f('avenida getulio'))).toBe(true);
    expect(passaNosFiltros(e, f('afonso pena'))).toBe(false);
    expect(passaNosFiltros(MEI_SEM_RUA, f('vargas'))).toBe(false);
  });

  it('CEP: completo ou o começo da faixa', () => {
    const e = { ...EMPRESA_COM_RUA, cep: '79002-120' };
    expect(passaNosFiltros(e, { ...SEM_FILTRO, ceps: ['79002120'] })).toBe(
      true,
    );
    expect(passaNosFiltros(e, { ...SEM_FILTRO, ceps: ['79002'] })).toBe(true);
    expect(
      passaNosFiltros(e, { ...SEM_FILTRO, ceps: ['79003', '790021'] }),
    ).toBe(true);
    expect(passaNosFiltros(e, { ...SEM_FILTRO, ceps: ['79190'] })).toBe(false);
    expect(
      passaNosFiltros({ ...e, cep: null }, { ...SEM_FILTRO, ceps: ['79'] }),
    ).toBe(false);
  });

  it('com endereço exige a rua', () => {
    const f = { ...SEM_FILTRO, comEndereco: true };
    expect(passaNosFiltros(MEI_SEM_RUA, f)).toBe(false);
    expect(passaNosFiltros(EMPRESA_COM_RUA, f)).toBe(true);
  });

  it('com contato: telefone de zeros não conta, e-mail conta', () => {
    const f = { ...SEM_FILTRO, comContato: true };
    expect(passaNosFiltros(MEI_SEM_RUA, f)).toBe(false);
    expect(passaNosFiltros({ ...MEI_SEM_RUA, email: 'a@b.com' }, f)).toBe(true);
    expect(passaNosFiltros(EMPRESA_COM_RUA, f)).toBe(true);
  });

  it('aberta desde: a data é inclusiva e sem data fica de fora', () => {
    const f = { ...SEM_FILTRO, abertaDesde: '2023-04-18' };
    expect(passaNosFiltros(MEI_SEM_RUA, f)).toBe(true);
    expect(passaNosFiltros(EMPRESA_COM_RUA, f)).toBe(false);
    expect(
      passaNosFiltros({ ...MEI_SEM_RUA, data_inicio_atividade: null }, f),
    ).toBe(false);
  });
});
