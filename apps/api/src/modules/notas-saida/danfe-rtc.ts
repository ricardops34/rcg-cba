import { jsPDF } from 'jspdf';
import {
  ALTURA_ADICIONAIS,
  ALTURA_PAGINA,
  type Alinhamento,
  cabecalho,
  campoMultilinha,
  canhoto,
  decimal,
  destinatario,
  documento,
  type DanfePdfOpcoes,
  fatura,
  finalizarDanfe,
  FONTE,
  linhaDeCampos,
  MARGEM,
  type MarcaFolha,
  secao,
  transporte,
  W,
} from './danfe-pdf';
import type { NfeDados, NfeItem } from './nfe-xml';

/**
 * DANFE no leiaute da **NT 2026.010 v1.00** (DANFE Reforma Tributária), para
 * nota emitida a partir de 01/12/2026 — data de implantação em produção da NT.
 * O critério é a data de emissão, por pedido do usuário (01/12/2026): a 2ª via
 * de uma nota anterior sai no leiaute com que foi emitida (`danfe-pdf.ts`).
 *
 * Reproduz o DANFE que o ERP passou a imprimir nesse leiaute (pedido do
 * usuário, 01/12/2026, com o PDF da nota 118650 como modelo), pelo mesmo
 * motivo do leiaute antigo: o cliente recebe pelo WhatsApp o mesmo papel do
 * faturamento. O ERP segue o modelo retrato da NT com estes traços próprios,
 * que aqui se repetem:
 * - a fatura continua na faixa de caixas do leiaute antigo;
 * - os quadros e linhas condicionais (FCP/DIFAL, ICMS monofásico, IBS/CBS
 *   monofásicos, ISSQN) saem sempre, em branco quando o XML não traz o campo;
 * - nos itens, rótulo e valor ligados por pontos ("ICMS.......188,55"), com as
 *   alíquotas uma por linha.
 *
 * Divergências do ERP que **não** se copiam, por serem erro de impressão:
 * ponto decimal em alíquota de ICMS/IPI ("17.00%") e quatro casas no valor do
 * ICMS do item ("32,0500"). Aqui é tudo vírgula, e valor com duas casas.
 *
 * O QR Code (NT, 4.5) fica de fora: a exibição depende de ele existir no XML,
 * e nem o ERP o imprime.
 */

export const INICIO_LEIAUTE_RTC = '2026-12-01';

export const usaLeiauteRtc = (nfe: NfeDados) =>
  (nfe.dataEmissao ?? '').slice(0, 10) >= INICIO_LEIAUTE_RTC;

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

/** Valor de quadro: em branco quando o XML não traz o campo (NT, 4.4). */
const valor = (v: number | null | undefined) => (v == null ? '' : decimal(v));

/** Alíquota: 2 casas para ICMS/IPI, 4 para IBS/CBS (como o XML e o ERP). */
const aliquota = (v: number | null | undefined, casas: 2 | 4) =>
  v == null ? '' : `${decimal(v, casas)}%`;

/** Quantidade (base quantitativa do monofásico): 2 a 4 casas. */
const quantidade = (v: number | null | undefined) =>
  v == null
    ? ''
    : v.toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });

/** "ICMS" + valor → "ICMS.......188,55": rótulo completado com pontos. */
const pontilhado = (rotulo: string, tamanho: number, v: string) =>
  `${rotulo.padEnd(tamanho, '.')}${v}`;

/** CRT (emit/CRT, C21) como o ERP e o modelo da NT o escrevem. */
const REGIME_TRIBUTARIO: Record<string, string> = {
  '1': '1 - SIMPLES NACIONAL',
  '2': '2 - SIMPLES NACIONAL - EXCESSO DE SUBLIMITE DE RECEITA BRUTA',
  '3': '3 - REGIME NORMAL',
  '4': '4 - SIMPLES NACIONAL - MICROEMPREENDEDOR INDIVIDUAL (MEI)',
};

// ---------------------------------------------------------------------------
// Blocos
// ---------------------------------------------------------------------------

/**
 * Inscrições do emitente e a linha que a NT acrescenta (4.2): CRT e a área
 * reservada ao Tipo de Regime de Apuração do IBS e da CBS — sem conteúdo até
 * a NT que define a tag. Larguras e rótulos como no DANFE do ERP.
 */
function inscricoes(doc: jsPDF, nfe: NfeDados, y: number) {
  y = linhaDeCampos(doc, y, [
    {
      largura: 64,
      rotulo: 'INSCRIÇÃO ESTADUAL',
      valor: nfe.emitente.inscricaoEstadual ?? '',
    },
    {
      largura: 63,
      rotulo: 'INSCRIÇÃO ESTADUAL DO SUBSTITUTO TRIBUTÁRIO',
      valor: nfe.emitente.inscricaoEstadualSt ?? '',
    },
    {
      largura: W - 127,
      rotulo: 'CNPJ / CPF',
      valor: documento(nfe.emitente.documento),
    },
  ]);
  return linhaDeCampos(doc, y, [
    {
      largura: 127,
      rotulo: 'CÓDIGO DO REGIME TRIBUTÁRIO',
      valor: REGIME_TRIBUTARIO[nfe.crt ?? ''] ?? nfe.crt ?? '',
    },
    {
      largura: W - 127,
      rotulo: 'TIPO DE REGIME DE APURAÇÃO DO IBS E DA CBS',
      valor: '',
    },
  ]);
}

type Quadro = {
  largura: number;
  rotulo: string;
  valor: string;
  alinhamento?: Alinhamento;
  negrito?: boolean;
};

/** N quadros de mesma largura numa linha. */
const iguais = (quadros: Array<[rotulo: string, valor: string]>): Quadro[] =>
  quadros.map(([rotulo, v]) => ({
    largura: W / quadros.length,
    rotulo,
    valor: v,
  }));

/**
 * Área de totais (NT 4.1): "TOTAL DOS PRODUTOS E TOTAL DA NOTA", "TOTAL DO
 * ICMS / IPI" e o novo "TOTAL DO IBS / CBS / IS". As linhas condicionais saem
 * sempre, como no ERP, com o valor em branco quando o XML não o traz (4.4).
 */
function totais(doc: jsPDF, nfe: NfeDados, y: number) {
  const t = nfe.totais;
  y = secao(doc, y, 'TOTAL DOS PRODUTOS E TOTAL DA NOTA');
  y = linhaDeCampos(
    doc,
    y,
    iguais([
      ['VALOR TOTAL DOS PRODUTOS', valor(t.valorProdutos)],
      ['VALOR DO FRETE', valor(t.valorFrete)],
      ['VALOR DO SEGURO', valor(t.valorSeguro)],
      ['DESCONTO', valor(t.valorDesconto)],
      ['OUTRAS DESPESAS', valor(t.valorOutros)],
    ]),
  );
  y = linhaDeCampos(doc, y, [
    { largura: W, rotulo: 'VALOR TOTAL DA NOTA', valor: valor(t.valorTotal) },
  ]);

  y = secao(doc, y, 'TOTAL DO ICMS / IPI');
  y = linhaDeCampos(
    doc,
    y,
    iguais([
      ['BASE DE CÁLCULO DO ICMS', valor(t.baseIcms)],
      ['VALOR DO ICMS', valor(t.valorIcms)],
      ['BASE DE CÁLCULO DO ICMS ST', valor(t.baseIcmsSt)],
      ['VALOR DO ICMS ST', valor(t.valorIcmsSt)],
      ['VALOR DO IPI', valor(t.valorIpi)],
    ]),
  );
  y = linhaDeCampos(
    doc,
    y,
    iguais([
      ['VALOR DO FCP', valor(t.valorFcp)],
      ['VALOR DO FCP RETIDO POR ST', valor(t.valorFcpSt)],
      ['VALOR DO DIFAL NA UF DE DESTINO', valor(t.valorDifal)],
      ['VALOR DO FCP NA UF DE DESTINO', valor(t.valorFcpUfDestino)],
    ]),
  );
  y = linhaDeCampos(
    doc,
    y,
    iguais([
      ['BC DO ICMS MONOFÁSICO', quantidade(t.baseIcmsMono)],
      ['VALOR DO ICMS MONOFÁSICO', valor(t.valorIcmsMono)],
      [
        'BC DO ICMS MONOFÁSICO POR RETENÇÃO',
        quantidade(t.baseIcmsMonoRetencao),
      ],
      ['VALOR DO ICMS MONOFÁSICO POR RETENÇÃO', valor(t.valorIcmsMonoRetencao)],
    ]),
  );

  const r = nfe.totaisRtc;
  const mono = r?.monofasico;
  y = secao(doc, y, 'TOTAL DO IBS / CBS / IS');
  y = linhaDeCampos(
    doc,
    y,
    iguais([
      ['VALOR DA CBS', valor(r?.valorCbs)],
      ['VALOR DO IBS UF', valor(r?.valorIbsUf)],
      ['VALOR DO IBS MUNICÍPIO', valor(r?.valorIbsMun)],
      ['VALOR DO IMPOSTO SELETIVO', valor(r?.valorIs)],
    ]),
  );
  return linhaDeCampos(
    doc,
    y,
    iguais([
      ['VALOR DO IBS MONOFÁSICO', valor(mono?.valorIbs)],
      ['VALOR DA CBS MONOFÁSICA', valor(mono?.valorCbs)],
      ['VALOR DO IBS MONOFÁSICO POR RETENÇÃO', valor(mono?.valorIbsRetencao)],
      ['VALOR DA CBS MONOFÁSICA POR RETENÇÃO', valor(mono?.valorCbsRetencao)],
    ]),
  );
}

/** Cálculo do ISSQN: sai sempre, como no ERP; em branco sem ISSQNtot. */
function issqn(doc: jsPDF, nfe: NfeDados, y: number) {
  const i = nfe.issqn;
  y = secao(doc, y, 'CÁLCULO DO ISSQN');
  return linhaDeCampos(
    doc,
    y,
    iguais([
      ['INSCRIÇÃO MUNICIPAL', nfe.emitente.inscricaoMunicipal ?? ''],
      ['VALOR TOTAL DOS SERVIÇOS', valor(i.valorServicos)],
      ['BASE DE CÁLCULO DO ISSQN', valor(i.base)],
      ['VALOR DO ISSQN', valor(i.valor)],
    ]),
  );
}

// ---------------------------------------------------------------------------
// Itens — "DADOS DOS PRODUTOS / SERVIÇOS"
// ---------------------------------------------------------------------------

type Coluna = {
  rotulo: string;
  largura: number;
  /** Linhas da célula; a descrição recebe o doc para quebrar na largura. */
  linhas: (item: NfeItem, doc: jsPDF, largura: number) => string[];
};

/** Larguras como no DANFE do ERP; somam a largura útil (196 mm). */
const COLUNAS: Coluna[] = [
  {
    rotulo: 'DESCRIÇÃO DO PRODUTO / SERVIÇO',
    largura: 55,
    linhas: (i, doc, largura) => {
      const quebra = (t: string) =>
        doc.splitTextToSize(t, largura - 1.2) as string[];
      const classificacao = [
        i.ncm ? `NCM ${i.ncm}` : '',
        i.rtc?.classificacao ? `cClassTrib ${i.rtc.classificacao}` : '',
      ]
        .filter(Boolean)
        .join('  ');
      return [
        ...quebra([i.codigo, i.descricao].filter(Boolean).join(' - ')),
        ...(i.informacoesAdicionais ? quebra(i.informacoesAdicionais) : []),
        ...(classificacao ? [classificacao] : []),
      ];
    },
  },
  {
    rotulo: 'CST / CFOP',
    largura: 16.5,
    linhas: (i) => [
      pontilhado('CST', 7, i.cst ?? ''),
      pontilhado('CFOP', 7, i.cfop ?? ''),
    ],
  },
  {
    rotulo: 'QTD / UN',
    largura: 11,
    linhas: (i) => [decimal(i.quantidade, 4), i.unidade ?? ''],
  },
  {
    rotulo: 'VLR UNIT',
    largura: 12.5,
    linhas: (i) => [decimal(i.valorUnitario, 4)],
  },
  {
    rotulo: 'VLR TOTAL',
    largura: 13,
    linhas: (i) => [decimal(i.valorTotal)],
  },
  {
    rotulo: 'BASES DE CÁLCULO',
    largura: 24,
    linhas: (i) => [
      pontilhado('ICMS', 11, valor(i.baseIcms)),
      pontilhado('IBS / CBS', 11, valor(i.rtc?.base)),
      pontilhado('IS', 11, valor(i.rtc?.baseIs)),
      pontilhado('IPI', 11, valor(i.baseIpi)),
    ],
  },
  {
    rotulo: 'ALÍQUOTAS',
    largura: 30,
    // NT 4.3: a alíquota de IBS/CBS já vem do leitor como a efetiva quando
    // há gRed (redução ou compra governamental).
    linhas: (i) => [
      pontilhado('ICMS', 9, aliquota(i.aliquotaIcms, 2)),
      pontilhado('CBS', 9, aliquota(i.rtc?.aliquotaCbs, 4)),
      pontilhado('IBS UF', 9, aliquota(i.rtc?.aliquotaIbsUf, 4)),
      pontilhado('IPI', 9, aliquota(i.aliquotaIpi, 2)),
      `${pontilhado('IBS MUN', 9, aliquota(i.rtc?.aliquotaIbsMun, 4))} / ${pontilhado('IS', 9, aliquota(i.rtc?.aliquotaIs, 4))}`,
    ],
  },
  {
    rotulo: 'VALOR DOS TRIBUTOS',
    largura: 33.5,
    linhas: (i) => [
      `${pontilhado('ICMS', 9, valor(i.valorIcms))} / ${pontilhado('CBS', 9, valor(i.rtc?.valorCbs))}`,
      `${pontilhado('IBS UF', 9, valor(i.rtc?.valorIbsUf))} / ${pontilhado('IPI', 9, valor(i.valorIpi))}`,
      `${pontilhado('IBS MUN', 9, valor(i.rtc?.valorIbsMun))} / ${pontilhado('IS', 9, valor(i.rtc?.valorIs))}`,
    ],
  },
];

const TAMANHO_ITEM = 5.6;
const ALTURA_LINHA = 2.6;
const ALTURA_CABECALHO_ITENS = 4.5;

function quadroItens(doc: jsPDF, y: number, fundo: number) {
  doc.setLineWidth(0.15);
  doc.rect(MARGEM, y, W, fundo - y);
  doc.line(
    MARGEM,
    y + ALTURA_CABECALHO_ITENS,
    MARGEM + W,
    y + ALTURA_CABECALHO_ITENS,
  );
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(5.2);
  let x = MARGEM;
  COLUNAS.forEach((c, i) => {
    if (i > 0) doc.line(x, y, x, fundo);
    doc.text(c.rotulo, x + 0.6, y + 3, { maxWidth: c.largura - 1 });
    x += c.largura;
  });
  return y + ALTURA_CABECALHO_ITENS;
}

/**
 * Escreve uma linha na célula; se não couber (valor grande em coluna
 * estreita), a fonte encolhe só nessa linha em vez de invadir a vizinha.
 */
function escreverLinha(
  doc: jsPDF,
  t: string,
  x: number,
  y: number,
  largura: number,
) {
  let tamanho = TAMANHO_ITEM;
  while (tamanho > 4 && doc.getTextWidth(t) > largura - 1.2) {
    tamanho -= 0.2;
    doc.setFontSize(tamanho);
  }
  doc.text(t, x + 0.6, y);
  doc.setFontSize(TAMANHO_ITEM);
}

/**
 * Escreve os itens a partir de `inicio` e devolve quantos couberam. Cada item
 * ocupa o número de linhas da célula mais alta (no mínimo as cinco das
 * alíquotas), com separador tracejado como no ERP.
 */
function escreverItens(
  doc: jsPDF,
  itens: NfeItem[],
  inicio: number,
  y: number,
  fundo: number,
) {
  let i = inicio;
  y += 0.4;
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(TAMANHO_ITEM);
  for (; i < itens.length; i++) {
    const item = itens[i];
    const celulas = COLUNAS.map((c) => c.linhas(item, doc, c.largura));
    const altura =
      Math.max(...celulas.map((c) => c.length)) * ALTURA_LINHA + 1.2;
    if (y + altura > fundo) break;

    let x = MARGEM;
    celulas.forEach((linhas, n) => {
      linhas.forEach((t, k) =>
        escreverLinha(
          doc,
          t,
          x,
          y + 2.2 + k * ALTURA_LINHA,
          COLUNAS[n].largura,
        ),
      );
      x += COLUNAS[n].largura;
    });
    y += altura;
    doc.setLineDashPattern([0.8, 0.8], 0);
    doc.line(MARGEM, y, MARGEM + W, y);
    doc.setLineDashPattern([], 0);
  }
  return i;
}

// ---------------------------------------------------------------------------
// Rodapé e montagem
// ---------------------------------------------------------------------------

// Calculada na hora do uso, não no carregamento: danfe-pdf.ts e este arquivo se
// importam um ao outro, e no carregamento as constantes de lá ainda não existem.
const alturaRodape = () => 3 + ALTURA_ADICIONAIS;

function dadosAdicionais(
  doc: jsPDF,
  nfe: NfeDados,
  y: number,
  opcoes: DanfePdfOpcoes,
) {
  y = secao(doc, y, 'DADOS ADICIONAIS');
  const larguraInfo = 120;
  campoMultilinha(
    doc,
    MARGEM,
    y,
    larguraInfo,
    ALTURA_ADICIONAIS,
    'INFORMAÇÕES COMPLEMENTARES',
    // As informações de interesse do fisco (infAdFisco — hoje, a menção à
    // LC 224/2025) vão aqui, antes das do contribuinte, como o ERP imprime
    // (pedido do usuário, 01/12/2026, com o DANFE da nota 118650).
    [
      nfe.informacoesFisco ?? '',
      nfe.informacoesComplementares ?? '',
      nfe.protocolo ? `Protocolo: ${nfe.protocolo}` : '',
      opcoes.segundaVia ? 'DOCUMENTO REIMPRESSO (2ª VIA).' : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
  // "Reservado ao fisco" é área de uso do fisco: sai em branco, como no ERP.
  campoMultilinha(
    doc,
    MARGEM + larguraInfo,
    y,
    W - larguraInfo,
    ALTURA_ADICIONAIS,
    'RESERVADO AO FISCO',
    '',
  );
}

/** Monta o DANFE no leiaute da NT 2026.010 e devolve os bytes do PDF. */
export function montarDanfePdfRtc(
  nfe: NfeDados,
  opcoes: DanfePdfOpcoes = {},
): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logo = opcoes.logo ?? null;
  const folhas: MarcaFolha[] = [];
  const fundoPagina = ALTURA_PAGINA - MARGEM;
  const opcoesCabecalho = {
    protocoloComFuso: true,
    inscricoes: (y: number) => inscricoes(doc, nfe, y),
  };

  // ---- Primeira folha, na ordem do DANFE do ERP (e do modelo da NT).
  let y = canhoto(doc, nfe, MARGEM);
  y = cabecalho(doc, nfe, y, logo, folhas, opcoesCabecalho);
  y = destinatario(doc, nfe, y, 'DESTINATÁRIO / REMETENTE');
  y = fatura(doc, nfe, y, 'FATURA / DUPLICATAS');
  y = totais(doc, nfe, y);
  y = issqn(doc, nfe, y);
  y = transporte(doc, nfe, y, 'TRANSPORTADOR / VOLUMES TRANSPORTADOS');
  y = secao(doc, y, 'DADOS DOS PRODUTOS / SERVIÇOS');

  const fundoItens = fundoPagina - alturaRodape();
  let proximo = escreverItens(
    doc,
    nfe.itens,
    0,
    quadroItens(doc, y, fundoItens),
    fundoItens,
  );
  dadosAdicionais(doc, nfe, fundoItens, opcoes);

  // ---- Folhas seguintes: cabeçalho e o resto dos itens até o pé da página.
  while (proximo < nfe.itens.length) {
    doc.addPage();
    let yc = cabecalho(doc, nfe, MARGEM, logo, folhas, opcoesCabecalho);
    yc = secao(doc, yc, 'DADOS DOS PRODUTOS / SERVIÇOS');
    const antes = proximo;
    proximo = escreverItens(
      doc,
      nfe.itens,
      proximo,
      quadroItens(doc, yc, fundoPagina),
      fundoPagina,
    );
    if (proximo === antes) break; // item que não cabe nem numa folha vazia
  }

  return finalizarDanfe(doc, nfe, folhas);
}
