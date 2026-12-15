import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import ExcelJS from "exceljs";
import type {
  ConsultaVendasLinha,
  ConsultaVendasResultado,
} from "@plataforma/contracts";
import { arrayBufferParaBase64, baixarLivro, baixarLogo, inserirLogo } from "@/lib/relatorio-export";

/**
 * Exportação das Consultas de venda (PDF e Excel), montada no navegador a
 * partir do mesmo JSON que alimenta a tela — o servidor não gera arquivo.
 *
 * As consultas têm o mesmo formato de linha (entidade + até 12 meses + total +
 * média dos meses com movimento), então uma função serve todas; só mudam
 * título e o rótulo da primeira coluna.
 */

/**
 * Uma linha do arquivo. Os dois campos extras só existem nas consultas em
 * árvore (vendas por categoria): `nivel` é a profundidade, que vira
 * indentação, e `rotuloNivel` é o que a linha é ("Categoria", "Produto"...).
 *
 * São coisas separadas de propósito: a tela suprime o degrau da subcategoria
 * quando nenhum produto da categoria tem uma, e ali um produto aparece na
 * profundidade 1 sem deixar de ser produto.
 */
export interface LinhaExportavel extends ConsultaVendasLinha {
  nivel?: number;
  rotuloNivel?: string;
}

export interface ExportParams {
  resultado: Omit<ConsultaVendasResultado, "linhas"> & {
    linhas: LinhaExportavel[];
  };
  /** Título do relatório, ex.: "Vendas por Cliente". */
  titulo: string;
  /** Cabeçalho da coluna de identificação, ex.: "Cliente" ou "Produto". */
  rotuloEntidade: string;
  /** Nome fantasia da empresa ativa, impresso no cabeçalho do PDF. */
  empresaNome?: string | null;
  /** Caminho do logo da empresa ativa (`user.empresas[].logoUrl`) — PNG/JPEG. */
  logoUrl?: string | null;
  /**
   * O que os números são. `moeda` (padrão) sai com dois decimais; `quantidade`
   * é contagem de clientes, e sai inteira — na consulta de evolução as duas
   * aparecem, conforme o indicador escolhido.
   */
  formato?: "moeda" | "quantidade";
  /** Linhas extras de contexto no subtítulo, ex.: o indicador da evolução. */
  contextoExtra?: string[];
  /**
   * Cabeçalho da coluna que diz o que cada linha é (ex.: "Nível"). Presente,
   * o arquivo sai como árvore: descrição indentada e essa coluna preenchida
   * com o `rotuloNivel` de cada linha. Sem ela, uma planilha reordenada por
   * total misturaria categoria com produto, e quem somasse a coluna contaria
   * a mesma venda três vezes.
   */
  colunaNivel?: string;
  /** Mais de um vendedor no resultado: o PDF ganha a coluna Vendedor. */
  comVendedor?: boolean;
  /**
   * Só o Excel: presente, sai uma planilha por vendedor em vez de uma só. São
   * as linhas de primeiro nível do resultado inteiro, de onde vem o total de
   * cada vendedor — `resultado.linhas` pode trazer só o que está na tela.
   */
  linhasPorVendedor?: ConsultaVendasLinha[];
}

/** Moeda contábil do Excel: "R$" à esquerda da célula, valor à direita, zero como "-". */
const FORMATO_CONTABIL = '_("R$"* #,##0.00_);_("R$"* (#,##0.00);_("R$"* "-"??_);_(@_)';

/** Indentação da descrição no arquivo, proporcional ao nível do nó. */
const indentar = (l: LinhaExportavel) => "      ".repeat(l.nivel ?? 0);

/** Formatador dos valores conforme o formato do relatório. */
const formatador = (formato: ExportParams["formato"]) => (v: number) =>
  formato === "quantidade"
    ? v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })
    : v.toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

/** "Vendas por Cliente" -> "vendas-por-cliente" (sem acento nem espaço). */
const slug = (v: string) =>
  v
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Nome do arquivo: vendas-por-cliente-jan26-jul26-caroline.xlsx */
function nomeArquivo(
  { resultado, titulo }: ExportParams,
  extensao: "pdf" | "xlsx",
): string {
  const { colunas } = resultado;
  const partes = [slug(titulo)];
  if (colunas.length > 0) {
    partes.push(slug(colunas[0].label));
    if (colunas.length > 1) partes.push(slug(colunas[colunas.length - 1].label));
  }
  // Um vendedor entra no nome do arquivo; vários viram a contagem, senão o
  // nome do arquivo fica impronunciável (e estoura o limite do sistema).
  if (resultado.vendedores.length === 1) {
    partes.push(slug(resultado.vendedores[0].nome));
  } else if (resultado.vendedores.length > 1) {
    partes.push(`${resultado.vendedores.length}-vendedores`);
  }
  return `${partes.join("-")}.${extensao}`;
}

/** Linhas do subtítulo: o mesmo texto no PDF e na primeira aba do Excel. */
function descreverFiltros({ resultado, contextoExtra }: ExportParams): string[] {
  const linhas = [`Período: ${resultado.periodo.label}`];
  // O relatório precisa dizer de quem é o número. Até três nomes cabem no
  // subtítulo; acima disso, a contagem — a lista inteira empurraria a tabela
  // para a segunda página.
  const vendedores = resultado.vendedores;
  linhas.push(
    vendedores.length === 0
      ? "Vendedor: Todos"
      : vendedores.length <= 3
        ? `Vendedor: ${vendedores.map((v) => v.nome).join(", ")}`
        : `Vendedor: ${vendedores.length} selecionados`,
  );
  if (resultado.categoria) linhas.push(`Categoria: ${resultado.categoria.descricao}`);
  linhas.push(
    resultado.baseVendedor === "cliente"
      ? "Base: vendedor titular do cliente"
      : "Base: vendedor da nota",
  );
  return [...linhas, ...(contextoExtra ?? [])];
}

/**
 * PDF em paisagem — retrato não comporta as 12 colunas de mês mais o total
 * sem espremer os valores a ponto de quebrar a linha.
 */
export async function exportarConsultaPdf(params: ExportParams): Promise<void> {
  const { resultado, titulo, rotuloEntidade, empresaNome, comVendedor } = params;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const margem = 10;
  let y = margem;

  const logo = await baixarLogo(params.logoUrl);
  if (logo) {
    try {
      const dataUrl = `data:image/${logo.extensao};base64,${arrayBufferParaBase64(logo.buffer)}`;
      doc.addImage(dataUrl, logo.extensao.toUpperCase(), margem, margem - 2, 0, 12);
      y += 14;
    } catch {
      // logo corrompida ou formato que o jsPDF não embute: segue sem imagem.
    }
  }

  if (empresaNome) {
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(empresaNome, margem, y);
    y += 5;
  }
  doc.setFontSize(14);
  doc.setTextColor(0);
  doc.text(titulo, margem, y);
  y += 6;

  doc.setFontSize(8);
  doc.setTextColor(110);
  doc.text(descreverFiltros(params).join("   ·   "), margem, y);
  y += 2;
  doc.setTextColor(0);

  const valor = formatador(params.formato);
  const rotulosMes = resultado.colunas.map((c) => c.label);
  autoTable(doc, {
    startY: y + 2,
    head: [[rotuloEntidade, ...(comVendedor ? ["Vendedor"] : []), ...rotulosMes, "Total", "Média"]],
    body: resultado.linhas.map((l) => [
      indentar(l) + (l.codigo ? `${l.codigo} · ${l.descricao}` : l.descricao),
      ...(comVendedor ? [l.vendedor?.nome ?? ""] : []),
      ...l.valores.map(valor),
      valor(l.total),
      valor(l.media),
    ]),
    foot: [
      [
        "Total geral",
        ...(comVendedor ? [""] : []),
        ...resultado.totais.map(valor),
        valor(resultado.total),
        valor(resultado.media),
      ],
    ],
    styles: { fontSize: 6.5, cellPadding: 1 },
    headStyles: { fillColor: [40, 40, 40], fontSize: 6.5 },
    footStyles: { fillColor: [235, 235, 235], textColor: 0, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: comVendedor ? 46 : 62 },
      ...(comVendedor ? { 1: { cellWidth: 24 } } : {}),
      // Mês, total e média alinhados à direita: número em coluna estreita só
      // se lê comparado pela unidade.
      ...Object.fromEntries(
        Array.from({ length: rotulosMes.length + 2 }, (_, i) => [
          i + (comVendedor ? 2 : 1),
          { halign: "right" as const },
        ]),
      ),
    },
    margin: { left: margem, right: margem },
    // Numa árvore, a linha de categoria é o resumo das que vêm abaixo dela.
    // Sem peso diferente por nível o PDF vira uma parede de números em que
    // não se distingue o agrupamento do detalhe.
    didParseCell: ({ section, row, cell }) => {
      if (section !== "body" || !params.colunaNivel) return;
      const nivel = resultado.linhas[row.index]?.nivel ?? 0;
      if (nivel === 0) cell.styles.fontStyle = "bold";
      else if (nivel > 1) cell.styles.textColor = 110;
    },
  });

  doc.save(nomeArquivo(params, "pdf"));
}

/** O resultado recortado num vendedor, com os totais dele. */
function recortarVendedor(
  resultado: ExportParams["resultado"],
  raizes: ConsultaVendasLinha[],
  vendedor: NonNullable<ConsultaVendasLinha["vendedor"]>,
): ExportParams["resultado"] {
  const doVendedor = (l: ConsultaVendasLinha) => l.vendedor?.id === vendedor.id;
  const totais = resultado.colunas.map((_, i) =>
    raizes.filter(doVendedor).reduce((soma, l) => soma + l.valores[i], 0),
  );
  const total = totais.reduce((soma, v) => soma + v, 0);
  // Mesma média do servidor: só os meses com movimento entram no divisor.
  const meses = totais.filter((v) => v !== 0).length;
  return {
    ...resultado,
    vendedores: [{ id: vendedor.id ?? "", nome: vendedor.nome }],
    linhas: resultado.linhas.filter(doVendedor),
    totais,
    total,
    media: meses > 0 ? Math.round((total / meses) * 100) / 100 : 0,
  };
}

/**
 * Nome de planilha que o Excel aceita: até 31 caracteres, sem []:*?/\, sem
 * apóstrofo nas pontas e único no arquivo (sem diferenciar maiúsculas).
 */
export function nomeDePlanilha(nome: string, usados: Set<string>): string {
  const limpo =
    nome
      .replace(/[[\]:*?/\\]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[' ]+|[' ]+$/g, "") || "Vendedor";
  for (let n = 1; ; n++) {
    const sufixo = n === 1 ? "" : ` (${n})`;
    const candidato = limpo.slice(0, 31 - sufixo.length).replace(/[' ]+$/, "") + sufixo;
    if (!usados.has(candidato.toLowerCase())) {
      usados.add(candidato.toLowerCase());
      return candidato;
    }
  }
}

/**
 * Arquivo .xlsx da consulta. Com mais de um vendedor (`linhasPorVendedor`), uma
 * planilha para cada um, em ordem alfabética, cada qual com o total dele; senão,
 * uma planilha só.
 */
export async function exportarConsultaExcel(params: ExportParams): Promise<void> {
  const livro = await montarConsultaExcel(params, await baixarLogo(params.logoUrl));
  await baixarLivro(livro, nomeArquivo(params, "xlsx"));
}

/** Monta o livro, sem baixar — separado para poder ser conferido. */
export async function montarConsultaExcel(
  params: ExportParams,
  logo: Awaited<ReturnType<typeof baixarLogo>>,
): Promise<ExcelJS.Workbook> {
  const livro = new ExcelJS.Workbook();
  livro.creator = params.empresaNome ?? "Plataforma";
  livro.created = new Date();

  const raizes = params.linhasPorVendedor;
  if (!raizes) {
    escreverPlanilha(livro, "Consulta", params, logo);
    return livro;
  }
  const vendedores = new Map(
    raizes.flatMap((l) => (l.vendedor ? [[l.vendedor.id, l.vendedor] as const] : [])),
  );
  const usados = new Set<string>();
  for (const vendedor of [...vendedores.values()].sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR"),
  )) {
    const resultado = recortarVendedor(params.resultado, raizes, vendedor);
    // Na árvore o arquivo segue a busca da tela: vendedor sem linha visível
    // não ganha planilha vazia.
    if (resultado.linhas.length === 0) continue;
    escreverPlanilha(
      livro,
      nomeDePlanilha(vendedor.nome, usados),
      { ...params, resultado },
      logo,
    );
  }
  return livro;
}

/**
 * Planilha .xlsx com os valores como número (não texto) — a soma e o filtro
 * do Excel só funcionam assim. A formatação de moeda fica na célula.
 */
function escreverPlanilha(
  livro: ExcelJS.Workbook,
  nome: string,
  params: ExportParams,
  logo: Awaited<ReturnType<typeof baixarLogo>>,
): void {
  const { resultado, titulo, rotuloEntidade } = params;

  const arvore = !!params.colunaNivel;
  const rotulosMes = resultado.colunas.map((c) => c.label);
  const cabecalho = [
    rotuloEntidade,
    ...(arvore ? [params.colunaNivel as string] : []),
    "Código",
    ...rotulosMes,
    "Total",
    "Média",
  ];
  const corpo = resultado.linhas.map((l) => [
    indentar(l) + l.descricao,
    ...(arvore ? [l.rotuloNivel ?? ""] : []),
    l.codigo ?? "",
    ...l.valores,
    l.total,
    l.media,
  ]);
  const rodape = [
    "Total geral",
    ...(arvore ? [""] : []),
    "",
    ...resultado.totais,
    resultado.total,
    resultado.media,
  ];

  const aba = livro.addWorksheet(nome);
  // A formatação de moeda começa depois das colunas de texto: descrição,
  // código e — na árvore — o nível.
  const primeiraColunaNumerica = arvore ? 3 : 2;
  aba.columns = [
    { width: 45 },
    ...(arvore ? [{ width: 14 }] : []),
    { width: 14 },
    ...rotulosMes.map(() => ({ width: 15 })),
    { width: 17 },
    { width: 17 },
  ];

  // Quatro linhas no topo para a logo; sem ela, a tabela sobe.
  if (logo) {
    inserirLogo(livro, aba, logo);
    for (let i = 0; i < 4; i++) aba.addRow([]);
  }

  // Duas linhas de contexto antes da tabela: sem elas a planilha exportada
  // não diz de que período/vendedor ela é.
  aba.addRow([titulo]).font = { size: 14, bold: true };
  aba.addRow([descreverFiltros(params).join("   ·   ")]);
  aba.addRow([]);

  const linhaCab = aba.addRow(cabecalho);
  linhaCab.eachCell((cel) => {
    cel.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
  });

  const formatoNumero = params.formato === "quantidade" ? "#,##0" : FORMATO_CONTABIL;
  const escreverLinha = (valores: (string | number)[], negrito = false) => {
    const row = aba.addRow(valores);
    row.eachCell((cel, col) => {
      if (col > primeiraColunaNumerica && typeof cel.value === "number") cel.numFmt = formatoNumero;
      if (negrito) cel.font = { bold: true };
    });
  };
  corpo.forEach((l) => escreverLinha(l));
  escreverLinha(rodape, true);
}
