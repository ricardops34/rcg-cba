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
  type DanfePdfOpcoes,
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
 * DANFE no leiaute da **NT 2026.010 v1.00** (DANFE Reforma Tributária),
 * modelo de referência principal — retrato (página 8 da NT).
 *
 * Vale para nota emitida a partir de 01/12/2026, data de implantação em
 * produção da NT (não há período de teste). O critério é a data de emissão,
 * por pedido do usuário (01/12/2026): a 2ª via de uma nota anterior sai no
 * leiaute com que foi emitida (`danfe-pdf.ts`).
 *
 * O que a NT muda, e onde está aqui:
 * - 4.1 quadro "TOTAL DO IBS / CBS / IS" depois de "TOTAL DO ICMS / IPI" →
 *   `totais`;
 * - 4.2 Código do Regime Tributário (CRT) e a área reservada do Tipo de
 *   Regime de Apuração do IBS/CBS → `regimeEmitente`;
 * - 4.3 cClassTrib, bases, alíquotas e valores do IBS/CBS/IS por item, com
 *   a alíquota efetiva (`gRed/pAliqEfet`) quando há redução ou compra
 *   governamental → `COLUNAS` e o leitor (`nfe-xml.ts`);
 * - 4.4 campos e quadros de exibição condicionada: o que o XML não traz não
 *   é impresso, nem inventado (FCP/DIFAL, monofásicos, fatura, ISSQN).
 *
 * Fica de fora o QR Code (4.5): a NT condiciona a exibição a ele existir no
 * XML (`infNFeSupl/qrCode`), e nenhuma nota do ERP o traz hoje; a regra de
 * formação para o modelo 55 ainda sai em NT futura.
 */

export const INICIO_LEIAUTE_RTC = '2026-12-01';

export const usaLeiauteRtc = (nfe: NfeDados) =>
  (nfe.dataEmissao ?? '').slice(0, 10) >= INICIO_LEIAUTE_RTC;

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

/** Valor de quadro: em branco quando o XML não traz o campo (NT, 4.4). */
const valor = (v: number | null | undefined) => (v == null ? '' : decimal(v));

/** Alíquota com 2 a 4 casas ("0,10%", "0,0350%"); em branco se ausente. */
const aliquota = (v: number | null | undefined) =>
  v == null
    ? ''
    : `${v.toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      })}%`;

/** Quantidade (base quantitativa do monofásico): 2 a 4 casas. */
const quantidade = (v: number | null | undefined) =>
  v == null
    ? ''
    : v.toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });

/** Algum dos valores existe e não é zero — critério das linhas condicionais. */
const temValor = (...valores: Array<number | null | undefined>) =>
  valores.some((v) => v != null && v !== 0);

/** CRT (emit/CRT, C21) como o modelo da NT o escreve ("3 - REGIME NORMAL"). */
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
 * Linha do emitente que a NT acrescenta (4.2): CRT e a área reservada ao
 * Tipo de Regime de Apuração do IBS e da CBS — sem conteúdo até a NT que
 * define a tag ("Não imprimir conteúdo enquanto não houver definição").
 */
function regimeEmitente(doc: jsPDF, nfe: NfeDados, y: number) {
  return linhaDeCampos(doc, y, [
    {
      largura: 114,
      rotulo: 'CÓDIGO DO REGIME TRIBUTÁRIO',
      valor: REGIME_TRIBUTARIO[nfe.crt ?? ''] ?? nfe.crt ?? '',
    },
    {
      largura: W - 114,
      rotulo: 'TIPO DE REGIME DE APURAÇÃO DO IBS E DA CBS',
      valor: '',
    },
  ]);
}

/**
 * Fatura/duplicatas: três por linha, cada uma com número, vencimento e valor
 * (modelo da NT). Quadro facultativo: sem duplicata no XML, não sai.
 */
function fatura(doc: jsPDF, nfe: NfeDados, y: number) {
  if (nfe.duplicatas.length === 0) return y;
  y = secao(doc, y, 'FATURA / DUPLICATAS');
  const porLinha = 3;
  const bloco = W / porLinha;
  for (let i = 0; i < nfe.duplicatas.length; i += porLinha) {
    const quadros: Quadro[] = [];
    for (let c = 0; c < porLinha; c++) {
      const dup = nfe.duplicatas[i + c];
      quadros.push(
        {
          largura: bloco * 0.38,
          rotulo: 'FATURA/DUPLICATA',
          valor: dup?.numero ?? '',
        },
        {
          largura: bloco * 0.3,
          rotulo: 'VENCIMENTO',
          valor: dup?.vencimento ? dataCurta(dup.vencimento) : '',
        },
        {
          largura: bloco * 0.32,
          rotulo: 'VALOR',
          valor: dup ? valor(dup.valor) : '',
          alinhamento: 'right',
        },
      );
    }
    y = linhaDeCampos(doc, y, quadros);
  }
  return y;
}

/** "2026-12-28" → "28/12/2026", sem passar por fuso. */
const dataCurta = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
};

type Quadro = {
  largura: number;
  rotulo: string;
  valor: string;
  alinhamento?: Alinhamento;
  negrito?: boolean;
};

/** N quadros de mesma largura numa linha. */
const iguais = (
  quadros: Array<[rotulo: string, valor: string]>,
  opcoes: { alinhamento?: Alinhamento } = {},
): Quadro[] =>
  quadros.map(([rotulo, v]) => ({
    largura: W / quadros.length,
    rotulo,
    valor: v,
    alinhamento: opcoes.alinhamento ?? 'left',
  }));

/**
 * Área de totais do modelo da NT: "TOTAL DOS PRODUTOS E TOTAL DA NOTA",
 * "TOTAL DO ICMS / IPI" e o novo "TOTAL DO IBS / CBS / IS" (4.1). As linhas
 * de FCP/DIFAL, ICMS monofásico e IBS/CBS monofásicos são condicionadas à
 * existência da informação no XML (4.4).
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
      ['OUTRAS DESPESAS ACESSÓRIAS', valor(t.valorOutros)],
    ]),
  );
  y = linhaDeCampos(doc, y, [
    {
      largura: W,
      rotulo: 'VALOR TOTAL DA NOTA',
      valor: valor(t.valorTotal),
      negrito: true,
    },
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
  if (temValor(t.valorFcp, t.valorFcpSt, t.valorDifal, t.valorFcpUfDestino)) {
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
  }
  if (
    temValor(
      t.baseIcmsMono,
      t.valorIcmsMono,
      t.baseIcmsMonoRetencao,
      t.valorIcmsMonoRetencao,
    )
  ) {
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
        [
          'VALOR DO ICMS MONOFÁSICO POR RETENÇÃO',
          valor(t.valorIcmsMonoRetencao),
        ],
      ]),
    );
  }

  const r = nfe.totaisRtc;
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
  // "Exibir quando informado o grupo de monofasia (gMono – W57)".
  const mono = r?.monofasico;
  if (mono) {
    y = linhaDeCampos(
      doc,
      y,
      iguais([
        ['VALOR DO IBS MONOFÁSICO', valor(mono.valorIbs)],
        ['VALOR DA CBS MONOFÁSICA', valor(mono.valorCbs)],
        ['VALOR DO IBS MONOFÁSICO POR RETENÇÃO', valor(mono.valorIbsRetencao)],
        ['VALOR DA CBS MONOFÁSICA POR RETENÇÃO', valor(mono.valorCbsRetencao)],
      ]),
    );
  }
  return y;
}

/** Cálculo do ISSQN: suprimido quando não se aplica (sem ISSQNtot no XML). */
function issqn(doc: jsPDF, nfe: NfeDados, y: number) {
  const i = nfe.issqn;
  if (i.valorServicos == null && i.base == null && i.valor == null) return y;
  y = secao(doc, y, 'CÁLCULO DO ISSQN');
  return linhaDeCampos(doc, y, [
    ...iguais([
      ['INSCRIÇÃO MUNICIPAL', nfe.emitente.inscricaoMunicipal ?? ''],
      ['VALOR TOTAL DOS SERVIÇOS', valor(i.valorServicos)],
      ['BASE DE CÁLCULO DO ISSQN', valor(i.base)],
      ['VALOR DO ISSQN', valor(i.valor)],
    ]),
  ]);
}

// ---------------------------------------------------------------------------
// Itens — "DADOS DOS PRODUTOS / SERVIÇOS" do modelo da NT
// ---------------------------------------------------------------------------

/** Linha de texto numa célula: rótulo à esquerda e valor à direita. */
type Par = [rotulo: string, valor: string];

type Celula =
  | { tipo: 'texto'; linhas: string[]; alinhamento: Alinhamento }
  /** Uma ou duas colunas de pares rótulo/valor por linha. */
  | { tipo: 'pares'; linhas: Par[][] };

type Coluna = {
  rotulo: string;
  largura: number;
  celula: (item: NfeItem, doc: jsPDF, largura: number) => Celula;
};

const texto = (
  linhas: string[],
  alinhamento: Alinhamento = 'left',
): Celula => ({
  tipo: 'texto',
  linhas,
  alinhamento,
});

/** Larguras somam a largura útil (196 mm). */
const COLUNAS: Coluna[] = [
  {
    rotulo: 'DESCRIÇÃO DO PRODUTO / SERVIÇO',
    largura: 48,
    celula: (i, doc, largura) => {
      const quebra = (t: string) =>
        doc.splitTextToSize(t, largura - 1.2) as string[];
      // O código do produto entra antes da descrição: o modelo não tem coluna
      // própria para ele, e é o que o cliente usa para recomprar.
      const descricao = [i.codigo, i.descricao].filter(Boolean).join(' - ');
      const classificacao = [
        i.ncm ? `NCM ${i.ncm}` : '',
        i.rtc?.classificacao ? `cClassTrib ${i.rtc.classificacao}` : '',
      ]
        .filter(Boolean)
        .join('  ');
      return texto([
        ...quebra(descricao),
        ...(i.informacoesAdicionais ? quebra(i.informacoesAdicionais) : []),
        ...(classificacao ? [classificacao] : []),
      ]);
    },
  },
  {
    rotulo: 'CST / CFOP',
    largura: 14,
    celula: (i) =>
      texto(
        [i.cst ? `CST ${i.cst}` : '', i.cfop ? `CFOP ${i.cfop}` : ''],
        'center',
      ),
  },
  {
    rotulo: 'QTD / UN',
    largura: 15,
    celula: (i) => texto([decimal(i.quantidade, 4), i.unidade ?? ''], 'right'),
  },
  {
    rotulo: 'VLR UNIT',
    largura: 15,
    celula: (i) => texto([decimal(i.valorUnitario, 4)], 'right'),
  },
  {
    rotulo: 'VLR TOTAL',
    largura: 15,
    celula: (i) => texto([decimal(i.valorTotal)], 'right'),
  },
  {
    rotulo: 'BASES DE CÁLCULO',
    largura: 24,
    celula: (i) => ({
      tipo: 'pares',
      linhas: [
        [['ICMS', valor(i.baseIcms)]],
        [['IBS / CBS', valor(i.rtc?.base)]],
        [['IS', valor(i.rtc?.baseIs)]],
        [['IPI', valor(i.baseIpi)]],
      ],
    }),
  },
  {
    rotulo: 'ALÍQUOTAS',
    largura: 33,
    celula: (i) => ({
      tipo: 'pares',
      linhas: [
        [
          ['ICMS', aliquota(i.aliquotaIcms)],
          ['CBS', aliquota(i.rtc?.aliquotaCbs)],
        ],
        [
          ['IBS UF', aliquota(i.rtc?.aliquotaIbsUf)],
          ['IPI', aliquota(i.aliquotaIpi)],
        ],
        [
          ['IBS MUN', aliquota(i.rtc?.aliquotaIbsMun)],
          ['IS', aliquota(i.rtc?.aliquotaIs)],
        ],
      ],
    }),
  },
  {
    rotulo: 'VALOR DOS TRIBUTOS',
    largura: 32,
    celula: (i) => ({
      tipo: 'pares',
      linhas: [
        [
          ['ICMS', valor(i.valorIcms)],
          ['CBS', valor(i.rtc?.valorCbs)],
        ],
        [
          ['IBS UF', valor(i.rtc?.valorIbsUf)],
          ['IPI', valor(i.valorIpi)],
        ],
        [
          ['IBS MUN', valor(i.rtc?.valorIbsMun)],
          ['IS', valor(i.rtc?.valorIs)],
        ],
      ],
    }),
  },
];

const TAMANHO_ITEM = 5.6;
const ALTURA_LINHA = 2.35;
const ALTURA_CABECALHO_ITENS = 5;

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
    doc.text(c.rotulo, x + c.largura / 2, y + 3.3, {
      align: 'center',
      maxWidth: c.largura - 1,
    });
    x += c.largura;
  });
  return y + ALTURA_CABECALHO_ITENS;
}

const linhasDaCelula = (c: Celula) => c.linhas.length;

function desenharCelula(
  doc: jsPDF,
  celula: Celula,
  x: number,
  largura: number,
  y: number,
) {
  celula.linhas.forEach((linha, n) => {
    const yl = y + 2 + n * ALTURA_LINHA;
    if (celula.tipo === 'texto') {
      const t = linha as string;
      const posX =
        celula.alinhamento === 'right'
          ? x + largura - 0.6
          : celula.alinhamento === 'center'
            ? x + largura / 2
            : x + 0.6;
      doc.text(t, posX, yl, { align: celula.alinhamento });
      return;
    }
    // Pares: a célula se divide em tantas metades quantos pares há na linha;
    // rótulo encostado à esquerda e valor à direita de cada metade.
    const pares = linha as Par[];
    const parte = largura / pares.length;
    pares.forEach(([rotulo, v], k) => {
      const xp = x + k * parte;
      doc.text(rotulo, xp + 0.6, yl);
      doc.text(v, xp + parte - 0.6, yl, { align: 'right' });
    });
  });
}

/**
 * Escreve os itens a partir de `inicio` e devolve quantos couberam. Cada item
 * ocupa o número de linhas da célula mais alta (no mínimo as quatro das
 * bases de cálculo).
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
    const celulas = COLUNAS.map((c) => c.celula(item, doc, c.largura));
    const altura = Math.max(...celulas.map(linhasDaCelula)) * ALTURA_LINHA + 1;
    if (y + altura > fundo) break;

    let x = MARGEM;
    celulas.forEach((celula, n) => {
      desenharCelula(doc, celula, x, COLUNAS[n].largura, y);
      x += COLUNAS[n].largura;
    });
    y += altura;
    doc.line(MARGEM, y, MARGEM + W, y);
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
    [
      nfe.informacoesComplementares ?? '',
      nfe.protocolo ? `Protocolo: ${nfe.protocolo}` : '',
      opcoes.segundaVia ? 'DOCUMENTO REIMPRESSO (2ª VIA).' : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
  campoMultilinha(
    doc,
    MARGEM + larguraInfo,
    y,
    W - larguraInfo,
    ALTURA_ADICIONAIS,
    'RESERVADO AO FISCO',
    nfe.informacoesFisco ?? '',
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

  // ---- Primeira folha, na ordem do modelo retrato da NT.
  let y = canhoto(doc, nfe, MARGEM);
  y = cabecalho(doc, nfe, y, logo, folhas);
  y = regimeEmitente(doc, nfe, y);
  y = destinatario(doc, nfe, y);
  y = fatura(doc, nfe, y);
  y = totais(doc, nfe, y);
  y = issqn(doc, nfe, y);
  y = transporte(doc, nfe, y);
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
    let yc = cabecalho(doc, nfe, MARGEM, logo, folhas);
    yc = regimeEmitente(doc, nfe, yc);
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
