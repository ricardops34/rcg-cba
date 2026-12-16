/**
 * Leitura do XML de um documento recebido pela Central de Notas — NF-e (55),
 * CT-e (57), CT-e OS (67) e NFS-e do padrão nacional (`nfse-xml`).
 *
 * Usa o mesmo parser do DANFE (`notas-saida/nfe-xml`), que descarta DOCTYPE,
 * entidades e instruções de processamento — o XML vem de fora (upload,
 * fornecedor), e sem resolução de entidade não há XXE.
 *
 * Aqui só se lê o que a Central guarda e mostra; o DANFE continua com o
 * leitor dele.
 */
import type { NfseServico } from '@plataforma/contracts';
import {
  NFE_XML_MAX_BYTES,
  NfeXmlInvalidoError,
  buscar,
  filhos,
  lerXml,
  numero,
  texto,
  type NoXml,
} from '../notas-saida/nfe-xml';
import { lerNfse, lerPrestador } from './nfse-xml';

export { NFE_XML_MAX_BYTES as DOCUMENTO_XML_MAX_BYTES };
export class DocumentoXmlInvalidoError extends NfeXmlInvalidoError {}

/** A NFS-e não tem código de modelo: vale o nome. */
export type ModeloDocumento = '55' | '57' | '67' | 'NFSE';
/** `substituida` só existe na NFS-e: cancelada porque outra nota tomou o lugar. */
export type SituacaoSefaz =
  'autorizada' | 'cancelada' | 'substituida' | 'denegada';

export type ParteLida = {
  papel: string;
  documento: string | null;
  nome: string | null;
  municipio: string | null;
  uf: string | null;
};

export type ItemLido = {
  numeroItem: number;
  codigo: string | null;
  descricao: string | null;
  ean: string | null;
  ncm: string | null;
  cfop: string | null;
  cst: string | null;
  unidade: string | null;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
  valorDesconto: number;
  baseIcms: number;
  aliquotaIcms: number;
  valorIcms: number;
  valorIcmsSt: number;
  aliquotaIpi: number;
  valorIpi: number;
  pedidoNumero: string | null;
  pedidoItem: string | null;
};

export type CargaLida = {
  pesoKg: number | null;
  volumes: number | null;
  cubagemM3: number | null;
};

export type DocumentoLido = {
  chave: string;
  modelo: ModeloDocumento;
  numero: string | null;
  serie: string | null;
  /** AAAA-MM-DD, da data/hora de emissão. */
  dtEmissao: string | null;
  emitente: ParteLida;
  /** NF-e: o destinatário. CT-e: o tomador do serviço. */
  destinatario: ParteLida;
  naturezaOperacao: string | null;
  tipoNf: string | null;
  cfop: string | null;
  valorTotal: number;
  valorProdutos: number;
  valorDesconto: number;
  valorFrete: number;
  valorIcms: number;
  valorIcmsSt: number;
  valorIpi: number;
  protocolo: string | null;
  situacaoSefaz: SituacaoSefaz | null;
  itens: ItemLido[];
  /** CT-e: todas as partes, para o detalhe. */
  partes: ParteLida[];
  /** CT-e: chaves das NF-e transportadas. */
  referenciados: string[];
  /** CT-e: o que o transportador declarou da carga. */
  carga: CargaLida;
  duplicatas: {
    numero: string | null;
    vencimento: string | null;
    valor: number;
  }[];
  informacoesComplementares: string | null;
  /** NF-e: quem traz a mercadoria (grupo `transp`). */
  transporte?: {
    modalidadeFrete: string | null;
    transportadoraNome: string | null;
    transportadoraDocumento: string | null;
  };
  /** NFS-e: o serviço, o ISS e as retenções. */
  servico?: NfseServico;
};

const so = (v: string | null) => (v ? v.replace(/\D/g, '') || null : null);
const n0 = (no: NoXml | null, caminho: string) => numero(no, caminho) ?? 0;
const dia = (v: string | null) =>
  v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;

/**
 * Status do protocolo/evento: 100/150 autorizado; 101/135/151/155 cancelado;
 * 110/205/301/302/303 denegado. Sem protocolo = null (o XML pode ter vindo
 * só assinado).
 */
function situacaoPorStatus(cStat: string | null): SituacaoSefaz | null {
  if (!cStat) return null;
  if (['100', '150'].includes(cStat)) return 'autorizada';
  if (['101', '135', '151', '155'].includes(cStat)) return 'cancelada';
  if (['110', '205', '301', '302', '303'].includes(cStat)) return 'denegada';
  return null;
}

function parte(
  no: NoXml | null,
  papel: string,
  tagEndereco: string,
): ParteLida {
  const end = buscar(no, tagEndereco);
  return {
    papel,
    documento: so(texto(no, 'CNPJ') ?? texto(no, 'CPF')),
    nome: texto(no, 'xNome'),
    municipio: texto(end, 'xMun'),
    uf: texto(end, 'UF'),
  };
}

function chaveDoId(no: NoXml, prefixo: string): string {
  const chave = (no.atributos.Id ?? '').replace(prefixo, '').replace(/\D/g, '');
  if (chave.length !== 44) {
    throw new DocumentoXmlInvalidoError(
      'XML sem chave de acesso válida (44 dígitos no atributo Id).',
    );
  }
  return chave;
}

/** EAN do item: o comercial, senão o tributável; "SEM GTIN" não conta. */
function ean(prod: NoXml | null): string | null {
  for (const tag of ['cEAN', 'cEANTrib']) {
    const v = texto(prod, tag);
    if (v && /^\d{8,14}$/.test(v.trim())) return v.trim();
  }
  return null;
}

function lerNfe(raiz: NoXml, infNFe: NoXml): DocumentoLido {
  const chave = chaveDoId(infNFe, 'NFe');
  const ide = buscar(infNFe, 'ide');
  const total = buscar(infNFe, 'ICMSTot');
  const infProt = buscar(raiz, 'infProt');

  const itens = filhos(infNFe, 'det').map((det, i): ItemLido => {
    const prod = buscar(det, 'prod');
    // O grupo do ICMS varia com a tributação (ICMS00, ICMS10, ICMSSN102...).
    const icms = buscar(det, 'ICMS')?.filhos[0] ?? null;
    const ipi = buscar(det, 'IPITrib');
    const cst =
      (texto(icms, 'orig') ?? '') +
      (texto(icms, 'CST') ?? texto(icms, 'CSOSN') ?? '');
    return {
      numeroItem: Number(det.atributos.nItem) || i + 1,
      codigo: texto(prod, 'cProd'),
      descricao: texto(prod, 'xProd'),
      ean: ean(prod),
      ncm: texto(prod, 'NCM'),
      cfop: texto(prod, 'CFOP'),
      cst: cst || null,
      unidade: texto(prod, 'uCom'),
      quantidade: n0(prod, 'qCom'),
      valorUnitario: n0(prod, 'vUnCom'),
      valorTotal: n0(prod, 'vProd'),
      valorDesconto: n0(prod, 'vDesc'),
      baseIcms: n0(icms, 'vBC'),
      aliquotaIcms: n0(icms, 'pICMS'),
      valorIcms: n0(icms, 'vICMS'),
      valorIcmsSt: n0(icms, 'vICMSST'),
      aliquotaIpi: n0(ipi, 'pIPI'),
      valorIpi: n0(ipi, 'vIPI'),
      pedidoNumero: texto(prod, 'xPed'),
      pedidoItem: texto(prod, 'nItemPed'),
    };
  });

  if (texto(ide, 'mod') === '65') {
    throw new DocumentoXmlInvalidoError(
      'NFC-e (modelo 65) é cupom ao consumidor, não documento de entrada.',
    );
  }

  const transp = buscar(infNFe, 'transp');
  return {
    chave,
    modelo: '55',
    numero: texto(ide, 'nNF'),
    serie: texto(ide, 'serie'),
    dtEmissao: dia(texto(ide, 'dhEmi') ?? texto(ide, 'dEmi')),
    emitente: parte(buscar(infNFe, 'emit'), 'emitente', 'enderEmit'),
    destinatario: parte(buscar(infNFe, 'dest'), 'destinatario', 'enderDest'),
    naturezaOperacao: texto(ide, 'natOp'),
    tipoNf: texto(ide, 'tpNF'),
    cfop: itens[0]?.cfop ?? null,
    valorTotal: n0(total, 'vNF'),
    valorProdutos: n0(total, 'vProd'),
    valorDesconto: n0(total, 'vDesc'),
    valorFrete: n0(total, 'vFrete'),
    valorIcms: n0(total, 'vICMS'),
    valorIcmsSt: n0(total, 'vST'),
    valorIpi: n0(total, 'vIPI'),
    protocolo: texto(infProt, 'nProt'),
    situacaoSefaz: situacaoPorStatus(texto(infProt, 'cStat')),
    itens,
    partes: [],
    referenciados: [],
    carga: cargaDoCte(null),
    duplicatas: filhos(buscar(infNFe, 'cobr'), 'dup').map((d) => ({
      numero: texto(d, 'nDup'),
      vencimento: dia(texto(d, 'dVenc')),
      valor: n0(d, 'vDup'),
    })),
    informacoesComplementares: texto(buscar(infNFe, 'infAdic'), 'infCpl'),
    transporte: {
      modalidadeFrete: texto(transp, 'modFrete'),
      transportadoraNome: texto(transp, 'transporta/xNome'),
      transportadoraDocumento:
        texto(transp, 'transporta/CNPJ') ?? texto(transp, 'transporta/CPF'),
    },
  };
}

/**
 * Tomador do CT-e. No 57, `ide/toma3/toma` diz qual parte é (0 remetente,
 * 1 expedidor, 2 recebedor, 3 destinatário) e `ide/toma4` traz um terceiro;
 * no 67 (CT-e OS) o grupo `toma` é filho direto de `infCte`.
 */
function tomador(
  infCte: NoXml,
  ide: NoXml | null,
  partes: ParteLida[],
): ParteLida {
  const toma4 = buscar(ide, 'toma4');
  if (toma4) return parte(toma4, 'tomador', 'enderToma');
  const tomaOs = filhos(infCte, 'toma')[0];
  if (tomaOs) return parte(tomaOs, 'tomador', 'enderToma');
  const codigo = texto(buscar(ide, 'toma3'), 'toma');
  const papel = {
    '0': 'remetente',
    '1': 'expedidor',
    '2': 'recebedor',
    '3': 'destinatario',
  }[codigo ?? ''];
  const achada = partes.find((p) => p.papel === papel);
  return achada
    ? { ...achada, papel: 'tomador' }
    : {
        papel: 'tomador',
        documento: null,
        nome: null,
        municipio: null,
        uf: null,
      };
}

const medidasDoCte = (infCarga: NoXml | null) =>
  filhos(infCarga, 'infQ')
    .map((q) => ({
      unidade: texto(q, 'cUnid'),
      tipo: (texto(q, 'tpMed') ?? '').toUpperCase(),
      quantidade: n0(q, 'qCarga'),
    }))
    .filter((m) => m.quantidade > 0);

/** Os pesos em kg, do mais confiável ao menos. `cobranca`: não é o da balança. */
const pesosDoCte = (medidas: ReturnType<typeof medidasDoCte>) =>
  medidas
    .filter((m) => m.unidade === '01' || m.unidade === '02')
    .map((m) => {
      const ordem = /CUB/.test(m.tipo)
        ? 3
        : /BASE|TAXA|CALC/.test(m.tipo)
          ? 2
          : /BRUTO|REAL|AFERIDO/.test(m.tipo)
            ? 0
            : 1;
      return {
        kg: m.quantidade * (m.unidade === '02' ? 1000 : 1),
        ordem,
        cobranca: ordem >= 2,
      };
    })
    .sort((a, b) => a.ordem - b.ordem);

/**
 * O peso da balança de um CT-e, em kg; null se ele só declara o cubado ou a
 * base de cálculo, que servem para cobrar e não dizem quanto a carga pesa.
 */
export function pesoRealDoCte(conteudo: string): number | null {
  const infCte = buscar(lerXml(conteudo), 'infCte');
  const peso = pesosDoCte(medidasDoCte(buscar(infCte, 'infCarga')))[0];
  return peso && !peso.cobranca ? peso.kg : null;
}

/**
 * Peso, volumes e cubagem do `infCarga/infQ`. A unidade é código (`cUnid`:
 * 00 M3, 01 KG, 02 TON, 03 unidade), mas o tipo (`tpMed`) é texto livre e o
 * mesmo CT-e traz vários pesos: vale o da balança, nunca o cubado se houver
 * outro, que é só a base de cobrança.
 */
function cargaDoCte(infCarga: NoXml | null): CargaLida {
  const medidas = medidasDoCte(infCarga);
  const peso = pesosDoCte(medidas)[0];
  const unidades = medidas.filter((m) => m.unidade === '03');
  return {
    pesoKg: peso?.kg ?? null,
    volumes:
      (unidades.find((m) => /VOL/.test(m.tipo)) ?? unidades[0])?.quantidade ??
      null,
    cubagemM3: medidas.find((m) => m.unidade === '00')?.quantidade ?? null,
  };
}

function lerCte(raiz: NoXml, infCte: NoXml): DocumentoLido {
  const chave = chaveDoId(infCte, 'CTe');
  const ide = buscar(infCte, 'ide');
  const infProt = buscar(raiz, 'infProt');
  const vPrest = buscar(infCte, 'vPrest');
  const icms = buscar(buscar(infCte, 'imp'), 'ICMS')?.filhos[0] ?? null;

  const partes: ParteLida[] = [
    ['rem', 'remetente', 'enderReme'],
    ['exped', 'expedidor', 'enderExped'],
    ['receb', 'recebedor', 'enderReceb'],
    ['dest', 'destinatario', 'enderDest'],
  ]
    .map(([tag, papel, end]) => {
      const no = filhos(infCte, tag)[0];
      return no ? parte(no, papel, end) : null;
    })
    .filter((p): p is ParteLida => p !== null);
  const toma = tomador(infCte, ide, partes);

  const referenciados = filhos(buscar(infCte, 'infDoc'), 'infNFe')
    .map((n) => so(texto(n, 'chave')))
    .filter((c): c is string => !!c && c.length === 44);

  const valorTotal = n0(vPrest, 'vTPrest');
  return {
    chave,
    modelo: texto(ide, 'mod') === '67' ? '67' : '57',
    numero: texto(ide, 'nCT'),
    serie: texto(ide, 'serie'),
    dtEmissao: dia(texto(ide, 'dhEmi')),
    emitente: parte(buscar(infCte, 'emit'), 'emitente', 'enderEmit'),
    destinatario: toma,
    naturezaOperacao: texto(ide, 'natOp'),
    tipoNf: null,
    cfop: texto(ide, 'CFOP'),
    valorTotal,
    valorProdutos: 0,
    valorDesconto: 0,
    valorFrete: valorTotal,
    valorIcms: n0(icms, 'vICMS'),
    valorIcmsSt: 0,
    valorIpi: 0,
    protocolo: texto(infProt, 'nProt'),
    situacaoSefaz: situacaoPorStatus(texto(infProt, 'cStat')),
    itens: [],
    partes: [...partes, toma],
    referenciados,
    carga: cargaDoCte(buscar(infCte, 'infCarga')),
    duplicatas: [],
    informacoesComplementares: texto(buscar(infCte, 'compl'), 'xObs'),
  };
}

/** Lê NF-e ou CT-e; qualquer outro XML é recusado com o motivo. */
export function lerDocumentoFiscal(conteudo: string): DocumentoLido {
  if (Buffer.byteLength(conteudo, 'utf8') > NFE_XML_MAX_BYTES) {
    throw new DocumentoXmlInvalidoError('XML acima do tamanho aceito (5 MB).');
  }
  const raiz = lerXml(conteudo);
  const infNFSe = buscar(raiz, 'infNFSe');
  if (infNFSe) return lerNfse(infNFSe);
  // CT-e primeiro: ele também tem `infNFe` (infDoc/infNFe, as notas
  // transportadas), e a busca pela NF-e acharia esse elemento.
  const infCte = buscar(raiz, 'infCte');
  if (infCte) return lerCte(raiz, infCte);
  const infNFe = buscar(raiz, 'infNFe');
  if (infNFe) return lerNfe(raiz, infNFe);
  if (buscar(raiz, 'infEvento') || buscar(raiz, 'resNFe')) {
    throw new DocumentoXmlInvalidoError(
      'Evento ou resumo de NF-e: a Central recebe aqui o XML do documento (NF-e ou CT-e).',
    );
  }
  // Leiaute antigo das prefeituras (ABRASF): `InfNfse`, sem chave nacional.
  if (buscar(raiz, 'InfNfse')) {
    throw new DocumentoXmlInvalidoError(
      'NFS-e no leiaute da prefeitura: a Central lê só a do padrão nacional.',
    );
  }
  throw new DocumentoXmlInvalidoError(
    'O arquivo não é uma NF-e, um CT-e nem uma NFS-e.',
  );
}

/** Raiz do CNPJ (8 primeiros dígitos); CPF fica inteiro. */
export function raizDocumento(doc: string | null): string | null {
  if (!doc) return null;
  return doc.length === 14 ? doc.slice(0, 8) : doc;
}

/**
 * O documento é **contra** a empresa? Compara a raiz do CNPJ (decisão de
 * 2026-12-10: o certificado da matriz serve às filiais, e a empresa da
 * plataforma é uma por raiz). NF-e: a empresa é a destinatária, ou a
 * emitente de uma nota de entrada própria (tpNF 0). CT-e: a empresa é a
 * tomadora — quem paga o frete. NFS-e: a empresa é a tomadora do serviço.
 */
export function ehContraEmpresa(
  doc: DocumentoLido,
  cnpjEmpresa: string,
): boolean {
  const raiz = raizDocumento(cnpjEmpresa);
  if (raizDocumento(doc.destinatario.documento) === raiz) return true;
  return (
    doc.modelo === '55' &&
    doc.tipoNf === '0' &&
    raizDocumento(doc.emitente.documento) === raiz
  );
}

/**
 * Papel do frete do CT-e (decisão do usuário, 2026-12-10): NF-e transportada
 * emitida **pela** empresa (CNPJ nas posições 7-20 da chave) = venda; senão,
 * compra. Sem NF-e referenciada, null.
 */
export function papelDoFrete(
  doc: DocumentoLido,
  cnpjEmpresa: string,
): 'compra' | 'venda' | null {
  if (doc.modelo === '55' || doc.referenciados.length === 0) return null;
  const raiz = raizDocumento(cnpjEmpresa);
  return doc.referenciados.some((c) => c.slice(6, 14) === raiz)
    ? 'venda'
    : 'compra';
}

/** O cadastro do emitente lido do XML, para cadastrar o fornecedor (12/12/2026). */
export type EmitenteCadastro = {
  cnpjCpf: string;
  tipoPessoa: 'fisica' | 'juridica';
  razaoSocial: string;
  nomeFantasia: string | null;
  inscricaoEstadual: string | null;
  /** Logradouro e número, como o ERP guarda em A2_END ("RUA X, 123"). */
  endereco: string | null;
  complemento: string | null;
  bairro: string | null;
  /** IBGE, 7 dígitos. */
  codigoMunicipio: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  telefone: string | null;
  email: string | null;
};

/**
 * `emit` + `enderEmit` da NF-e ou do CT-e (as mesmas tags nos dois). IE
 * "ISENTO" fica como veio — é o que o ERP espera no A2_INSCR.
 */
export function lerEmitente(conteudo: string): EmitenteCadastro {
  const raiz = lerXml(conteudo);
  const infNFSe = buscar(raiz, 'infNFSe');
  if (infNFSe) return lerPrestador(infNFSe);
  const inf = buscar(raiz, 'infCte') ?? buscar(raiz, 'infNFe');
  const emit = buscar(inf, 'emit');
  const end = buscar(emit, 'enderEmit');
  const doc = so(texto(emit, 'CNPJ') ?? texto(emit, 'CPF'));
  const nome = texto(emit, 'xNome');
  if (!emit || !doc || !nome) {
    throw new DocumentoXmlInvalidoError(
      'XML sem CNPJ/CPF ou nome do emitente.',
    );
  }
  const lgr = texto(end, 'xLgr');
  const nro = texto(end, 'nro');
  return {
    cnpjCpf: doc,
    tipoPessoa: doc.length === 11 ? 'fisica' : 'juridica',
    razaoSocial: nome,
    nomeFantasia: texto(emit, 'xFant'),
    inscricaoEstadual: texto(emit, 'IE'),
    endereco: lgr ? (nro ? `${lgr}, ${nro}` : lgr) : null,
    complemento: texto(end, 'xCpl'),
    bairro: texto(end, 'xBairro'),
    codigoMunicipio: so(texto(end, 'cMun')),
    municipio: texto(end, 'xMun'),
    uf: texto(end, 'UF'),
    cep: so(texto(end, 'CEP')),
    telefone: so(texto(end, 'fone')),
    email: texto(emit, 'email'),
  };
}
