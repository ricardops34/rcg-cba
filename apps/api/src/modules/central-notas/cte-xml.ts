import {
  buscar,
  filhos,
  lerXml,
  numero,
  texto,
  type NoXml,
} from '../notas-saida/nfe-xml';
import { DocumentoXmlInvalidoError } from './documento-xml';

/** Uma parte do CT-e com o endereço, como o DACTE imprime. */
export type CteParte = {
  documento: string | null;
  inscricaoEstadual: string | null;
  nome: string | null;
  endereco: string;
  bairro: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  fone: string | null;
};

/** O que o DACTE imprime, lido do XML sem recalcular nada. */
export type CteDados = {
  chave: string;
  numero: string | null;
  serie: string | null;
  modal: string | null;
  tipoCte: string | null;
  tipoServico: string | null;
  globalizado: boolean;
  emissao: string | null;
  cfop: string | null;
  naturezaOperacao: string | null;
  inicio: string;
  fim: string;
  homologacao: boolean;
  protocolo: string | null;
  dataProtocolo: string | null;
  cancelado: boolean;
  qrCode: string | null;
  emitente: CteParte;
  remetente: CteParte | null;
  destinatario: CteParte | null;
  expedidor: CteParte | null;
  recebedor: CteParte | null;
  tomador: CteParte | null;
  suframa: string | null;
  produtoPredominante: string | null;
  outrasCaracteristicas: string | null;
  valorCarga: number | null;
  medidas: { tipo: string; quantidade: number; unidade: string }[];
  componentes: { nome: string; valor: number }[];
  valorTotal: number;
  valorReceber: number;
  icms: {
    situacao: string | null;
    base: number | null;
    aliquota: number | null;
    valor: number | null;
    reducao: number | null;
    st: number | null;
  };
  /** Documentos originários: NF-e pela chave, nota de papel ou outro. */
  documentos: { tipo: string; identificacao: string; numero: string }[];
  observacoes: string;
  rntrc: string | null;
  informacoesFisco: string | null;
};

const UNIDADE: Record<string, string> = {
  '00': 'M3',
  '01': 'KG',
  '02': 'TON',
  '03': 'UNIDADE',
  '04': 'LITROS',
  '05': 'MMBTU',
};

/** Descrição do CST como no leiaute do CT-e; o Simples vem em `ICMSSN`. */
const CST: Record<string, string> = {
  '00': '00 - TRIBUTAÇÃO NORMAL ICMS',
  '20': '20 - TRIBUTAÇÃO COM REDUÇÃO DE BC DO ICMS',
  '40': '40 - ICMS ISENÇÃO',
  '41': '41 - ICMS NÃO TRIBUTADA',
  '51': '51 - ICMS DIFERIDO',
  '60': '60 - ICMS COBRADO POR SUBSTITUIÇÃO TRIBUTÁRIA',
  '90': '90 - ICMS OUTROS',
};

function lerParte(no: NoXml | null, tagEndereco: string): CteParte | null {
  if (!no) return null;
  const end = filhos(no, tagEndereco)[0] ?? null;
  return {
    documento: texto(no, 'CNPJ') ?? texto(no, 'CPF'),
    inscricaoEstadual: texto(no, 'IE'),
    nome: texto(no, 'xNome'),
    endereco: [texto(end, 'xLgr'), texto(end, 'nro'), texto(end, 'xCpl')]
      .filter(Boolean)
      .join(', '),
    bairro: texto(end, 'xBairro'),
    municipio: texto(end, 'xMun'),
    uf: texto(end, 'UF'),
    cep: texto(end, 'CEP'),
    fone: texto(no, 'fone') ?? texto(end, 'fone'),
  };
}

const local = (municipio: string | null, uf: string | null) =>
  [municipio, uf].filter(Boolean).join(' - ');

function lerDocumentos(infCte: NoXml): CteDados['documentos'] {
  const norm = filhos(infCte, 'infCTeNorm')[0] ?? null;
  const inf = filhos(norm, 'infDoc')[0] ?? null;
  return [
    ...filhos(inf, 'infNFe').map((n) => {
      const chave = texto(n, 'chave') ?? '';
      return {
        tipo: 'NF-E',
        identificacao: chave,
        numero: chave ? `${chave.slice(22, 25)}/${chave.slice(25, 34)}` : '',
      };
    }),
    ...filhos(inf, 'infNF').map((n) => ({
      tipo: 'NF',
      identificacao: '',
      numero: [texto(n, 'serie'), texto(n, 'nDoc')].filter(Boolean).join('/'),
    })),
    ...filhos(inf, 'infOutros').map((n) => ({
      tipo: texto(n, 'descOutros') ?? 'OUTROS',
      identificacao: '',
      numero: texto(n, 'nDoc') ?? '',
    })),
  ];
}

/** Lê o CT-e de carga (57) para o DACTE. */
export function extrairCte(conteudo: string): CteDados {
  const raiz = lerXml(conteudo);
  const infCte = buscar(raiz, 'infCte');
  const ide = filhos(infCte, 'ide')[0] ?? null;
  const chave = (infCte?.atributos.Id ?? '').replace(/\D/g, '');
  if (!infCte || !ide || chave.length !== 44) {
    throw new DocumentoXmlInvalidoError('O arquivo não é um CT-e.');
  }
  if (texto(ide, 'mod') === '67') {
    throw new DocumentoXmlInvalidoError(
      'O CT-e OS tem outro leiaute de impressão, que a plataforma não gera.',
    );
  }
  const infProt = buscar(raiz, 'infProt');
  const filho = (nome: string) => filhos(infCte, nome)[0] ?? null;
  const remetente = lerParte(filho('rem'), 'enderReme');
  const expedidor = lerParte(filho('exped'), 'enderExped');
  const recebedor = lerParte(filho('receb'), 'enderReceb');
  const destinatario = lerParte(filho('dest'), 'enderDest');
  const toma4 = filhos(ide, 'toma4')[0];
  const papel = texto(filhos(ide, 'toma3')[0] ?? null, 'toma');
  const tomador = toma4
    ? lerParte(toma4, 'enderToma')
    : ({ '0': remetente, '1': expedidor, '2': recebedor, '3': destinatario }[
        papel ?? ''
      ] ?? null);

  const norm = filho('infCTeNorm');
  const carga = filhos(norm, 'infCarga')[0] ?? null;
  const vPrest = filho('vPrest');
  const grupoIcms = filhos(filho('imp'), 'ICMS')[0]?.filhos[0] ?? null;
  const cst = texto(grupoIcms, 'CST');
  const compl = filho('compl');
  const obsCont = filhos(compl, 'ObsCont')
    .map((o) =>
      [o.atributos.xCampo, texto(o, 'xTexto')].filter(Boolean).join(': '),
    )
    .filter(Boolean);
  const n = (caminho: string) => numero(grupoIcms, caminho);

  return {
    chave,
    numero: texto(ide, 'nCT'),
    serie: texto(ide, 'serie'),
    modal: texto(ide, 'modal'),
    tipoCte: texto(ide, 'tpCTe'),
    tipoServico: texto(ide, 'tpServ'),
    globalizado: texto(ide, 'indGlobalizado') === '1',
    emissao: texto(ide, 'dhEmi'),
    cfop: texto(ide, 'CFOP'),
    naturezaOperacao: texto(ide, 'natOp'),
    inicio: local(texto(ide, 'xMunIni'), texto(ide, 'UFIni')),
    fim: local(texto(ide, 'xMunFim'), texto(ide, 'UFFim')),
    homologacao: texto(ide, 'tpAmb') === '2',
    protocolo: texto(infProt, 'nProt'),
    dataProtocolo: texto(infProt, 'dhRecbto'),
    cancelado: false,
    qrCode: texto(buscar(raiz, 'infCTeSupl'), 'qrCodCTe'),
    emitente: lerParte(filho('emit'), 'enderEmit')!,
    remetente,
    destinatario,
    expedidor,
    recebedor,
    tomador,
    suframa: texto(filho('dest'), 'ISUF'),
    produtoPredominante: texto(carga, 'proPred'),
    outrasCaracteristicas: texto(carga, 'xOutCat'),
    valorCarga: numero(carga, 'vCarga'),
    medidas: filhos(carga, 'infQ').map((q) => ({
      tipo: texto(q, 'tpMed') ?? '',
      quantidade: numero(q, 'qCarga') ?? 0,
      unidade: UNIDADE[texto(q, 'cUnid') ?? ''] ?? '',
    })),
    componentes: filhos(vPrest, 'Comp').map((c) => ({
      nome: texto(c, 'xNome') ?? '',
      valor: numero(c, 'vComp') ?? 0,
    })),
    valorTotal: numero(vPrest, 'vTPrest') ?? 0,
    valorReceber: numero(vPrest, 'vRec') ?? 0,
    icms: {
      situacao:
        grupoIcms?.nome === 'ICMSSN'
          ? 'SIMPLES NACIONAL'
          : cst
            ? (CST[cst] ?? cst)
            : null,
      base: n('vBC') ?? n('vBCOutraUF') ?? n('vBCSTRet'),
      aliquota: n('pICMS') ?? n('pICMSOutraUF') ?? n('pICMSSTRet'),
      valor: n('vICMS') ?? n('vICMSOutraUF'),
      reducao: n('pRedBC') ?? n('pRedBCOutraUF'),
      st: n('vICMSSTRet'),
    },
    documentos: lerDocumentos(infCte),
    observacoes: [texto(compl, 'xObs'), ...obsCont].filter(Boolean).join('\n'),
    rntrc: texto(buscar(norm, 'rodo'), 'RNTRC'),
    informacoesFisco: texto(filho('imp'), 'infAdFisco'),
  };
}
