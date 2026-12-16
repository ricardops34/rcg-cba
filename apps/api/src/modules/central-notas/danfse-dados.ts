/**
 * O que o DANFSe imprime, já no texto de cada campo. Regras da NT 008
 * SE/CGNFS-e v1.03 (02/12/2026), item 2.4.5: só o que está no XML, e traço no
 * campo sem informação.
 */
import {
  NfeXmlInvalidoError,
  buscar,
  filhos,
  lerXml,
  numero,
  texto,
  type NoXml,
} from '../notas-saida/nfe-xml';
import {
  cep,
  dataBr,
  decimal,
  documento,
  horaBr,
} from '../notas-saida/danfe-pdf';
import { contribuicoesRetidas } from './nfse-xml';
import { ufDoMunicipio } from './sefaz/sefaz-cliente';

/** Nome do município pelo código IBGE: a DPS só traz o código. */
export type Municipios = ReadonlyMap<string, string>;

export type DanfseParte = {
  documento: string;
  inscricao: string;
  telefone: string;
  nome: string;
  municipio: string;
  ibgeCep: string;
  endereco: string;
  email: string;
};

export type DanfseDados = ReturnType<typeof extrairDanfse>;

const VAZIO = '-';
const ou = (v: string | null | undefined) => v || VAZIO;
const juntar = (partes: (string | null | undefined)[], sep = ' / ') =>
  partes.filter(Boolean).join(sep) || VAZIO;
const reais = (v: number | null) => (v === null ? VAZIO : `R$ ${decimal(v)}`);
const pct = (v: number | null) => (v === null ? VAZIO : `${decimal(v)} %`);
/** A NT pede nn.nnn-nnn; o `cep` do DANFE sai sem o ponto. */
const cepNfse = (v: string | null) =>
  cep(v).replace(/^(\d{2})(\d{3}-)/, '$1.$2') || null;
/** (67) 3029-2680; com outro tamanho sai como veio. */
const telefone = (v: string | null) =>
  ou(v?.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3'));
const opcao = (mapa: Record<string, string>, v: string | null) =>
  v ? (mapa[v] ?? v) : VAZIO;
/** Soma só o que veio; nada veio = null, que sai como traço. */
const somar = (...valores: (number | null)[]) => {
  const veio = valores.filter((v) => v !== null);
  return veio.length ? veio.reduce((t, v) => t + v, 0) : null;
};
/** O país só vem no XML quando é outro; com município, sai o traço. */
const pais = (codigo: string | null, municipio: string | null) =>
  codigo ?? (municipio ? VAZIO : null);
const dataHora = (v: string | null) =>
  v ? `${dataBr(v)} ${horaBr(v)}`.trim() : VAZIO;

// Descrições do leiaute (tiposSimples_v1.02.xsd e Anexo VI v1.04.02, da NT 009).
const EMITENTE = { '1': 'Prestador', '2': 'Tomador', '3': 'Intermediário' };
const SITUACAO = {
  '100': 'NFS-e Gerada',
  '102': 'NFS-e de Decisão Judicial',
  '103': 'NFS-e Avulsa',
  '107': 'NFS-e MEI',
};
const FINALIDADE = { '0': 'NFS-e regular' };
const SIMPLES = {
  '1': 'Não Optante',
  '2': 'Optante - Microempreendedor Individual (MEI)',
  '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
  '4': 'Pendente',
};
const REGIME_SN = {
  '1': 'Regime de apuração dos tributos federais e municipal pelo Simples Nacional',
  '2': 'Regime de apuração dos tributos federais pelo SN e ISSQN por fora do SN',
  '3': 'Regime de apuração dos tributos federais e municipal por fora do SN',
};
const REGIME_SN_IBSCBS = {
  '1': 'IBS e CBS apurados pelo SN',
  '2': 'CBS apurada pelo SN e IBS apurado pelo regime regular',
  '3': 'IBS e CBS apurados pelo regime regular',
};
const ATIVIDADE_SN = {
  '07': 'Prestação de serviços, cessão de direitos, de uso ou de espaço com incidência do ISS, tributados exclusivamente pelo Anexo III',
  '08': 'Prestação de serviços contábeis autorizados a pagar o ISS em valor fixo em guia do Município - Anexo III',
  '09': 'Prestação de serviços - Sujeitos ao Fator "R" - Anexo III ou V',
  '10': 'Prestação de serviços de transporte municipal rodoviário, metroviário, ferroviário e aquaviário de passageiros relacionados no subitem 16.01 da lista anexa à LC 116/2003 - Anexo III',
  '11': 'Locação de bens móveis e operações com serviços, bens imateriais e direitos, inclusive com bens imóveis, sem incidência de ISS - Anexo III',
  '12': 'Prestação de serviços da área da construção civil relacionados nos subitens 7.02 e 7.05 da lista anexa à LC 116/2003 - Anexo III',
  '13': 'Prestação de serviços da área da construção civil relacionados nos subitens 7.02 e 7.05 da lista anexa à LC 116/2003 - Anexo IV',
  '14': 'Prestação de serviços - Anexo IV',
  '90': 'Operações não tributadas',
};
const TRIBUTACAO = {
  '1': 'Operação Tributável',
  '2': 'Imunidade',
  '3': 'Exportação de Serviço',
  '4': 'Não Incidência',
};
const REGIME_ESPECIAL = {
  '0': 'Nenhum',
  '1': 'Ato Cooperado (Cooperativa)',
  '2': 'Estimativa',
  '3': 'Microempresa Municipal',
  '4': 'Notário ou Registrador',
  '5': 'Profissional Autônomo',
  '6': 'Sociedade de Profissionais',
  '9': 'Outros',
};
const IMUNIDADE = {
  '0': 'Imunidade (tipo não informado na nota de origem)',
  '1': 'Patrimônio, renda ou serviços, uns dos outros',
  '2': 'Templos de qualquer culto',
  '3': 'Patrimônio, renda ou serviços dos partidos políticos, inclusive suas fundações',
  '4': 'Livros, jornais, periódicos e o papel destinado a sua impressão',
  '5': 'Fonogramas e videofonogramas musicais produzidos no Brasil',
};
const SUSPENSAO = {
  '1': 'Exigibilidade Suspensa por Decisão Judicial',
  '2': 'Exigibilidade Suspensa por Processo Administrativo',
};
const BENEFICIO = {
  '1': 'Isenção',
  '2': 'Redução da BC em %',
  '3': 'Redução da BC em R$',
  '4': 'Alíquota Diferenciada',
};
const RETENCAO_ISS = {
  '1': 'Não Retido',
  '2': 'Retido pelo Tomador',
  '3': 'Retido pelo Intermediário',
};
const RETENCAO_FEDERAL = {
  '0': 'PIS/COFINS/CSLL Não Retidos',
  '1': 'PIS/COFINS Retidos',
  '2': 'PIS/COFINS Não Retidos',
  '3': 'PIS/COFINS/CSLL Retidos',
  '4': 'PIS/COFINS Retidos, CSLL Não Retido',
  '5': 'PIS Retido, COFINS/CSLL Não Retido',
  '6': 'COFINS Retido, PIS/CSLL Não Retido',
  '7': 'PIS Não Retido, COFINS/CSLL Retidos',
  '8': 'PIS/COFINS Não Retidos, CSLL Retido',
  '9': 'COFINS Não Retido, PIS/CSLL Retidos',
};

/** Primeiro nó que existir: grupos mudaram de lugar entre as versões do leiaute. */
const no = (raiz: NoXml | null, ...caminhos: string[]): NoXml | null => {
  for (const caminho of caminhos) {
    const achado = caminho
      .split('/')
      .reduce<NoXml | null>((n, nome) => filhos(n, nome)[0] ?? null, raiz);
    if (achado) return achado;
  }
  return null;
};

/**
 * `emitente` completa o que a DPS omite: o prestador que emite a própria nota
 * não repete nome e endereço nela, e eles ficam só no `emit`.
 */
function lerParte(
  parte: NoXml | null,
  municipios: Municipios,
  emitente: NoXml | null = null,
): DanfseParte {
  const ler = (caminho: string) =>
    texto(parte, caminho) ?? texto(emitente, caminho);
  const end = no(parte, 'end') ?? no(emitente, 'enderNac');
  const exterior = no(end, 'endExt');
  const nacional = exterior ? null : (no(end, 'endNac') ?? end);
  const codigo = texto(nacional, 'cMun');
  return {
    documento: documento(ler('CNPJ') ?? ler('CPF')) || ou(ler('NIF')),
    inscricao: ou(ler('IM')),
    telefone: telefone(ler('fone')),
    nome: ou(ler('xNome')),
    municipio: exterior
      ? juntar([
          texto(exterior, 'xCidade'),
          texto(exterior, 'xEstProvReg'),
          texto(exterior, 'cPais'),
        ])
      : juntar([municipios.get(codigo ?? ''), ufDoMunicipio(codigo)]),
    ibgeCep: exterior
      ? ou(texto(exterior, 'cEndPost'))
      : juntar([codigo, cepNfse(texto(nacional, 'CEP'))]),
    endereco: juntar(
      ['xLgr', 'nro', 'xCpl', 'xBairro'].map((c) => texto(end, c)),
      ', ',
    ),
    email: ou(ler('email')),
  };
}

/** Itens fixos das informações complementares, na ordem da NT (notas 8 a 12). */
function informacoes(inf: NoXml, dps: NoXml) {
  const itens: string[] = [];
  const por = (rotulo: string, valor: string | null) => {
    if (valor) itens.push(`${rotulo}: ${valor}`);
  };
  const compl = no(dps, 'serv/infoCompl');
  por('NFS-e Subst.', texto(dps, 'subst/chSubstda'));
  por('Doc. Ref.', texto(compl, 'docRef'));

  const obra = no(dps, 'serv/obra');
  por('Inf. Obra - Cód. Obra', texto(obra, 'cObra'));
  por('Inf. Obra - CIB', texto(obra, 'cCIB'));
  por('Inf. Obra - CEP', cepNfse(texto(obra, 'end/CEP')));
  por('Inf. Obra - CEP Ext.', texto(obra, 'end/endExt/cEndPost'));
  por('Insc. Imob.', texto(obra, 'inscImobFisc'));

  const imovel = no(dps, 'IBSCBS/imovel');
  for (const u of imovel ? [imovel, ...filhos(imovel, 'gUnidImob')] : []) {
    por('Inf. Imóvel - CIB', texto(u, 'cCIB'));
    por('Inf. Imóvel - CEP', cepNfse(texto(u, 'end/CEP')));
    por('Insc. Imob.', texto(u, 'inscImobFisc'));
  }

  const evento = no(dps, 'serv/atvEvento');
  por('Cod. Evt.', texto(evento, 'idAtvEvt') ?? texto(evento, 'id'));
  por('Doc. Tec.', texto(compl, 'idDocTec'));
  por('Núm. Ped.', texto(compl, 'xPed'));
  por(
    'Item Ped.',
    filhos(no(compl, 'gItemPed'), 'xItemPed')
      .map((i) => i.texto.trim())
      .filter(Boolean)
      .join(', '),
  );
  por(
    'Inf. A. T. Mun.',
    texto(inf, 'xOutInf') ?? texto(no(inf, 'valores'), 'xOutInf'),
  );

  const tot = no(dps, 'valores/trib/totTrib');
  const valores = no(tot, 'vTotTrib');
  const simples = numero(tot, 'pTotTribSN');
  const esfera = (sufixo: string) =>
    valores
      ? reais(numero(valores, `vTotTrib${sufixo}`))
      : pct(numero(tot, `pTotTrib/pTotTrib${sufixo}`));
  return {
    contribuinte: texto(compl, 'xInfComp'),
    itens,
    totaisTributos:
      simples !== null
        ? `Alíquota no Simples Nacional: ${pct(simples)}`
        : 'Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: ' +
          `Federais: ${esfera('Fed')}; Estaduais: ${esfera('Est')}; Municipais: ${esfera('Mun')}`,
  };
}

/** Códigos IBGE da NFS-e cujo nome não vem no XML, para buscar no cadastro. */
export function codigosDeMunicipio(conteudo: string): string[] {
  return [...conteudo.matchAll(/<(?:\w+:)?cMun>\s*(\d{7})\s*</g)].map(
    (m) => m[1],
  );
}

export function extrairDanfse(conteudo: string, municipios: Municipios) {
  const inf = buscar(lerXml(conteudo), 'infNFSe');
  const dps = no(inf, 'DPS/infDPS');
  const chave = (inf?.atributos.Id ?? '').replace(/^NFS/, '');
  if (!inf || !dps || !chave) {
    throw new NfeXmlInvalidoError('o arquivo não é uma NFS-e nacional.');
  }
  const codigoNacional = texto(dps, 'serv/cServ/cTribNac');
  // Locação, condomínio e outros fatos novos do IBS/CBS usam o "DANFSe
  // Especial" (NT 008, item 3), de outro modelo.
  if (codigoNacional?.startsWith('99')) {
    throw new NfeXmlInvalidoError(
      'a operação usa o DANFSe Especial, que ainda não é impresso aqui.',
    );
  }

  const tpEmit = texto(dps, 'tpEmit');
  const emitente = tpEmit === '2' || tpEmit === '3' ? null : no(inf, 'emit');
  const prestador = no(dps, 'prest');
  const tomador = no(dps, 'toma');
  const intermediario = no(dps, 'interm');
  const destinatario = no(dps, 'dest', 'IBSCBS/dest');
  const indDest = texto(dps, 'indDest') ?? texto(dps, 'IBSCBS/indDest');

  const regime = no(prestador, 'regTrib');
  const serv = no(dps, 'serv');
  const declarado = no(dps, 'valores');
  const apurado = no(inf, 'valores');
  const iss = no(declarado, 'trib/tribMun');
  const federal = no(declarado, 'trib/tribFed');
  const pisCofins = no(federal, 'piscofins');
  const retPisCofins = texto(pisCofins, 'tpRetPisCofins');
  const proprio = (v: number | null) =>
    retPisCofins === '1' && v !== null ? 0 : v;

  const tribIbs = no(dps, 'IBSCBS/valores/trib');
  const ibs = no(inf, 'IBSCBS');
  const ibsValores = no(ibs, 'valores');
  const totais = no(ibs, 'totCIBS');
  const simples = no(totais, 'gTribSN');
  const vIbs = numero(totais, 'gIBS/vIBSTot');
  const vCbs = numero(totais, 'gCBS/vCBS');
  const vLiq = numero(apurado, 'vLiq');
  const descIncond = numero(declarado, 'vDescCondIncond/vDescIncond');
  const ajusteIbsCbs =
    numero(ibsValores, 'vCalcAjusteBCIBSCBS') ??
    numero(ibsValores, 'vCalcReeRepRes');
  const localPrestacao = texto(serv, 'locPrest/cLocPrestacao');
  const localIncidencia = texto(inf, 'cLocIncid');
  const opSimpNac = texto(regime, 'opSimpNac');
  const competencia = texto(dps, 'dCompet');
  const codigoIbs = texto(ibs, 'cLocalidadeIncid');
  const atividadeSimples = texto(serv, 'cServ/cAtvSN');
  const nbs = texto(serv, 'cServ/cNBS');

  return {
    chave,
    /** Cancelamento e substituição vêm de um evento à parte, não do XML. */
    marca: null as 'CANCELADA' | 'SUBSTITUÍDA' | null,
    homologacao: texto(dps, 'tpAmb') === '2',
    municipio: juntar([
      texto(inf, 'xLocEmi'),
      ufDoMunicipio(texto(dps, 'cLocEmi')),
    ]),
    // Nestes dois a NT imprime o código (1 posição), não a descrição.
    ambienteGerador: ou(texto(inf, 'ambGer')),
    tipoAmbiente: ou(texto(dps, 'tpAmb')),
    numero: ou(texto(inf, 'nNFSe')),
    competencia: dataBr(competencia) || VAZIO,
    emissao: dataHora(texto(inf, 'dhProc')),
    numeroDps: ou(texto(dps, 'nDPS')),
    serieDps: ou(texto(dps, 'serie')),
    emissaoDps: dataHora(texto(dps, 'dhEmi')),
    emitente: opcao(EMITENTE, tpEmit),
    situacao: opcao(SITUACAO, texto(inf, 'cStat')),
    finalidade: opcao(
      FINALIDADE,
      // Até a 1.01 a finalidade ficava no grupo do IBS/CBS.
      texto(dps, 'finNFSe') ?? texto(dps, 'IBSCBS/finNFSe'),
    ),

    prestador: lerParte(prestador, municipios, emitente),
    regime: {
      simples: opcao(SIMPLES, opSimpNac),
      apuracao: opcao(REGIME_SN, texto(regime, 'regApTribSN')),
      apuracaoIbsCbs: opcao(REGIME_SN_IBSCBS, texto(regime, 'regApIBSCBSSN')),
    },
    tomador: tomador && lerParte(tomador, municipios),
    destinatario: destinatario && lerParte(destinatario, municipios),
    destinatarioEhTomador: indDest === '0' && !!tomador,
    intermediario: intermediario && lerParte(intermediario, municipios),

    servico: {
      tributacao: juntar([
        codigoNacional?.replace(/^(\d{2})(\d{2})(\d{2})$/, '$1.$2.$3'),
        texto(serv, 'cServ/cTribMun'),
      ]),
      nbs: ou(nbs?.replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3.$4')),
      local: juntar([
        texto(inf, 'xLocPrestacao'),
        ufDoMunicipio(localPrestacao),
        pais(texto(serv, 'locPrest/cPaisPrestacao'), localPrestacao),
      ]),
      descricaoCodigo: ou(texto(inf, 'xTribMun') ?? texto(inf, 'xTribNac')),
      /** Null = linha suprimida (nota 6). */
      atividadeSimples:
        atividadeSimples && opcao(ATIVIDADE_SN, atividadeSimples),
      descricao: ou(texto(serv, 'cServ/xDescServ')),
    },

    /** Null = operação não sujeita ao ISSQN (nota 4). */
    iss:
      !iss || texto(iss, 'tribISSQN') === '4'
        ? null
        : {
            tributacao: opcao(TRIBUTACAO, texto(iss, 'tribISSQN')),
            incidencia: juntar([
              texto(inf, 'xLocIncid'),
              ufDoMunicipio(localIncidencia),
              pais(texto(iss, 'cPaisResult'), localIncidencia),
            ]),
            /** Null = linha suprimida (nota 6); regime 0 é "Nenhum". */
            regime:
              (texto(regime, 'regEspTrib') ?? '0') === '0' &&
              !texto(iss, 'tpImunidade') &&
              !no(iss, 'exigSusp')
                ? null
                : {
                    especial: opcao(
                      REGIME_ESPECIAL,
                      texto(regime, 'regEspTrib'),
                    ),
                    imunidade: opcao(IMUNIDADE, texto(iss, 'tpImunidade')),
                    suspensao: opcao(SUSPENSAO, texto(iss, 'exigSusp/tpSusp')),
                    processo: ou(texto(iss, 'exigSusp/nProcesso')),
                  },
            beneficio: opcao(BENEFICIO, texto(apurado, 'tpBM')),
            calculoBeneficio: reais(
              numero(apurado, 'vCalcBM') ?? numero(iss, 'BM/vRedBCBM'),
            ),
            ajustes: reais(
              numero(declarado, 'vAjusteBC/vAjusteBCISSQN') ??
                numero(declarado, 'vDedRed/vDR') ??
                somar(
                  numero(apurado, 'vCalcAjusteBCISSQN') ??
                    numero(apurado, 'vCalcDR'),
                  ajusteIbsCbs,
                ),
            ),
            descontoIncondicionado: reais(descIncond),
            base: reais(numero(apurado, 'vBC')),
            aliquota: pct(numero(apurado, 'pAliqAplic')),
            retencao: opcao(RETENCAO_ISS, texto(iss, 'tpRetISSQN')),
            valor: reais(numero(apurado, 'vISSQN')),
          },

    federal: {
      irrf: reais(numero(federal, 'vRetIRRF')),
      previdencia: reais(numero(federal, 'vRetCP')),
      contribuicoes: reais(contribuicoesRetidas(federal)),
      /** Null = linha suprimida: só vai até a competência de 2026 (nota 7). */
      proprias:
        competencia && competencia >= '2027'
          ? null
          : {
              pis: reais(proprio(numero(pisCofins, 'vPis'))),
              cofins: reais(proprio(numero(pisCofins, 'vCofins'))),
              retencao: opcao(RETENCAO_FEDERAL, retPisCofins),
            },
    },

    ibsCbs: {
      // Até a 1.01 o CST e a classificação ficavam dentro de `gIBSCBS`.
      classificacao: juntar([
        texto(tribIbs, 'CST') ?? texto(tribIbs, 'gIBSCBS/CST'),
        texto(tribIbs, 'cClassTrib') ?? texto(tribIbs, 'gIBSCBS/cClassTrib'),
      ]),
      operacao: juntar([
        texto(dps, 'IBSCBS/cIndOp'),
        codigoIbs,
        texto(ibs, 'xLocalidadeIncid'),
        ufDoMunicipio(codigoIbs),
      ]),
      ajustes: reais(
        ibs &&
          somar(
            descIncond,
            ajusteIbsCbs,
            numero(apurado, 'vISSQN'),
            numero(pisCofins, 'vPis'),
            numero(pisCofins, 'vCofins'),
            numero(declarado, 'vAjusteBC/vAjusteBCIBSCBSComExt'),
          ),
      ),
      base: reais(numero(ibsValores, 'vBC')),
      reducoes: ['uf/pRedAliqUF', 'mun/pRedAliqMun', 'fed/pRedAliqCBS']
        .map((c) => pct(numero(ibsValores, c)))
        .join(' / '),
      aliquotas: ['uf/pIBSUF', 'mun/pIBSMun']
        .map((c) => pct(numero(ibsValores, c)))
        .join(' / '),
      efetivaMun: pct(numero(ibsValores, 'mun/pAliqEfetMun')),
      valorMun: reais(numero(totais, 'gIBS/gIBSMunTot/vIBSMun')),
      efetivaUf: pct(numero(ibsValores, 'uf/pAliqEfetUF')),
      valorUf: reais(numero(totais, 'gIBS/gIBSUFTot/vIBSUF')),
      valorIbs: reais(vIbs),
      aliquotaCbs: pct(numero(ibsValores, 'fed/pCBS')),
      efetivaCbs: pct(numero(ibsValores, 'fed/pAliqEfetCBS')),
      valorCbs: reais(vCbs),
    },

    /** Null = prestador não optante: o bloco é suprimido (nota 5). */
    simples:
      opSimpNac === '1' || !opSimpNac
        ? null
        : {
            receita: reais(numero(ibsValores, 'vReceitaBrutaSN')),
            /** Null = linha suprimida (nota 6). */
            tributos: simples && {
              aliquotaIbs: pct(numero(simples, 'pIBSSN')),
              valorIbs: reais(numero(simples, 'vIBSSN')),
              aliquotaCbs: pct(numero(simples, 'pCBSSN')),
              valorCbs: reais(numero(simples, 'vCBSSN')),
            },
          },

    total: {
      servico: reais(numero(declarado, 'vServPrest/vServ')),
      descontoIncondicionado: reais(descIncond),
      descontoCondicionado: reais(
        numero(declarado, 'vDescCondIncond/vDescCond'),
      ),
      retencoes: reais(numero(apurado, 'vTotalRet')),
      liquido: reais(vLiq),
      ibsCbs: reais(somar(vIbs, vCbs)),
      // Sem o grupo IBSCBS na DPS, o campo repete o `vLiq` (NT 008, 2.4.5).
      liquidoComIbsCbs: reais(
        no(dps, 'IBSCBS') ? numero(totais, 'vTotNF') : vLiq,
      ),
    },
    informacoes: informacoes(inf, dps),
  };
}
