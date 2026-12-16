import type { jsPDF } from 'jspdf';
import { create as criarQr } from 'qrcode';
import {
  code128cModulos,
  desenharBarras,
  larguraBarras,
} from '../../common/pdf/barcode';
import {
  ALTURA_PAGINA,
  FONTE,
  H,
  MARGEM,
  W,
  campo,
  campoMultilinha,
  carimbo,
  cep,
  chaveFormatada,
  dataBr,
  decimal,
  documento,
  horaBr,
  linhaDeCampos,
} from '../notas-saida/danfe-pdf';
import type { CteDados, CteParte } from './cte-xml';

/**
 * DACTE retrato — a representação impressa do CT-e de carga (57), montada do
 * XML autorizado. Vale a regra do DANFE: só o que o XML traz, cada coisa no
 * seu campo, sem recalcular nem acrescentar texto da plataforma. O quadro
 * específico do modal só existe para o rodoviário; nos demais fica de fora.
 */

const MODAL: Record<string, string> = {
  '01': 'RODOVIÁRIO',
  '02': 'AÉREO',
  '03': 'AQUAVIÁRIO',
  '04': 'FERROVIÁRIO',
  '05': 'DUTOVIÁRIO',
  '06': 'MULTIMODAL',
};
const TIPO_CTE: Record<string, string> = {
  '0': 'NORMAL',
  '1': 'COMPLEMENTO DE VALORES',
  '2': 'ANULAÇÃO',
  '3': 'SUBSTITUTO',
};
const TIPO_SERVICO: Record<string, string> = {
  '0': 'NORMAL',
  '1': 'SUBCONTRATAÇÃO',
  '2': 'REDESPACHO',
  '3': 'REDESPACHO INTERMEDIÁRIO',
  '4': 'SERVIÇO VINCULADO A MULTIMODAL',
};

const FUNDO = ALTURA_PAGINA - MARGEM;
const semZeros = (v: string | null) => (v ?? '').replace(/^0+(?=.)/, '');
const opcional = (v: number | null) => (v === null ? '' : decimal(v));

type Folha = { pagina: number; x: number; y: number };

/** Faixa com o título do bloco, centralizado, como no leiaute do CT-e. */
function faixa(doc: jsPDF, y: number, titulo: string) {
  doc.setLineWidth(0.15);
  doc.rect(MARGEM, y, W, 3.6);
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(6.5);
  doc.text(titulo, MARGEM + W / 2, y + 2.6, { align: 'center' });
  return y + 3.6;
}

/** O QR Code do XML, desenhado em quadradinhos: sem imagem, sai nítido. */
export function qrCode(
  doc: jsPDF,
  conteudo: string,
  x: number,
  y: number,
  lado: number,
) {
  const { size, data } = criarQr(conteudo, {
    errorCorrectionLevel: 'M',
  }).modules;
  const modulo = lado / size;
  doc.setFillColor(0, 0, 0);
  for (let linha = 0; linha < size; linha++) {
    for (let coluna = 0; coluna < size;) {
      if (!data[linha * size + coluna]) {
        coluna++;
        continue;
      }
      const inicio = coluna;
      while (coluna < size && data[linha * size + coluna]) coluna++;
      doc.rect(
        x + inicio * modulo,
        y + linha * modulo,
        (coluna - inicio) * modulo,
        modulo,
        'F',
      );
    }
  }
}

function canhoto(doc: jsPDF, cte: CteDados, y: number) {
  doc.setLineWidth(0.15);
  doc.rect(MARGEM, y, W, 4);
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(6);
  doc.text(
    'DECLARO QUE RECEBI OS VOLUMES DESTE CONHECIMENTO EM PERFEITO ESTADO PELO QUE DOU POR CUMPRIDO O PRESENTE CONTRATO DE TRANSPORTE',
    MARGEM + W / 2,
    y + 2.8,
    { align: 'center' },
  );
  y += 4;
  const altura = 14;
  campo(doc, MARGEM, y, 52, altura / 2, 'NOME', '');
  campo(doc, MARGEM, y + altura / 2, 52, altura / 2, 'RG', '');
  campo(doc, MARGEM + 52, y, 62, altura, 'ASSINATURA / CARIMBO', '');
  campo(
    doc,
    MARGEM + 114,
    y,
    46,
    altura / 2,
    'TÉRMINO DA PRESTAÇÃO - DATA/HORA',
    '',
  );
  campo(
    doc,
    MARGEM + 114,
    y + altura / 2,
    46,
    altura / 2,
    'INÍCIO DA PRESTAÇÃO - DATA/HORA',
    '',
  );
  const x = MARGEM + 160;
  doc.rect(x, y, W - 160, altura);
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(8);
  const centro = x + (W - 160) / 2;
  doc.text('CT-E', centro, y + 4, { align: 'center' });
  doc.setFontSize(7.5);
  doc.text(`Nº ${semZeros(cte.numero)}`, centro, y + 8, { align: 'center' });
  doc.text(`SÉRIE ${cte.serie ?? ''}`, centro, y + 12, { align: 'center' });
  const corte = y + altura + 1.5;
  doc.setLineDashPattern([1, 1], 0);
  doc.line(MARGEM, corte, MARGEM + W, corte);
  doc.setLineDashPattern([], 0);
  return corte + 1.5;
}

function cabecalho(doc: jsPDF, cte: CteDados, y: number, folhas: Folha[]) {
  const altura = 46;
  const larguraEmit = 76;
  const larguraQr = 34;
  const xMeio = MARGEM + larguraEmit;
  const larguraMeio = W - larguraEmit - larguraQr;

  // ---- Emitente
  doc.setLineWidth(0.15);
  doc.rect(MARGEM, y, larguraEmit, altura);
  const e = cte.emitente;
  const centroEmit = MARGEM + larguraEmit / 2;
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(10);
  const nome = (
    doc.splitTextToSize(e.nome ?? '', larguraEmit - 4) as string[]
  ).slice(0, 3);
  doc.text(nome, centroEmit, y + 10, { align: 'center' });
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(7.5);
  const linhas = [
    e.endereco,
    [e.bairro, e.cep && `CEP: ${cep(e.cep)}`].filter(Boolean).join(' - '),
    [e.municipio, e.uf].filter(Boolean).join(' - '),
    e.fone ? `Fone/Fax: ${e.fone}` : '',
    `CNPJ/CPF: ${documento(e.documento)}`,
    e.inscricaoEstadual ? `Insc. Estadual: ${e.inscricaoEstadual}` : '',
  ].filter(Boolean);
  doc.text(
    linhas.flatMap((l) => doc.splitTextToSize(l, larguraEmit - 4) as string[]),
    centroEmit,
    y + 10 + nome.length * 4 + 1,
    { align: 'center' },
  );

  // ---- DACTE | modal
  const larguraModal = 26;
  doc.rect(xMeio, y, larguraMeio - larguraModal, 9);
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(10);
  const centroTitulo = xMeio + (larguraMeio - larguraModal) / 2;
  doc.text('DACTE', centroTitulo, y + 4, { align: 'center' });
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(5.6);
  doc.text(
    'Documento Auxiliar do Conhecimento de Transporte Eletrônico',
    centroTitulo,
    y + 7.2,
    { align: 'center' },
  );
  const xModal = xMeio + larguraMeio - larguraModal;
  campo(
    doc,
    xModal,
    y,
    larguraModal,
    9,
    'MODAL',
    MODAL[cte.modal ?? ''] ?? '',
    { alinhamento: 'center', negrito: true },
  );

  // ---- Modelo, série, número, folha e emissão
  let x = xMeio;
  const y2 = y + 9;
  const celula = (largura: number, rotulo: string, valor: string) => {
    campo(doc, x, y2, largura, H, rotulo, valor, {
      alinhamento: 'center',
      tamanho: 7,
    });
    x += largura;
  };
  celula(11, 'MODELO', cte.chave.slice(20, 22));
  celula(10, 'SÉRIE', cte.serie ?? '');
  celula(20, 'NÚMERO', semZeros(cte.numero));
  folhas.push({ pagina: doc.getNumberOfPages(), x: x + 6, y: y2 + H - 1.3 });
  celula(12, 'FL', '');
  celula(
    larguraMeio - 53,
    'DATA E HORA DE EMISSÃO',
    `${dataBr(cte.emissao)} ${horaBr(cte.emissao)}`.trim(),
  );

  // ---- Código de barras e chave
  const y3 = y2 + H;
  doc.rect(xMeio, y3, larguraMeio, 13);
  const modulos = code128cModulos(cte.chave);
  const larguraModulo = Math.min(
    0.33,
    (larguraMeio - 6) / larguraBarras(modulos, 1),
  );
  desenharBarras(doc, modulos, {
    x: xMeio + (larguraMeio - larguraBarras(modulos, larguraModulo)) / 2,
    y: y3 + 1.5,
    altura: 10,
    larguraModulo,
  });
  campo(
    doc,
    xMeio,
    y3 + 13,
    larguraMeio,
    H,
    'CHAVE DE ACESSO',
    chaveFormatada(cte.chave),
    { alinhamento: 'center', negrito: true, tamanho: 7 },
  );
  doc.rect(xMeio, y3 + 13 + H, larguraMeio, altura - 36);
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(6.5);
  doc.text(
    doc.splitTextToSize(
      'Consulta de autenticidade no portal nacional do CT-e, no site da Sefaz Autorizadora, ou em http://www.cte.fazenda.gov.br',
      larguraMeio - 4,
    ) as string[],
    xMeio + larguraMeio / 2,
    y3 + 13 + H + 4,
    { align: 'center' },
  );

  // ---- QR Code (o XML antigo não traz)
  const xQr = xMeio + larguraMeio;
  doc.rect(xQr, y, larguraQr, altura);
  if (cte.qrCode) {
    qrCode(doc, cte.qrCode, xQr + 2, y + (altura - 30) / 2, larguraQr - 4);
  }
  y += altura;

  y = linhaDeCampos(doc, y, [
    {
      largura: 38,
      rotulo: 'TIPO DO CTE',
      valor: TIPO_CTE[cte.tipoCte ?? ''] ?? '',
    },
    {
      largura: 38,
      rotulo: 'TIPO DO SERVIÇO',
      valor: TIPO_SERVICO[cte.tipoServico ?? ''] ?? '',
    },
    {
      largura: 30,
      rotulo: 'IND. DO CT-E GLOBALIZADO',
      valor: cte.globalizado ? 'SIM' : 'NÃO',
    },
    {
      largura: W - 106,
      rotulo: 'PROTOCOLO DE AUTORIZAÇÃO DE USO',
      valor: cte.protocolo
        ? `${cte.protocolo} - ${dataBr(cte.dataProtocolo)} ${horaBr(cte.dataProtocolo)}`
        : '',
    },
  ]);
  return y;
}

/** Quadro de uma parte; vazio quando o CT-e não a tem. */
function parte(
  doc: jsPDF,
  x: number,
  y: number,
  largura: number,
  titulo: string,
  p: CteParte | null,
) {
  const altura = 17;
  doc.setLineWidth(0.15);
  doc.rect(x, y, largura, altura);
  const linha = (
    i: number,
    rotulo: string,
    valor: string | null | undefined,
    xx = x + 0.8,
    max = largura - 1.6,
  ) => {
    const yy = y + 3 + i * 3.2;
    doc.setFont(FONTE, 'bold');
    doc.setFontSize(5.4);
    doc.text(rotulo, xx, yy);
    const recuo = doc.getTextWidth(rotulo) + 1.2;
    doc.setFont(FONTE, 'normal');
    doc.setFontSize(6.8);
    const t = (doc.splitTextToSize(valor || ' ', max - recuo) as string[])[0];
    doc.text(t ?? '', xx + recuo, yy);
  };
  const meio = x + largura * 0.62;
  const resto = largura * 0.38 - 0.8;
  linha(0, titulo, p?.nome);
  linha(1, 'ENDEREÇO', [p?.endereco, p?.bairro].filter(Boolean).join(' - '));
  linha(
    2,
    'MUNICÍPIO',
    [p?.municipio, p?.uf].filter(Boolean).join(' - '),
    x + 0.8,
    largura * 0.62 - 1.6,
  );
  linha(2, 'CEP', cep(p?.cep), meio, resto);
  linha(3, 'CNPJ/CPF', documento(p?.documento), x + 0.8, largura * 0.62 - 1.6);
  linha(3, 'IE', p?.inscricaoEstadual, meio, resto);
  linha(4, 'FONE', p?.fone, x + 0.8, largura * 0.62 - 1.6);
}

/** Duas colunas de documentos por folha; devolve o próximo a imprimir. */
function documentos(
  doc: jsPDF,
  cte: CteDados,
  y: number,
  inicio: number,
  fundo: number,
) {
  y = faixa(doc, y, 'DOCUMENTOS ORIGINÁRIOS');
  const coluna = W / 2;
  doc.rect(MARGEM, y, coluna, fundo - y);
  doc.rect(MARGEM + coluna, y, coluna, fundo - y);
  doc.setFont(FONTE, 'bold');
  doc.setFontSize(5.2);
  for (const x of [MARGEM, MARGEM + coluna]) {
    doc.text('TIPO DOC', x + 0.8, y + 2.4);
    doc.text('CNPJ/CPF EMITENTE / CHAVE', x + 15, y + 2.4);
    doc.text('SÉRIE/NRO. DOCUMENTO', x + coluna - 0.8, y + 2.4, {
      align: 'right',
    });
  }
  doc.setFont(FONTE, 'normal');
  doc.setFontSize(6.2);
  const porColuna = Math.max(1, Math.floor((fundo - y - 3.5) / 3));
  let i = inicio;
  for (let c = 0; c < 2; c++) {
    for (let l = 0; l < porColuna && i < cte.documentos.length; l++, i++) {
      const d = cte.documentos[i];
      const x = MARGEM + c * coluna;
      const yy = y + 5.6 + l * 3;
      doc.text(d.tipo.slice(0, 10), x + 0.8, yy);
      doc.text(d.identificacao, x + 15, yy);
      doc.text(d.numero, x + coluna - 0.8, yy, { align: 'right' });
    }
  }
  return i;
}

/** Desenha a partir da página atual, que é a última e está em branco. */
export function desenharDacte(doc: jsPDF, cte: CteDados) {
  const folhas: Folha[] = [];
  const primeira = doc.getNumberOfPages();
  let y = canhoto(doc, cte, MARGEM);
  y = cabecalho(doc, cte, y, folhas);
  y = linhaDeCampos(doc, y, [
    {
      largura: W,
      rotulo: 'CFOP - NATUREZA DA PRESTAÇÃO',
      valor: [cte.cfop, cte.naturezaOperacao].filter(Boolean).join(' - '),
    },
  ]);
  y = linhaDeCampos(doc, y, [
    { largura: W / 2, rotulo: 'INÍCIO DA PRESTAÇÃO', valor: cte.inicio },
    { largura: W / 2, rotulo: 'TÉRMINO DA PRESTAÇÃO', valor: cte.fim },
  ]);

  const meia = W / 2;
  parte(doc, MARGEM, y, meia, 'REMETENTE', cte.remetente);
  parte(doc, MARGEM + meia, y, meia, 'DESTINATÁRIO', cte.destinatario);
  y += 17;
  parte(doc, MARGEM, y, meia, 'EXPEDIDOR', cte.expedidor);
  parte(doc, MARGEM + meia, y, meia, 'RECEBEDOR', cte.recebedor);
  y += 17;
  parte(doc, MARGEM, y, W, 'TOMADOR DO SERVIÇO', cte.tomador);
  y += 17;

  y = linhaDeCampos(doc, y, [
    {
      largura: 72,
      rotulo: 'PRODUTO PREDOMINANTE',
      valor: cte.produtoPredominante ?? '',
    },
    {
      largura: 62,
      rotulo: 'OUTRAS CARACTERÍSTICAS DA CARGA',
      valor: cte.outrasCaracteristicas ?? '',
    },
    {
      largura: 26,
      rotulo: 'INSC. SUFRAMA DEST.',
      valor: cte.suframa ?? '',
    },
    {
      largura: W - 160,
      rotulo: 'VALOR TOTAL DA CARGA',
      valor: opcional(cte.valorCarga),
      alinhamento: 'right',
    },
  ]);
  // Quatro medidas por linha; o CT-e raramente passa disso.
  const linhasMedida = Math.max(1, Math.ceil(cte.medidas.length / 4));
  for (let l = 0; l < linhasMedida; l++) {
    y = linhaDeCampos(
      doc,
      y,
      [0, 1, 2, 3].map((c) => {
        const m = cte.medidas[l * 4 + c];
        return {
          largura: W / 4,
          rotulo: m ? `QTDE CARGA - ${m.tipo}` : 'QTDE CARGA',
          valor: m ? `${decimal(m.quantidade, 4)} ${m.unidade}` : '',
        };
      }),
    );
  }

  // ---- Componentes do valor: três colunas, e os totais à direita.
  y = faixa(doc, y, 'COMPONENTES DO VALOR DA PRESTAÇÃO DO SERVIÇO');
  const larguraTotais = 46;
  const larguraComp = (W - larguraTotais) / 3;
  const linhasComp = Math.max(4, Math.ceil(cte.componentes.length / 3));
  const alturaComp = Math.max(14, linhasComp * 3 + 3.6);
  for (let c = 0; c < 3; c++) {
    const x = MARGEM + c * larguraComp;
    doc.rect(x, y, larguraComp, alturaComp);
    doc.setFont(FONTE, 'bold');
    doc.setFontSize(5.2);
    doc.text('NOME', x + 0.8, y + 2.2);
    doc.text('VALOR', x + larguraComp - 0.8, y + 2.2, { align: 'right' });
    doc.setFont(FONTE, 'normal');
    doc.setFontSize(6.8);
    for (let l = 0; l < linhasComp; l++) {
      const comp = cte.componentes[l * 3 + c];
      if (!comp) continue;
      const yy = y + 5.2 + l * 3;
      doc.text(
        (
          doc.splitTextToSize(comp.nome || ' ', larguraComp - 18) as string[]
        )[0],
        x + 0.8,
        yy,
      );
      doc.text(decimal(comp.valor), x + larguraComp - 0.8, yy, {
        align: 'right',
      });
    }
  }
  const xTotais = MARGEM + W - larguraTotais;
  const total = { alinhamento: 'right', negrito: true, tamanho: 9 } as const;
  campo(
    doc,
    xTotais,
    y,
    larguraTotais,
    alturaComp / 2,
    'VALOR TOTAL DO SERVIÇO',
    decimal(cte.valorTotal),
    total,
  );
  campo(
    doc,
    xTotais,
    y + alturaComp / 2,
    larguraTotais,
    alturaComp / 2,
    'VALOR A RECEBER',
    decimal(cte.valorReceber),
    total,
  );
  y += alturaComp;

  y = faixa(doc, y, 'INFORMAÇÕES RELATIVAS AO IMPOSTO');
  y = linhaDeCampos(doc, y, [
    {
      largura: 76,
      rotulo: 'SITUAÇÃO TRIBUTÁRIA',
      valor: cte.icms.situacao ?? '',
    },
    {
      largura: 26,
      rotulo: 'BASE DE CÁLCULO',
      valor: opcional(cte.icms.base),
      alinhamento: 'right',
    },
    {
      largura: 20,
      rotulo: 'ALÍQ. ICMS',
      valor: opcional(cte.icms.aliquota),
      alinhamento: 'right',
    },
    {
      largura: 26,
      rotulo: 'VALOR ICMS',
      valor: opcional(cte.icms.valor),
      alinhamento: 'right',
    },
    {
      largura: 22,
      rotulo: '% RED. BC ICMS',
      valor: opcional(cte.icms.reducao),
      alinhamento: 'right',
    },
    {
      largura: W - 170,
      rotulo: 'ICMS ST',
      valor: opcional(cte.icms.st),
      alinhamento: 'right',
    },
  ]);

  // ---- Rodapé fixo: observações, modal e uso do emissor. O meio é dos
  // documentos, e o que não couber segue em folhas só de documentos.
  const rodoviario = cte.modal === '01';
  const alturaObs = 19;
  const alturaModal = rodoviario ? 3.6 + H : 0;
  const alturaEmissor = 13;
  const fundoDocs = FUNDO - 3.6 - alturaObs - alturaModal - alturaEmissor;
  let proximo = documentos(doc, cte, y, 0, fundoDocs);

  y = faixa(doc, fundoDocs, 'OBSERVAÇÕES');
  campoMultilinha(doc, MARGEM, y, W, alturaObs, '', cte.observacoes);
  y += alturaObs;
  if (rodoviario) {
    y = faixa(doc, y, 'DADOS ESPECÍFICOS DO MODAL RODOVIÁRIO');
    y = linhaDeCampos(doc, y, [
      { largura: 46, rotulo: 'RNTRC DA EMPRESA', valor: cte.rntrc ?? '' },
      {
        largura: W - 46,
        rotulo: '',
        valor:
          'ESTE CONHECIMENTO DE TRANSPORTE ATENDE À LEGISLAÇÃO DE TRANSPORTE RODOVIÁRIO EM VIGOR',
      },
    ]);
  }
  campoMultilinha(
    doc,
    MARGEM,
    y,
    W * 0.62,
    alturaEmissor,
    'USO EXCLUSIVO DO EMISSOR DO CT-E',
    '',
  );
  campoMultilinha(
    doc,
    MARGEM + W * 0.62,
    y,
    W * 0.38,
    alturaEmissor,
    'RESERVADO AO FISCO',
    cte.informacoesFisco ?? '',
  );

  while (proximo < cte.documentos.length) {
    doc.addPage();
    const yc = cabecalho(doc, cte, MARGEM, folhas);
    proximo = documentos(doc, cte, yc, proximo, FUNDO);
  }

  const ultima = doc.getNumberOfPages();
  const totalFolhas = ultima - primeira + 1;
  for (const f of folhas) {
    doc.setPage(f.pagina);
    doc.setFont(FONTE, 'normal');
    doc.setFontSize(7);
    doc.text(`${f.pagina - primeira + 1}/${totalFolhas}`, f.x, f.y, {
      align: 'center',
    });
  }
  const marca = cte.cancelado
    ? 'CT-e CANCELADO'
    : !cte.protocolo || cte.homologacao
      ? 'SEM VALOR FISCAL'
      : null;
  if (marca) {
    for (let p = primeira; p <= ultima; p++) {
      doc.setPage(p);
      carimbo(doc, marca);
    }
  }
}
