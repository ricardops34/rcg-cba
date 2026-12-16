/**
 * NFS-e do padrão nacional (leiaute `NFSe_v1.0x.xsd`, conferido na 1.02 de
 * 08/12/2026): a `infNFSe` traz o que a administração tributária gerou, e a
 * `DPS` dentro dela, o que o emitente declarou.
 */
import type { NfseServico } from '@plataforma/contracts';
import {
  NfeXmlInvalidoError,
  buscar,
  filhos,
  lerXml,
  numero,
  texto,
  type NoXml,
} from '../notas-saida/nfe-xml';
import type {
  DocumentoLido,
  EmitenteCadastro,
  ParteLida,
} from './documento-xml';
import { ufDoMunicipio } from './sefaz/sefaz-cliente';

/** 50 posições; o CNPJ (10 a 23) e o código aleatório podem ter letras. */
const CHAVE_NFSE = /^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/;

const so = (v: string | null) => (v ? v.replace(/\D/g, '') || null : null);
const n0 = (no: NoXml | null, caminho: string) => numero(no, caminho) ?? 0;
const dia = (v: string | null) =>
  v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
/** Filho direto: `buscar` desce a árvore, e `emit`/`valores` se repetem. */
const filho = (no: NoXml | null, nome: string) => filhos(no, nome)[0] ?? null;
const documento = (no: NoXml | null) =>
  so(texto(no, 'CNPJ') ?? texto(no, 'CPF'));

const dps = (inf: NoXml) => filho(filho(inf, 'DPS'), 'infDPS');

/**
 * Quem prestou o serviço. Quase sempre é o emitente; quando a nota é emitida
 * pelo tomador ou pelo intermediário (`tpEmit` 2 e 3), o `emit` é ele, e o
 * prestador só está na DPS.
 */
function noPrestador(inf: NoXml): { no: NoXml | null; ehEmitente: boolean } {
  const tpEmit = texto(dps(inf), 'tpEmit');
  return tpEmit === '2' || tpEmit === '3'
    ? { no: filho(dps(inf), 'prest'), ehEmitente: false }
    : { no: filho(inf, 'emit'), ehEmitente: true };
}

/** Uma parte da DPS (tomador, intermediário, prestador): o município vem só em código. */
function parteDps(no: NoXml | null, papel: string): ParteLida {
  return {
    papel,
    documento: documento(no),
    nome: texto(no, 'xNome'),
    municipio: null,
    uf: ufDoMunicipio(texto(no, 'end/endNac/cMun')),
  };
}

/**
 * CSLL, PIS e COFINS retidos. Com `tpRetPisCofins` 1, `vPis` e `vCofins` são a
 * retenção e somam ao `vRetCSLL`; nos demais, o `vRetCSLL` já é o total (NT 008).
 */
export function contribuicoesRetidas(tribFed: NoXml | null): number | null {
  const csll = numero(tribFed, 'vRetCSLL');
  if (texto(tribFed, 'piscofins/tpRetPisCofins') !== '1') return csll;
  return (
    (csll ?? 0) +
    n0(tribFed, 'piscofins/vPis') +
    n0(tribFed, 'piscofins/vCofins')
  );
}

export function lerServico(inf: NoXml): NfseServico {
  const d = dps(inf);
  const serv = filho(d, 'serv');
  const declarado = filho(d, 'valores');
  const apurado = filho(inf, 'valores');
  const federal = filho(filho(declarado, 'trib'), 'tribFed');
  const tpRet = texto(declarado, 'trib/tribMun/tpRetISSQN');
  return {
    descricao: texto(serv, 'cServ/xDescServ'),
    codigoNacional: texto(serv, 'cServ/cTribNac'),
    descricaoNacional: texto(inf, 'xTribNac'),
    codigoMunicipal: texto(serv, 'cServ/cTribMun'),
    codigoNbs: texto(serv, 'cServ/cNBS'),
    competencia: dia(texto(d, 'dCompet')),
    municipioEmissor: texto(inf, 'xLocEmi'),
    municipioPrestacao: texto(inf, 'xLocPrestacao'),
    municipioIncidencia: texto(inf, 'xLocIncid'),
    valorServico: n0(declarado, 'vServPrest/vServ'),
    descontoIncondicionado: n0(declarado, 'vDescCondIncond/vDescIncond'),
    descontoCondicionado: n0(declarado, 'vDescCondIncond/vDescCond'),
    baseIss: n0(apurado, 'vBC'),
    aliquotaIss: n0(apurado, 'pAliqAplic'),
    valorIss: n0(apurado, 'vISSQN'),
    issRetidoPor:
      tpRet === '2' ? 'tomador' : tpRet === '3' ? 'intermediario' : null,
    retencaoInss: n0(federal, 'vRetCP'),
    retencaoIrrf: n0(federal, 'vRetIRRF'),
    retencaoContribuicoes: contribuicoesRetidas(federal) ?? 0,
    totalRetido: n0(apurado, 'vTotalRet'),
    valorLiquido: n0(apurado, 'vLiq'),
  };
}

export function lerNfse(inf: NoXml): DocumentoLido {
  const chave = (inf.atributos.Id ?? '').replace(/^NFS/, '');
  if (!CHAVE_NFSE.test(chave)) {
    throw new NfeXmlInvalidoError(
      'NFS-e sem chave de acesso válida (50 posições no atributo Id).',
    );
  }
  const d = dps(inf);
  if (!d) throw new NfeXmlInvalidoError('NFS-e sem a DPS.');
  const { no: prestador, ehEmitente } = noPrestador(inf);
  const s = lerServico(inf);
  const total = s.valorServico - s.descontoIncondicionado;
  const tomador = parteDps(filho(d, 'toma'), 'tomador');
  const intermediario = filho(d, 'interm');
  const emitente: ParteLida = ehEmitente
    ? {
        papel: 'prestador',
        documento: documento(prestador),
        nome: texto(prestador, 'xNome'),
        municipio: null,
        uf: texto(prestador, 'enderNac/UF'),
      }
    : parteDps(prestador, 'prestador');
  const pedido = texto(d, 'serv/infoCompl/xPed');

  return {
    chave,
    modelo: 'NFSE',
    numero: texto(inf, 'nNFSe'),
    // A série é da DPS, não da nota; no ERP a da NFS-e é livre.
    serie: null,
    dtEmissao: dia(texto(inf, 'dhProc')) ?? dia(texto(d, 'dhEmi')),
    emitente,
    destinatario: tomador,
    naturezaOperacao: s.descricaoNacional,
    tipoNf: null,
    cfop: null,
    valorTotal: total,
    valorProdutos: s.valorServico,
    valorDesconto: s.descontoIncondicionado,
    valorFrete: 0,
    valorIcms: 0,
    valorIcmsSt: 0,
    valorIpi: 0,
    protocolo: null,
    // Todo `cStat` do leiaute (100, 102, 103, 107) é nota gerada; o
    // cancelamento vem num evento à parte.
    situacaoSefaz: 'autorizada',
    itens: [
      {
        numeroItem: 1,
        codigo: s.codigoNacional,
        descricao: s.descricao,
        ean: null,
        ncm: null,
        cfop: null,
        cst: null,
        unidade: null,
        quantidade: 1,
        valorUnitario: s.valorServico,
        valorTotal: s.valorServico,
        valorDesconto: s.descontoIncondicionado,
        baseIcms: 0,
        aliquotaIcms: 0,
        valorIcms: 0,
        valorIcmsSt: 0,
        aliquotaIpi: 0,
        valorIpi: 0,
        pedidoNumero: pedido,
        pedidoItem: null,
      },
    ],
    partes: [
      emitente,
      tomador,
      ...(intermediario ? [parteDps(intermediario, 'intermediario')] : []),
    ],
    referenciados: [],
    carga: { pesoKg: null, volumes: null, cubagemM3: null },
    duplicatas: [],
    informacoesComplementares: texto(d, 'serv/infoCompl/xInfComp'),
    servico: s,
  };
}

/** O prestador, para cadastrar o fornecedor. A NFS-e não traz inscrição estadual. */
export function lerPrestador(inf: NoXml): EmitenteCadastro {
  const { no, ehEmitente } = noPrestador(inf);
  const doc = documento(no);
  const nome = texto(no, 'xNome');
  if (!doc || !nome) {
    throw new NfeXmlInvalidoError('XML sem CNPJ/CPF ou nome do prestador.');
  }
  const end = filho(no, ehEmitente ? 'enderNac' : 'end');
  const local = ehEmitente ? end : filho(end, 'endNac');
  const codigoMunicipio = so(texto(local, 'cMun'));
  const lgr = texto(end, 'xLgr');
  const nro = texto(end, 'nro');
  return {
    cnpjCpf: doc,
    tipoPessoa: doc.length === 11 ? 'fisica' : 'juridica',
    razaoSocial: nome,
    nomeFantasia: texto(no, 'xFant'),
    inscricaoEstadual: null,
    endereco: lgr ? (nro ? `${lgr}, ${nro}` : lgr) : null,
    complemento: texto(end, 'xCpl'),
    bairro: texto(end, 'xBairro'),
    codigoMunicipio,
    // O nome só vem do município emissor; vale se o prestador for de lá.
    municipio:
      codigoMunicipio && codigoMunicipio === texto(dps(inf), 'cLocEmi')
        ? texto(inf, 'xLocEmi')
        : null,
    uf: texto(local, 'UF') ?? ufDoMunicipio(codigoMunicipio),
    cep: so(texto(local, 'CEP')),
    telefone: so(texto(no, 'fone')),
    email: texto(no, 'email'),
  };
}

const EVENTO_SUBSTITUICAO = 'e105102';
/** Cancelamento, por substituição, deferido por análise fiscal e por ofício. */
const EVENTOS_CANCELAMENTO = [
  'e101101',
  EVENTO_SUBSTITUICAO,
  'e105104',
  'e305101',
];

/** A chave da NFS-e que o evento cancela; null = outro evento (manifestação, bloqueio). */
export function canceladaNfse(
  conteudo: string,
): { chave: string; situacao: 'cancelada' | 'substituida' } | null {
  const pedido = buscar(lerXml(conteudo), 'infPedReg');
  if (!pedido) return null;
  const chave = texto(pedido, 'chNFSe');
  if (
    !chave ||
    !CHAVE_NFSE.test(chave) ||
    !EVENTOS_CANCELAMENTO.some((e) => filho(pedido, e))
  ) {
    return null;
  }
  return {
    chave,
    situacao: filho(pedido, EVENTO_SUBSTITUICAO) ? 'substituida' : 'cancelada',
  };
}
