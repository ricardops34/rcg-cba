import type { jsPDF } from 'jspdf';
import { qrCode } from './dacte-pdf';
import type { DanfseDados, DanfseParte } from './danfse-dados';
import { LOGO_NFSE } from './danfse-logo';

/**
 * DANFSe padrão v2.1 — NT 008 SE/CGNFS-e v1.03, Anexo I: A4 retrato, sempre em
 * uma página, com as medidas do item 2.4.5. Os blocos que a norma deixa
 * suprimir viram uma linha, e o espaço vai para a descrição do serviço e as
 * informações complementares. O canhoto é opcional e não é desenhado.
 *
 * Arial e Microsoft Sans Serif não podem ir embutidas no PDF (licença); sai em
 * Helvetica, a equivalente que todo leitor de PDF tem.
 */
const FONTE = 'helvetica';
const BORDA = 1.7;
const X0 = 3;
const LARGURA = 204;
/** As 4 colunas do formulário e a largura de cada uma. */
const COL = [3, 54.1, 105.1, 156.2];
const LC = 50.9;
/** Recuo do texto dentro da coluna. */
const R = 1.9;
const LINHA = 6.45;
const FAIXA = 3.2;
const ENTRELINHA = 2.8;
const FIM = 297 - BORDA - 1;
/** Milímetros em um ponto. */
const PT = 0.3528;
const PARAGRAFO = { lineHeightFactor: ENTRELINHA / (7 * PT) };

type Campo = [coluna: number, rotulo: string, valor: string, vao?: number];

/** Só o que a fonte padrão do PDF tem: um caractere de fora embaralha a linha toda. */
const limpo = (v: string) =>
  v
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00a0]/g, ' ')
    .replace(/[‐-‒]/g, '-')
    .replace(
      /[^\n\x20-\x7e¡-ÿ–—‘’“”•…€]/g,
      (c) =>
        c.normalize('NFKD').replace(/[^\x20-\x7e]/g, '') ||
        (c < ' ' ? '' : '?'),
    );

function fonte(doc: jsPDF, estilo: 'bold' | 'normal', tamanho: number) {
  doc.setFont(FONTE, estilo);
  doc.setFontSize(tamanho);
}

/** Corta na largura, com reticências. */
function caber(doc: jsPDF, valor: string, largura: number) {
  let t = limpo(valor).replace(/\s+/g, ' ').trim();
  if (doc.getTextWidth(t) <= largura) return t;
  while (t && doc.getTextWidth(`${t}...`) > largura) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** Quebra em até `maximo` linhas, com reticências na última. */
function quebrar(
  doc: jsPDF,
  valor: string,
  maximo: number,
  largura = LARGURA - 2 * R,
): string[] {
  const partir = (t: string) => doc.splitTextToSize(t, largura) as string[];
  const t = limpo(valor).trim();
  let linhas = partir(t);
  // Antes de cortar, troca as quebras de linha do emitente por espaço.
  if (linhas.length > maximo) linhas = partir(t.replace(/\s+/g, ' '));
  if (linhas.length <= maximo) return linhas;
  const fim = linhas.slice(0, maximo);
  const ultima = fim.length - 1;
  // Com a linha seguinte junto, `caber` sempre corta e põe as reticências.
  fim[ultima] = caber(doc, `${fim[ultima]} ${linhas[maximo]}`, largura);
  if (!fim[ultima].endsWith('...')) fim[ultima] += '...';
  return fim;
}

function cinza(doc: jsPDF, x: number, y: number, l: number, a: number) {
  doc.setFillColor(242, 242, 242);
  doc.rect(x, y, l, a, 'F');
}

function divisoria(doc: jsPDF, y: number) {
  doc.setLineWidth(0.5 * PT);
  doc.line(X0, y, X0 + LARGURA, y);
}

function linha(doc: jsPDF, y: number, campos: Campo[], rotulo = 6) {
  for (const [coluna, titulo, valor, vao = 1] of campos) {
    const x = COL[coluna] + R;
    fonte(doc, 'bold', rotulo);
    doc.text(titulo, x, y + 2.4);
    fonte(doc, 'normal', 7);
    doc.text(caber(doc, valor, (vao - 1) * 51.05 + LC - R - 0.5), x, y + 5.3);
  }
  return y + LINHA;
}

function tituloBloco(doc: jsPDF, y: number, titulo: string) {
  cinza(doc, X0, y, LC, LINHA - 0.3);
  divisoria(doc, y);
  fonte(doc, 'bold', 7);
  doc.text(titulo, X0 + R, y + 2.6);
}

/** O bloco suprimido: uma linha só, centralizada (notas 2 a 4). */
function faixa(doc: jsPDF, y: number, texto: string) {
  divisoria(doc, y);
  fonte(doc, 'normal', 7);
  doc.text(texto, 105, y + 2.5, { align: 'center' });
  return y + FAIXA;
}

function cabecalho(doc: jsPDF, d: DanfseDados) {
  cinza(doc, X0, 3, LARGURA, 11.6);
  doc.addImage(LOGO_NFSE, 'PNG', 4.9, 4.7, 40, 8.1, 'logo-nfse', 'FAST');
  fonte(doc, 'bold', 9);
  doc.text('DANFSe v2.1', 105, 6.4, { align: 'center' });
  doc.text('Documento Auxiliar da NFS-e', 105, 10, { align: 'center' });
  if (d.homologacao) {
    doc.setTextColor(255, 0, 0);
    doc.text('NFS-e SEM VALIDADE JURÍDICA', 105, 13.6, { align: 'center' });
    doc.setTextColor(0, 0, 0);
  }
  const x = COL[3] + R;
  const largura = LC - R - 0.5;
  fonte(doc, 'normal', 8);
  const municipio = doc.splitTextToSize(
    limpo(`Município: ${d.municipio}`),
    largura,
  ) as string[];
  if (municipio.length > 2)
    municipio[1] = caber(doc, municipio.slice(1).join(' '), largura);
  doc.text(municipio.slice(0, 2), x, 5.8, { lineHeightFactor: 1.05 });
  fonte(doc, 'normal', 6);
  doc.text(`Ambiente Gerador: ${d.ambienteGerador}`, x, 11.7);
  doc.text(`Tipo de Ambiente: ${d.tipoAmbiente}`, x, 14);
}

function identificacao(doc: jsPDF, d: DanfseDados) {
  divisoria(doc, 14.8);
  linha(doc, 14.8, [[0, 'CHAVE DE ACESSO DA NFS-e', d.chave, 3]], 7);
  linha(
    doc,
    22.7,
    [
      [0, 'NÚMERO DA NFS-e', d.numero],
      [1, 'COMPETÊNCIA DA NFS-e', d.competencia],
      [2, 'DATA E HORA DA EMISSÃO DA NFS-e', d.emissao],
    ],
    7,
  );
  linha(
    doc,
    29.6,
    [
      [0, 'NÚMERO DA DPS', d.numeroDps],
      [1, 'SÉRIE DA DPS', d.serieDps],
      [2, 'DATA E HORA DA EMISSÃO DA DPS', d.emissaoDps],
    ],
    7,
  );
  cinza(doc, X0, 36.5, LC, 6.7);
  linha(
    doc,
    36.5,
    [
      [0, 'EMITENTE DA NFS-e', d.emitente],
      [1, 'SITUAÇÃO DA NFS-e', d.situacao],
      [2, 'FINALIDADE', d.finalidade],
    ],
    7,
  );
  qrCode(
    doc,
    `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${d.chave}`,
    174.8,
    16.7,
    15.4,
  );
  fonte(doc, 'normal', 6);
  doc.text(
    [
      'A autenticidade desta NFS-e pode ser verificada',
      'pela leitura deste código QR ou pela consulta da',
      'chave de acesso no portal nacional da NFS-e',
    ],
    158.1,
    35.6,
  );
  return 43.4;
}

function parte(
  doc: jsPDF,
  y: number,
  titulo: string,
  p: DanfseParte,
  comInscricao = true,
) {
  tituloBloco(doc, y, titulo);
  if (comInscricao)
    linha(doc, y, [[2, 'Indicador Municipal (Inscrição)', p.inscricao]]);
  y = linha(doc, y, [
    [1, 'CNPJ / CPF / NIF', p.documento],
    [3, 'Telefone', p.telefone],
  ]);
  y = linha(doc, y, [
    [0, 'Nome / Nome Empresarial', p.nome, 2],
    [2, 'Município / Sigla UF', p.municipio],
    [3, 'Código IBGE / CEP', p.ibgeCep],
  ]);
  linha(doc, y, [[2, 'E-mail', p.email, 2]]);
  // O endereço comprido segue na linha de baixo, e o bloco cresce.
  const x = X0 + R;
  fonte(doc, 'bold', 6);
  doc.text('Endereço', x, y + 2.4);
  fonte(doc, 'normal', 7);
  const endereco = quebrar(doc, p.endereco, 2, 2 * LC - R - 0.5);
  doc.text(endereco, x, y + 5.3, PARAGRAFO);
  return y + LINHA + (endereco.length - 1) * ENTRELINHA;
}

/** Da tributação municipal ao valor total; devolve onde terminou. */
function tributosETotais(doc: jsPDF, y: number, d: DanfseDados) {
  const { iss, federal, ibsCbs, simples, total } = d;
  if (iss) {
    tituloBloco(doc, y, 'TRIBUTAÇÃO MUNICIPAL (ISSQN)');
    y = linha(doc, y, [
      [1, 'Tipo de Tributação do ISSQN', iss.tributacao],
      [
        2,
        'Município / Sigla UF / País de Incidência do ISSQN',
        iss.incidencia,
        2,
      ],
    ]);
    if (iss.regime) {
      y = linha(doc, y, [
        [0, 'Regime Especial de Tributação do ISSQN', iss.regime.especial],
        [1, 'Tipo de Imunidade do ISSQN', iss.regime.imunidade],
        [2, 'Suspensão da Exigibilidade do ISSQN', iss.regime.suspensao],
        [3, 'Número Processo Suspensão', iss.regime.processo],
      ]);
    }
    y = linha(doc, y, [
      [0, 'Benefício Municipal', iss.beneficio],
      [1, 'Cálculo do BM', iss.calculoBeneficio],
      [2, 'Total de Ajustes (Deduções/Reduções)', iss.ajustes],
      [3, 'Desconto Incondicionado', iss.descontoIncondicionado],
    ]);
    y = linha(doc, y, [
      [0, 'BC ISSQN', iss.base],
      [1, 'Alíquota Aplicada', iss.aliquota],
      [2, 'Retenção do ISSQN', iss.retencao],
      [3, 'ISSQN Apurado', iss.valor],
    ]);
  } else {
    y = faixa(
      doc,
      y,
      'TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN',
    );
  }

  tituloBloco(doc, y, 'TRIBUTAÇÃO FEDERAL (EXCETO CBS)');
  y = linha(doc, y, [
    [1, 'IRRF', federal.irrf],
    [2, 'Contribuição Previdenciária - Retida', federal.previdencia],
    [3, 'Contribuições Sociais - Retidas', federal.contribuicoes],
  ]);
  if (federal.proprias) {
    y = linha(doc, y, [
      [0, 'PIS - Débito Apuração Própria', federal.proprias.pis],
      [1, 'COFINS - Débito Apuração Própria', federal.proprias.cofins],
      [2, 'Descrição Contrib. Sociais - Retidas', federal.proprias.retencao, 2],
    ]);
  }

  tituloBloco(doc, y, 'TRIBUTAÇÃO IBS / CBS');
  y = linha(doc, y, [
    [1, 'CST / cClassTrib', ibsCbs.classificacao],
    [
      2,
      'Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF',
      ibsCbs.operacao,
      2,
    ],
  ]);
  y = linha(doc, y, [
    [0, 'Ajustes da Base de Cálculo', ibsCbs.ajustes],
    [1, 'Base de Cálculo Após Ajustes', ibsCbs.base],
    [2, 'Red. Alíquota IBS / Red. Alíquota CBS', ibsCbs.reducoes],
    [3, 'Alíquota - IBS UF / IBS Mun', ibsCbs.aliquotas],
  ]);
  y = linha(doc, y, [
    [0, 'Alíq. Efetiva Municipal - IBS', ibsCbs.efetivaMun],
    [1, 'Valor Apurado Municipal - IBS', ibsCbs.valorMun],
    [2, 'Alíq. Efetiva Estadual - IBS', ibsCbs.efetivaUf],
    [3, 'Valor Apurado Estadual - IBS', ibsCbs.valorUf],
  ]);
  y = linha(doc, y, [
    [0, 'Valor Total Apurado - IBS', ibsCbs.valorIbs],
    [1, 'Alíquota - CBS', ibsCbs.aliquotaCbs],
    [2, 'Alíquota Efetiva - CBS', ibsCbs.efetivaCbs],
    [3, 'Valor Total Apurado - CBS', ibsCbs.valorCbs],
  ]);

  if (simples) {
    tituloBloco(doc, y, 'SIMPLES NACIONAL');
    y = linha(doc, y, [
      [1, 'Receita Bruta no Simples Nacional', simples.receita],
    ]);
    const t = simples.tributos;
    if (t) {
      y = linha(doc, y, [
        [0, 'Alíq. Total do IBS no Simples Nacional', t.aliquotaIbs],
        [1, 'Valor Apurado do IBS no Simples Nacional', t.valorIbs],
        [2, 'Alíq. da CBS no Simples Nacional', t.aliquotaCbs],
        [3, 'Valor Apurado da CBS no Simples Nacional', t.valorCbs],
      ]);
    }
  }

  tituloBloco(doc, y, 'VALOR TOTAL DA NFS-e');
  linha(doc, y, [[1, 'VALOR DA OPERAÇÃO / SERVIÇO', total.servico]], 7);
  y = linha(doc, y, [
    [2, 'Desconto Incondicionado', total.descontoIncondicionado],
    [3, 'Desconto Condicionado', total.descontoCondicionado],
  ]);
  cinza(doc, COL[3], y, LC, LINHA - 0.2);
  linha(
    doc,
    y,
    [
      [1, 'VALOR LÍQUIDO DA NFS-e', total.liquido],
      [3, 'VALOR LÍQUIDO DA NFS-e + IBS/CBS', total.liquidoComIbsCbs],
    ],
    7,
  );
  return linha(doc, y, [
    [0, 'Total das Retenções (ISSQN / Federais)', total.retencoes],
    [2, 'Total do IBS/CBS', total.ibsCbs],
  ]);
}

/** A altura do que `tributosETotais` vai desenhar. */
const alturaTributos = ({ iss, federal, simples }: DanfseDados) =>
  (iss ? (iss.regime ? 4 : 3) * LINHA : FAIXA) +
  (federal.proprias ? 2 : 1) * LINHA +
  4 * LINHA +
  (simples ? (simples.tributos ? 2 : 1) * LINHA : 0) +
  2 * LINHA;

/** Desenha o DANFSe na folha atual. */
export function desenharDanfse(doc: jsPDF, d: DanfseDados) {
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  // Marca d'água primeiro, para o texto ficar legível por cima (2.5.1 e 2.5.2).
  if (d.marca) {
    fonte(doc, 'bold', 90);
    doc.setTextColor(166, 166, 166);
    const meia = (doc.getTextWidth(d.marca) / 2) * Math.SQRT1_2;
    doc.text(d.marca, 105 - meia + 8, 148.5 + meia + 8, { angle: 45 });
    doc.setTextColor(0, 0, 0);
  }
  cabecalho(doc, d);
  let y = identificacao(doc, d);

  y = parte(doc, y, 'PRESTADOR / FORNECEDOR', d.prestador);
  y = linha(doc, y, [
    [0, 'Simples Nacional na Data de Competência', d.regime.simples],
    [1, 'Regime de Apuração Tributária pelo SN', d.regime.apuracao, 2],
    [3, 'Reg. Apur. Tributária pelo SN para IBS/CBS', d.regime.apuracaoIbsCbs],
  ]);
  y = d.tomador
    ? parte(doc, y, 'TOMADOR / ADQUIRENTE', d.tomador)
    : faixa(doc, y, 'TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');
  y = d.destinatario
    ? parte(doc, y, 'DESTINATÁRIO DA OPERAÇÃO', d.destinatario, false)
    : faixa(
        doc,
        y,
        d.destinatarioEhTomador
          ? 'O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO'
          : 'DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e',
      );
  y = d.intermediario
    ? parte(doc, y, 'INTERMEDIÁRIO DA OPERAÇÃO', d.intermediario)
    : faixa(doc, y, 'INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e');

  const { servico } = d;
  tituloBloco(doc, y, 'SERVIÇO PRESTADO');
  y = linha(doc, y, [
    [1, 'Código de Tributação Nacional / Municipal', servico.tributacao],
    [2, 'Código da NBS', servico.nbs],
    [3, 'Local da Prestação / Sigla UF / País', servico.local],
  ]);
  doc.text(
    caber(doc, servico.descricaoCodigo, LARGURA - 2 * R),
    X0 + R,
    y + 2.6,
  );
  y += 3.9;
  if (servico.atividadeSimples) {
    const rotulo = 'Código da Atividade do Simples Nacional';
    y = linha(doc, y, [[0, rotulo, servico.atividadeSimples, 4]]);
  }
  fonte(doc, 'bold', 6);
  doc.text('Descrição do Serviço', X0 + R, y + 2.4);
  y += 5.3;

  // O que sobra da página é dividido entre os dois textos livres. Os itens
  // fixos das informações complementares têm de sair inteiros; quem cede é o
  // texto do contribuinte e, por último, a descrição.
  fonte(doc, 'normal', 7);
  const { contribuinte, itens, totaisTributos } = d.informacoes;
  // 1,9 fecha a descrição; 5,6 vai do alto das informações à 1ª linha delas.
  const livres =
    Math.floor((FIM - y - 1.9 - alturaTributos(d) - 5.6) / ENTRELINHA) + 2;
  const fixos = quebrar(
    doc,
    [...itens, totaisTributos].join(' | '),
    livres - 1 - (contribuinte ? 1 : 0),
  );
  const descricao = quebrar(
    doc,
    servico.descricao,
    Math.max(1, livres - fixos.length - (contribuinte ? 2 : 0)),
  );
  doc.text(descricao, X0 + R, y, PARAGRAFO);
  y += (descricao.length - 1) * ENTRELINHA + 1.9;

  y = tributosETotais(doc, y, d);

  divisoria(doc, y);
  fonte(doc, 'bold', 7);
  doc.text('INFORMAÇÕES COMPLEMENTARES', X0 + R, y + 2.6);
  fonte(doc, 'normal', 7);
  const infos = contribuinte
    ? quebrar(
        doc,
        `Inf. Cont.: ${contribuinte}`,
        Math.max(1, livres - descricao.length - fixos.length),
      )
    : [];
  doc.text([...infos, ...fixos], X0 + R, y + 5.6, PARAGRAFO);

  doc.setLineWidth(PT);
  doc.rect(BORDA, BORDA, 210 - BORDA * 2, 297 - BORDA * 2);
}
