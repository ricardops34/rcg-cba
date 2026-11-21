import { fichaDaReceita } from './ficha-da-receita';

const RECEITA = {
  cnpj: '26760362000174',
  razao_social: 'RESTAURANTE & LANCHONETE COMERCIAL LANGE LTDA',
  nome_fantasia: "LANGE'S RESTAURANTE",
  descricao_identificador_matriz_filial: 'MATRIZ',
  descricao_situacao_cadastral: 'ATIVA',
  data_situacao_cadastral: '2016-12-26',
  data_inicio_atividade: '2016-12-26',
  natureza_juridica: 'Sociedade Empresária Limitada',
  porte: 'MICRO EMPRESA',
  capital_social: 50000,
  opcao_pelo_mei: false,
  opcao_pelo_simples: false,
  data_exclusao_do_simples: '2022-12-31',
  regime_tributario: [
    { ano: 2023, forma_de_tributacao: 'LUCRO PRESUMIDO' },
    { ano: 2024, forma_de_tributacao: 'LUCRO PRESUMIDO' },
  ],
  ddd_telefone_1: '6734547150',
  ddd_telefone_2: '6796262308',
  ddd_fax: '',
  email: null,
  descricao_tipo_de_logradouro: 'RUA',
  logradouro: 'VITORIA ALVES MARCONDES',
  numero: '1041',
  complemento: '',
  bairro: 'VISTA ALEGRE',
  municipio: 'MARACAJU',
  uf: 'MS',
  cep: '79150000',
  qsa: [
    {
      nome_socio: 'CARLA ALESSANDRA LANGE',
      qualificacao_socio: 'Sócio-Administrador',
      data_entrada_sociedade: '2016-12-26',
      faixa_etaria: 'Entre 41 a 50 anos',
      cnpj_cpf_do_socio: '***446271**',
    },
  ],
};

describe('fichaDaReceita', () => {
  it('monta a ficha com sócios, capital, regime, telefones e endereço', () => {
    const f = fichaDaReceita(RECEITA, [
      {
        codigo: '5611201',
        descricao: 'Restaurantes e similares',
        principal: true,
      },
    ]);
    expect(f).toMatchObject({
      cnpj: '26760362000174',
      matrizFilial: 'MATRIZ',
      capitalSocial: 50000,
      mei: false,
      simples: false,
      telefones: ['6734547150', '6796262308'],
      email: null,
      endereco:
        'RUA VITORIA ALVES MARCONDES, 1041, VISTA ALEGRE, MARACAJU - MS, 79150000',
    });
    expect(f.regimeTributario[0]).toEqual({
      ano: 2024,
      forma: 'LUCRO PRESUMIDO',
    });
    expect(f.socios).toEqual([
      {
        nome: 'CARLA ALESSANDRA LANGE',
        qualificacao: 'Sócio-Administrador',
        dataEntrada: '2016-12-26',
        faixaEtaria: 'Entre 41 a 50 anos',
        documento: '***446271**',
      },
    ]);
    expect(f.cnaes).toHaveLength(1);
  });

  it('retorno sem quadro societário nem regime não quebra', () => {
    const f = fichaDaReceita({ cnpj: '1', ddd_telefone_1: '000000000000' }, []);
    expect(f.socios).toEqual([]);
    expect(f.regimeTributario).toEqual([]);
    expect(f.telefones).toEqual([]);
  });
});
