import type { AniversarianteImportar } from "@plataforma/contracts";
import { ANIVERSARIANTES_IMPORTACAO_MAX, diaMesValido } from "@plataforma/contracts";

export const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export const diaMesBr = (dia: number, mes: number) =>
  `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}`;

type Linha = AniversarianteImportar["linhas"][number];
export interface PlanilhaLida {
  linhas: Linha[];
  erros: string[];
}

const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** "12/05", "12/05/1990" ou data do Excel. O ano, se vier, é descartado aqui. */
export function lerDiaMes(valor: unknown): { dia: number; mes: number } | null {
  if (valor instanceof Date) return { dia: valor.getUTCDate(), mes: valor.getUTCMonth() + 1 };
  const m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?$/.exec(String(valor ?? "").trim());
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  return mes >= 1 && mes <= 12 && dia >= 1 && diaMesValido(dia, mes) ? { dia, mes } : null;
}

/** Linhas da planilha (a primeira é o cabeçalho) em registros para a API. */
export function lerLinhas(matriz: unknown[][]): PlanilhaLida {
  const cabecalho = (matriz[0] ?? []).map((c) => semAcento(String(c ?? "")));
  const coluna = (...nomes: string[]) => cabecalho.findIndex((c) => nomes.some((n) => c.startsWith(n)));
  const iNome = coluna("nome", "funcionario", "colaborador");
  const iData = coluna("data", "aniversario", "nascimento", "dia");
  const iSetor = coluna("setor", "departamento");
  if (iNome < 0 || iData < 0)
    return { linhas: [], erros: ["A primeira linha precisa ter as colunas Nome e Data (a coluna Setor é opcional)."] };

  const linhas: Linha[] = [];
  const erros: string[] = [];
  matriz.slice(1).forEach((l, i) => {
    const nome = String(l[iNome] ?? "").trim();
    if (!nome && !l[iData]) return;
    const data = lerDiaMes(l[iData]);
    if (nome.length < 2 || nome.length > 120) erros.push(`Linha ${i + 2}: nome vazio ou inválido.`);
    else if (!data) erros.push(`Linha ${i + 2} (${nome}): data inválida. Use dia/mês, como 12/05.`);
    else
      linhas.push({
        nome,
        ...data,
        setor: iSetor < 0 ? null : String(l[iSetor] ?? "").trim().slice(0, 60) || null,
      });
  });
  if (linhas.length > ANIVERSARIANTES_IMPORTACAO_MAX)
    return { linhas: [], erros: [`A planilha passa de ${ANIVERSARIANTES_IMPORTACAO_MAX} linhas.`] };
  return { linhas, erros };
}

export async function lerPlanilha(arquivo: File): Promise<PlanilhaLida> {
  const { default: ExcelJS } = await import("exceljs");
  const livro = new ExcelJS.Workbook();
  await livro.xlsx.load(await arquivo.arrayBuffer());
  const aba = livro.worksheets[0];
  const matriz: unknown[][] = [];
  aba?.eachRow({ includeEmpty: true }, (linha) => {
    const valores: unknown[] = [];
    for (let c = 1; c <= aba.columnCount; c++) {
      const celula = linha.getCell(c);
      valores.push(celula.value instanceof Date ? celula.value : celula.text);
    }
    matriz.push(valores);
  });
  return lerLinhas(matriz);
}

export async function baixarModelo() {
  const [{ default: ExcelJS }, { baixarLivro }] = await Promise.all([
    import("exceljs"),
    import("@/lib/relatorio-export"),
  ]);
  const livro = new ExcelJS.Workbook();
  const aba = livro.addWorksheet("Aniversariantes");
  aba.columns = [
    { header: "Nome", width: 40 },
    { header: "Data", width: 12 },
    { header: "Setor", width: 24 },
  ];
  // Texto: "12/05" digitado numa coluna comum vira data do ano corrente.
  aba.getColumn(2).numFmt = "@";
  aba.getRow(1).font = { bold: true };
  await baixarLivro(livro, "modelo-aniversariantes.xlsx");
}
