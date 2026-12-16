/**
 * A NF-e ou o CT-e recebido no formato da fila `GET /integracao/documentos-recebidos/
 * pendentes`: o ERP grava o pré-documento de entrada (SDS/SDT) sem precisar
 * abrir o XML. O que depende do cadastro do ERP — fornecedor, nosso produto,
 * conversão de unidade, pedido de compra — é resolvido lá.
 */
import {
  DocumentoXmlInvalidoError,
  lerDocumentoFiscal,
  type DocumentoLido,
} from './documento-xml';
import {
  buscar,
  filhos,
  lerXml,
  numero,
  texto,
  type NoXml,
} from '../notas-saida/nfe-xml';

/** O documento existe, mas não vira pré-documento de entrada; a mensagem é para a tela. */
export class DocumentoNaoVaiAoErpError extends Error {}

const n0 = (no: NoXml | null, caminho: string) => numero(no, caminho) ?? 0;
const so = (v: string | null) => (v ? v.replace(/\D/g, '') || null : null);

/**
 * Sem acento, sem quebra de linha e só ASCII: o ERP grava em CP-1252 e a
 * conversão do UTF-8 do JSON não é garantida em todo ambiente dele.
 */
export function textoErp(v: string | null): string | null {
  if (!v) return null;
  const limpo = v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ºª°]/g, '.')
    .replace(/[^\x20-\x7e]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo || null;
}

/** finNFe → tipo da nota no ERP: normal, complemento e devolução. */
const TIPO: Record<string, 'N' | 'C' | 'D'> = { '1': 'N', '2': 'C', '4': 'D' };

/** modFrete → tipo do frete (0 emitente = CIF, 1 destinatário = FOB, 2 terceiros, 3 e 4 próprio, 9 sem frete). */
const FRETE: Record<string, string | undefined> = {
  '0': 'C',
  '1': 'F',
  '2': 'T',
  '3': 'R',
  '4': 'D',
  '9': 'S',
};

/**
 * Código do único item do CT-e. É por ele que o ERP acha o nosso produto de
 * frete, na amarração da transportadora (a mesma dos produtos da NF-e): sem
 * amarração o documento entra com ocorrência, e escolher o produto no
 * importador grava a amarração para os próximos.
 */
export const CODIGO_FRETE = 'FRETE';

/**
 * O CT-e como pré-documento de entrada: um item, o valor da prestação, como
 * na rotina de importação do ERP. O `modelo` diz ao ERP que é CT-e.
 */
function montarCte(conteudo: string, lido: DocumentoLido): DocumentoErp {
  if (lido.modelo !== '57') {
    throw new DocumentoNaoVaiAoErpError(
      'O CT-e OS não é enviado ao ERP; só o CT-e de carga.',
    );
  }
  const inf = buscar(lerXml(conteudo), 'infCte');
  if (!inf) throw new DocumentoXmlInvalidoError('XML sem infCte.');
  if (texto(inf, 'ide/tpCTe') === '2') {
    throw new DocumentoNaoVaiAoErpError('CT-e de anulação não é enviado.');
  }
  if (!(lido.valorTotal > 0)) {
    throw new DocumentoNaoVaiAoErpError('O CT-e não tem valor de prestação.');
  }
  return {
    chave: lido.chave,
    modelo: lido.modelo,
    versao: inf.atributos.versao ?? null,
    tipo: 'N',
    numero: lido.numero,
    serie: lido.serie,
    dtEmissao: lido.dtEmissao,
    emitenteDocumento: lido.emitente.documento,
    emitenteNome: textoErp(lido.emitente.nome),
    emitenteFantasia: textoErp(texto(inf, 'emit/xFant')),
    emitenteUf: lido.emitente.uf,
    destinatarioDocumento: lido.destinatario.documento,
    naturezaOperacao: textoErp(lido.naturezaOperacao),
    valorProdutos: lido.valorTotal,
    valorFrete: 0,
    valorSeguro: 0,
    valorDespesa: 0,
    valorDesconto: 0,
    valorTotal: lido.valorTotal,
    tipoFrete: null,
    transportadorDocumento: null,
    placa: null,
    pesoLiquido: 0,
    pesoBruto: 0,
    volumes: [],
    observacao: lido.referenciados.length
      ? `Documentos originarios: ${lido.referenciados.join(' , ')}`
      : textoErp(lido.informacoesComplementares),
    itens: [
      {
        numeroItem: 1,
        codigo: CODIGO_FRETE,
        descricao: 'Frete',
        ncm: null,
        cfop: lido.cfop,
        unidade: null,
        quantidade: 1,
        valorUnitario: lido.valorTotal,
        valorTotal: lido.valorTotal,
        valorDesconto: 0,
        valorFrete: 0,
        valorSeguro: 0,
        valorDespesa: 0,
        pedidoNumero: null,
        pedidoItem: null,
      },
    ],
  };
}

export function montarDocumentoErp(conteudo: string): DocumentoErp {
  const lido = lerDocumentoFiscal(conteudo);
  if (lido.modelo === 'NFSE') {
    throw new DocumentoNaoVaiAoErpError(
      'A NFS-e ainda não é enviada pela Central: lance no ERP, e ela passa a lançada aqui.',
    );
  }
  return lido.modelo === '55'
    ? montarNfe(conteudo, lido)
    : montarCte(conteudo, lido);
}

function montarNfe(conteudo: string, lido: DocumentoLido) {
  const inf = buscar(lerXml(conteudo), 'infNFe');
  if (!inf) throw new DocumentoXmlInvalidoError('XML sem infNFe.');
  const tipo = TIPO[texto(inf, 'ide/finNFe') ?? ''];
  if (!tipo) {
    throw new DocumentoNaoVaiAoErpError(
      'Só NF-e normal, complementar ou de devolução é enviada ao ERP (finalidade da nota).',
    );
  }
  if (lido.tipoNf === '0') {
    throw new DocumentoNaoVaiAoErpError(
      'É uma nota de entrada do próprio emitente (tipo 0), não uma saída para a empresa.',
    );
  }
  if (!lido.itens.length) {
    throw new DocumentoNaoVaiAoErpError('O XML não tem itens.');
  }

  const total = buscar(inf, 'ICMSTot');
  const transp = filhos(inf, 'transp')[0] ?? null;
  const volumes = filhos(transp, 'vol');
  const dets = filhos(inf, 'det');

  const itens = lido.itens.map((i, idx) => {
    const prod = filhos(dets[idx], 'prod')[0] ?? null;
    // Complemento de ICMS-ST vem com preço zero: vale o ST do item, como na
    // rotina de importação do ERP.
    const usaSt = tipo === 'C' && i.valorTotal === 0;
    return {
      numeroItem: i.numeroItem,
      codigo: textoErp(i.codigo),
      descricao: textoErp(i.descricao),
      ncm: i.ncm,
      cfop: i.cfop,
      unidade: textoErp(i.unidade),
      quantidade: i.quantidade,
      valorUnitario:
        tipo === 'C' && i.valorUnitario === 0 ? i.valorIcmsSt : i.valorUnitario,
      valorTotal: usaSt ? i.valorIcmsSt : i.valorTotal,
      valorDesconto: i.valorDesconto,
      valorFrete: n0(prod, 'vFrete'),
      valorSeguro: n0(prod, 'vSeg'),
      valorDespesa: n0(prod, 'vOutro'),
      pedidoNumero: textoErp(i.pedidoNumero),
      pedidoItem: textoErp(i.pedidoItem),
    };
  });

  const valorSt = itens.reduce(
    (s, i, idx) => s + (lido.itens[idx].valorTotal === 0 ? i.valorTotal : 0),
    0,
  );

  return {
    chave: lido.chave,
    modelo: lido.modelo,
    versao: inf.atributos.versao ?? null,
    tipo,
    numero: lido.numero,
    serie: lido.serie,
    dtEmissao: lido.dtEmissao,
    emitenteDocumento: lido.emitente.documento,
    emitenteNome: textoErp(lido.emitente.nome),
    emitenteFantasia: textoErp(texto(inf, 'emit/xFant')),
    emitenteUf: lido.emitente.uf,
    destinatarioDocumento: lido.destinatario.documento,
    naturezaOperacao: textoErp(lido.naturezaOperacao),
    valorProdutos:
      Math.round((lido.valorProdutos + (tipo === 'C' ? valorSt : 0)) * 100) /
      100,
    valorFrete: lido.valorFrete,
    valorSeguro: n0(total, 'vSeg'),
    valorDespesa: n0(total, 'vOutro'),
    valorDesconto: lido.valorDesconto,
    valorTotal: lido.valorTotal,
    tipoFrete: FRETE[texto(transp, 'modFrete') ?? ''] ?? null,
    transportadorDocumento: so(
      texto(transp, 'transporta/CNPJ') ?? texto(transp, 'transporta/CPF'),
    ),
    placa: textoErp(texto(transp, 'veicTransp/placa')),
    pesoLiquido: volumes.reduce((s, v) => s + n0(v, 'pesoL'), 0),
    pesoBruto: volumes.reduce((s, v) => s + n0(v, 'pesoB'), 0),
    // O ERP tem quatro pares de espécie/volume.
    volumes: volumes.slice(0, 4).map((v) => ({
      especie: textoErp(texto(v, 'esp')),
      quantidade: n0(v, 'qVol'),
    })),
    observacao: textoErp(lido.informacoesComplementares),
    itens,
  };
}
export type DocumentoErp = ReturnType<typeof montarNfe>;

/** Os bytes do arquivo como o prólogo declara — o ERP grava em disco sem mexer. */
export function xmlParaArquivo(conteudo: string): Buffer {
  const latin =
    /^[^>]*encoding\s*=\s*["'](iso-8859-1|latin1|windows-1252)["']/i.test(
      conteudo.slice(0, 200),
    );
  return Buffer.from(conteudo, latin ? 'latin1' : 'utf8');
}
