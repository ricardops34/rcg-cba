import type { LeadReceita } from '@plataforma/contracts';

const texto = (v: unknown): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const t = String(v).trim();
  return t ? t : null;
};

const booleano = (v: unknown): boolean | null =>
  typeof v === 'boolean' ? v : null;

/** Telefone da Receita ("6792228826"; "000000000000" quando não há). */
function telefone(v: unknown): string | null {
  const d = (texto(v) ?? '').replace(/\D/g, '');
  return d.length >= 10 && !/^0+$/.test(d) ? d : null;
}

/**
 * A ficha da empresa a partir do JSON da Receita guardado no lead
 * (`dadosReceita`, o retorno do minha-receita). Função pura, para o teste.
 * Os CNAEs vêm do `lead_cnaes` (já com a descrição e o principal marcado).
 */
export function fichaDaReceita(
  d: Record<string, unknown>,
  cnaes: { codigo: string; descricao: string | null; principal: boolean }[],
): LeadReceita {
  const qsa = Array.isArray(d.qsa) ? (d.qsa as Record<string, unknown>[]) : [];
  const regime = Array.isArray(d.regime_tributario)
    ? (d.regime_tributario as Record<string, unknown>[])
    : [];
  const endereco = [
    [texto(d.descricao_tipo_de_logradouro), texto(d.logradouro)]
      .filter(Boolean)
      .join(' '),
    texto(d.numero),
    texto(d.complemento),
    texto(d.bairro),
    [texto(d.municipio), texto(d.uf)].filter(Boolean).join(' - '),
    texto(d.cep),
  ]
    .filter(Boolean)
    .join(', ');
  return {
    cnpj: texto(d.cnpj) ?? '',
    razaoSocial: texto(d.razao_social),
    nomeFantasia: texto(d.nome_fantasia),
    matrizFilial: texto(d.descricao_identificador_matriz_filial),
    situacao: texto(d.descricao_situacao_cadastral),
    dataSituacao: texto(d.data_situacao_cadastral),
    motivoSituacao: texto(d.descricao_motivo_situacao_cadastral),
    abertura: texto(d.data_inicio_atividade),
    naturezaJuridica: texto(d.natureza_juridica),
    porte: texto(d.porte),
    capitalSocial:
      typeof d.capital_social === 'number' ? d.capital_social : null,
    mei: booleano(d.opcao_pelo_mei),
    dataOpcaoMei: texto(d.data_opcao_pelo_mei),
    simples: booleano(d.opcao_pelo_simples),
    dataOpcaoSimples: texto(d.data_opcao_pelo_simples),
    dataExclusaoSimples: texto(d.data_exclusao_do_simples),
    regimeTributario: regime
      .filter((r) => typeof r.ano === 'number' && texto(r.forma_de_tributacao))
      .map((r) => ({
        ano: r.ano as number,
        forma: texto(r.forma_de_tributacao)!,
      }))
      .sort((a, b) => b.ano - a.ano),
    telefones: [
      telefone(d.ddd_telefone_1),
      telefone(d.ddd_telefone_2),
      telefone(d.ddd_fax),
    ].filter((t): t is string => !!t),
    email: texto(d.email)?.toLowerCase() ?? null,
    endereco: endereco || null,
    cnaes,
    socios: qsa
      .filter((s) => texto(s.nome_socio))
      .map((s) => ({
        nome: texto(s.nome_socio)!,
        qualificacao: texto(s.qualificacao_socio),
        dataEntrada: texto(s.data_entrada_sociedade),
        faixaEtaria: texto(s.faixa_etaria),
        documento: texto(s.cnpj_cpf_do_socio),
      })),
  };
}
