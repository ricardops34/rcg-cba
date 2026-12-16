"use client";

import { useMemo, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  ENTREGAS_MAX_DIAS,
  type FreteCarga,
  type FreteCliente,
  type FreteCte,
  type FreteMes,
  type FreteNota,
  type FreteNotaSemCte,
  type FretePapel,
  type FreteParceiro,
  type FreteTransportadora,
  type FretesResultado,
} from "@plataforma/contracts";
import { useAuthStore } from "@/stores/auth-store";
import { useFiltrosUrl } from "@/hooks/use-filtros-url";
import { useListaLocal } from "@/hooks/use-lista-local";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { documentoFiscal, moeda, numero, percentual } from "@/lib/formato";
import { exportarRelatorioExcel, type ColunaRelatorio } from "@/lib/relatorio-export";
import { PAPEIS_FRETE, PARCEIRO_DO_FRETE } from "@/lib/papel-frete";
import { periodoDoAtalho, type AtalhoPeriodo, type Periodo } from "@/lib/periodo-comparativo";
import { cn } from "@/lib/utils";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { AtalhosPeriodo, ehAtalho, Escolha } from "@/components/graficos/painel";
import { DocumentoRecebidoSheet } from "@/components/fiscal/documento-recebido-sheet";
import {
  NotasTransportadasSheet,
  notaDoCliente,
  type NotasTransportadasAlvo,
} from "@/components/fiscal/notas-transportadas-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** Uma definição só por coluna: serve à tela, à ordenação e ao Excel. */
type Coluna<T> = ColunaRelatorio<T> & { celula?: (l: T) => ReactNode; soExcel?: boolean };

const ABAS = {
  ctes: "CT-e",
  relacao: "CT-e × NF-e",
  transportadoras: "Por transportadora",
  clientes: "Por cliente",
  meses: "Por mês",
  semCte: "Notas sem CT-e",
} as const;
type Aba = keyof typeof ABAS;

/** Uma nota transportada e o CT-e dela, com a parte do frete que lhe cabe. */
interface NotaDoCte {
  cte: FreteCte;
  nota: FreteNota;
  vlrFrete: number | null;
}
/** O frete é repartido pelo valor das notas; sem o valor de alguma, não há como. */
const relacionar = (ctes: FreteCte[]): NotaDoCte[] =>
  ctes.flatMap((cte) =>
    cte.notas.map((nota) => ({
      cte,
      nota,
      vlrFrete:
        cte.notas.length === 1
          ? cte.vlrFrete
          : cte.vlrNotas && nota.valor !== null
            ? (cte.vlrFrete * nota.valor) / cte.vlrNotas
            : null,
    })),
  );

const PERIODO_PADRAO: AtalhoPeriodo = "tres";

const FILTROS = { todos: "Todos", repetidos: "Repetidos", semNota: "Sem nota" } as const;
type Filtro = keyof typeof FILTROS;
const passa = (c: FreteCte, f: Filtro) =>
  f === "todos" || (f === "repetidos" ? c.repetidoCom.length > 0 : !c.notas.some((n) => n.valor !== null));

const semAcento = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const mesBr = (mes: string) => `${mes.slice(5)}/${mes.slice(0, 4)}`;
const comSerie = (l: { numero: string; serie: string | null }) => (l.serie ? `${l.numero}/${l.serie}` : l.numero);
const municipioUf = (p: FreteParceiro | null | undefined) =>
  p?.municipio ? `${p.municipio}${p.uf ? ` - ${p.uf}` : ""}` : null;
const textoParceiro = (p: FreteParceiro | null) => `${p?.codigoErp ?? ""} ${p?.nome ?? ""} ${p?.municipio ?? ""}`;

/** Os clientes do CT-e, sem repetir. */
const parceiros = (notas: FreteNota[]) => [
  ...new Map(notas.flatMap((n) => (n.parceiro ? [[n.parceiro.id ?? n.parceiro.nome, n.parceiro] as const] : []))).values(),
];
const resumir = (itens: string[]) =>
  itens.length > 2 ? `${itens.slice(0, 2).join(", ")} e mais ${itens.length - 2}` : itens.join(", ");

const CARGA: Coluna<FreteCarga>[] = [
  { campo: "pesoKg", titulo: "Peso (kg)", valor: (l) => l.pesoKg, formato: "quantidade" },
  { campo: "volumes", titulo: "Volumes", valor: (l) => l.volumes, formato: "quantidade" },
  { campo: "cubagemM3", titulo: "Cubagem (m³)", valor: (l) => l.cubagemM3, formato: "quantidade" },
];
const FRETE_KG: Coluna<FreteCarga> = { campo: "freteKg", titulo: "R$/kg", valor: (l) => l.freteKg, formato: "moeda" };

/** O texto da célula quando a coluna não diz outro. */
function texto<T>(c: Coluna<T>, l: T): ReactNode {
  const v = c.valor(l);
  if (v === null || v === "") return "—";
  if (c.formato === "data") return dataCivilBr(String(v));
  if (typeof v === "string") return v;
  if (c.formato === "moeda") return moeda(v);
  if (c.formato === "percentual") return percentual(v);
  return numero(v);
}

function Lista<T>({
  colunas,
  linhas,
  tela,
  ...props
}: {
  colunas: Coluna<T>[];
  linhas: T[];
  tela: string;
  rowKey: (l: T) => string;
  isLoading: boolean;
  error: Error | null;
  onRowClick?: (l: T) => void;
  emptyMessage: string;
}) {
  const ordenacao = useMemo(() => Object.fromEntries(colunas.map((c) => [c.campo, c.valor])), [colunas]);
  const lista = useListaLocal(linhas, { tela, ordenacao });
  const visiveis = colunas
    .filter((c) => !c.soExcel)
    .map(
      (c): ColumnDef<T> => ({
        header: c.titulo,
        sortKey: c.campo,
        className: c.formato && c.formato !== "data" ? "text-right tabular-nums" : undefined,
        cell: (l) => (c.celula ? c.celula(l) : texto(c, l)),
      }),
    );
  return <EntityTable columns={visiveis} rows={lista.rows} storageKey={tela} {...props} {...lista.tabela} />;
}

/**
 * Administrativo > Fretes (15/12/2026): os CT-e pagos pela empresa, das vendas
 * ou das compras (filtro rápido de 16/12/2026). A API devolve o período inteiro; busca, filtros rápidos e
 * ordenação são aqui. A transportadora vai à API porque muda os resumos.
 */
export default function FretesPage() {
  const url = useFiltrosUrl();
  const [aba, setAba] = useState<Aba>(url.opcao("aba", Object.keys(ABAS) as Aba[]) ?? "ctes");
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>(url.opcao("filtro", Object.keys(FILTROS) as Filtro[]) ?? "todos");
  const [transportadora, setTransportadora] = useState<string | undefined>(url.texto("transportadora"));
  const [papel, setPapel] = useState<FretePapel>(
    url.opcao("papel", Object.keys(PAPEIS_FRETE) as FretePapel[]) ?? "venda",
  );
  // Nota sem CT-e só se confere na venda: o frete da compra pode ser do fornecedor.
  const abas = (Object.keys(ABAS) as Aba[]).filter((a) => papel !== "compra" || a !== "semCte");
  const rotuloAba = (a: Aba) => (a === "clientes" ? `Por ${PARCEIRO_DO_FRETE[papel].um}` : ABAS[a]);
  const [{ de, ate }, setPeriodo] = useState<Periodo>(() => {
    const padrao = periodoDoAtalho(PERIODO_PADRAO);
    return { de: url.data("de") ?? padrao.de, ate: url.data("ate") ?? padrao.ate };
  });
  const [cteId, setCteId] = useState<string | null>(null);
  const [notaId, setNotaId] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [notas, setNotas] = useState<NotasTransportadasAlvo | null>(null);
  const [exportando, setExportando] = useState(false);
  const usuario = useAuthStore((s) => s.user);
  const temPermissao = useAuthStore((s) => s.hasPermission);
  const podeExportar = temPermissao("fretes", "exportar");
  const abreCte = temPermissao("central-notas", "visualizar");
  const abreCliente = temPermissao("posicao-cliente", "visualizar");
  const abreNota = temPermissao("notas-saida", "visualizar");

  const periodoOk =
    !!de && !!ate && de <= ate && Date.parse(ate) - Date.parse(de) <= ENTREGAS_MAX_DIAS * 86_400_000;
  const consulta = useQuery({
    queryKey: ["fretes", de, ate, transportadora, papel],
    queryFn: () => apiFetch<FretesResultado>("/fretes", { query: { de, ate, transportadora, papel } }),
    enabled: periodoOk,
    placeholderData: keepPreviousData,
  });
  const r = consulta.data;

  const termo = semAcento(busca.trim());
  const acha = (...t: (string | null)[]) => !termo || semAcento(t.join(" ")).includes(termo);
  // A contagem dos filtros rápidos acompanha a busca.
  const doRecorte = (r?.ctes ?? []).filter((c) =>
    acha(c.numero, c.transportadoraNome, ...c.notas.flatMap((n) => [n.numero, textoParceiro(n.parceiro)])),
  );
  const ctes = doRecorte.filter((c) => passa(c, filtro));
  const relacao = relacionar(r?.ctes ?? []).filter((l) =>
    acha(l.cte.numero, l.cte.transportadoraNome, l.nota.numero, textoParceiro(l.nota.parceiro)),
  );
  const transportadoras = (r?.transportadoras ?? []).filter(
    (t) => (!transportadora || t.chave === transportadora) && acha(t.nome, t.documento),
  );
  const clientes = (r?.clientes ?? []).filter((c) => acha(textoParceiro(c.parceiro)));
  const meses = (r?.meses ?? []).filter((m) => acha(mesBr(m.mes)));
  const semCte = (r?.semCte ?? []).filter((n) =>
    acha(n.numero, n.transportadoraNome, textoParceiro(n.parceiro)),
  );

  const nomeCliente = (p: FreteParceiro | null, semNome = "—") =>
    p?.id && abreCliente ? (
      <button
        type="button"
        className="block max-w-72 text-left font-medium whitespace-normal underline-offset-4 hover:underline"
        onClick={(e) => {
          e.stopPropagation();
          setClienteId(p.id);
        }}
      >
        {p.nome}
      </button>
    ) : (
      <span className="block max-w-72 whitespace-normal">{p?.nome ?? semNome}</span>
    );
  const codigo = (v: string | null | undefined) => <span className="font-mono text-xs">{v || "—"}</span>;

  /** Total de notas que abre a cortina com as notas que o compõem. */
  const totalNotas = (valor: number | null, alvo: () => NotasTransportadasAlvo) =>
    valor ? (
      <button
        type="button"
        title="Ver as notas transportadas"
        className="text-primary underline-offset-4 hover:underline"
        onClick={(e) => {
          e.stopPropagation();
          setNotas({
            rotuloParceiros: papel === "venda" ? undefined : `Por ${PARCEIRO_DO_FRETE[papel].um}`,
            ...alvo(),
          });
        }}
      >
        {moeda(valor)}
      </button>
    ) : (
      moeda(valor)
    );

  const colunasCte: Coluna<FreteCte>[] = [
    { campo: "numero", titulo: "CT-e", valor: comSerie, celula: (c) => codigo(comSerie(c)) },
    { campo: "dtEmissao", titulo: "Emissão", valor: (c) => c.dtEmissao, formato: "data" },
    { campo: "transportadora", titulo: "Transportadora", valor: (c) => c.transportadoraNome },
    {
      campo: "notas",
      titulo: "Notas",
      valor: (c) => c.notas.map((n) => n.numero).join(", "),
      celula: (c) => (
        <span title={c.notas.map((n) => n.numero).join(", ")}>{resumir(c.notas.map((n) => n.numero)) || "—"}</span>
      ),
    },
    {
      campo: "cliente",
      titulo: "Razão Social",
      valor: (c) =>
        parceiros(c.notas)
          .map((p) => p.nome)
          .join("; "),
      celula: (c) => {
        const ps = parceiros(c.notas);
        return ps.length > 1 ? (
          <span title={ps.map((p) => p.nome).join("\n")}>
            {ps.length} {PARCEIRO_DO_FRETE[papel].varios}
          </span>
        ) : (
          nomeCliente(ps[0] ?? null)
        );
      },
    },
    {
      campo: "municipio",
      titulo: "Município",
      valor: (c) => resumir([...new Set(parceiros(c.notas).flatMap((p) => municipioUf(p) ?? []))]),
    },
    ...CARGA,
    {
      campo: "vlrNotas",
      titulo: "Vl. Notas",
      valor: (c) => c.vlrNotas,
      formato: "moeda",
      celula: (c) =>
        totalNotas(c.vlrNotas, () => ({ titulo: `CT-e ${comSerie(c)} · ${c.transportadoraNome}`, ctes: [c] })),
    },
    { campo: "vlrFrete", titulo: "Vl. Frete", valor: (c) => c.vlrFrete, formato: "moeda" },
    { campo: "percFrete", titulo: "Frete %", valor: (c) => c.percFrete, formato: "percentual" },
    FRETE_KG,
    {
      campo: "repetido",
      titulo: "Repetido com",
      valor: (c) => c.repetidoCom.join(", "),
      celula: (c) =>
        c.repetidoCom.length ? (
          <Badge
            variant="destructive"
            title="A mesma transportadora emitiu mais de um CT-e para as mesmas notas: confira antes de pagar"
          >
            {resumir(c.repetidoCom)}
          </Badge>
        ) : (
          "—"
        ),
    },
    { campo: "lancado", titulo: "No ERP", valor: (c) => (c.lancado ? "Lançado" : "Não lançado") },
  ];

  const colunasRelacao: Coluna<NotaDoCte>[] = [
    { campo: "cte", titulo: "CT-e", valor: (l) => comSerie(l.cte), celula: (l) => codigo(comSerie(l.cte)) },
    { campo: "dtEmissao", titulo: "Emissão", valor: (l) => l.cte.dtEmissao, formato: "data" },
    { campo: "transportadora", titulo: "Transportadora", valor: (l) => l.cte.transportadoraNome },
    {
      campo: "nota",
      titulo: "NF-e",
      valor: (l) => l.nota.numero,
      celula: (l) =>
        (l.nota.id && abreNota) || (l.nota.documentoId && abreCte) ? (
          <button
            type="button"
            className="font-mono text-xs text-primary underline-offset-4 hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              if (l.nota.id) setNotaId(l.nota.id);
              else setCteId(l.nota.documentoId ?? null);
            }}
          >
            {l.nota.numero}
          </button>
        ) : (
          codigo(l.nota.numero)
        ),
    },
    {
      campo: "codigoErp",
      titulo: "Código",
      valor: (l) => l.nota.parceiro?.codigoErp ?? null,
      celula: (l) => codigo(l.nota.parceiro?.codigoErp),
    },
    {
      campo: "cliente",
      titulo: "Razão Social",
      valor: (l) => l.nota.parceiro?.nome ?? null,
      celula: (l) => nomeCliente(l.nota.parceiro),
    },
    { campo: "municipio", titulo: "Município", valor: (l) => municipioUf(l.nota.parceiro) },
    { campo: "vlrNota", titulo: "Vl. Nota", valor: (l) => l.nota.valor, formato: "moeda" },
    { campo: "vlrFrete", titulo: "Vl. Frete", valor: (l) => l.vlrFrete, formato: "moeda" },
    {
      campo: "percFrete",
      titulo: "Frete %",
      valor: (l) => (l.vlrFrete !== null && l.nota.valor ? (l.vlrFrete / l.nota.valor) * 100 : null),
      formato: "percentual",
    },
    { campo: "notasDoCte", titulo: "Notas no CT-e", valor: (l) => l.cte.notas.length, formato: "quantidade" },
    { campo: "lancado", titulo: "No ERP", valor: (l) => (l.cte.lancado ? "Lançado" : "Não lançado") },
  ];

  const colunasTransportadora: Coluna<FreteTransportadora>[] = [
    {
      campo: "nome",
      titulo: "Transportadora",
      valor: (t) => t.nome,
      celula: (t) => (
        <span className="flex max-w-72 flex-col whitespace-normal">
          <span className="font-medium">{t.nome}</span>
          <span className="text-xs text-muted-foreground">{documentoFiscal(t.documento)}</span>
        </span>
      ),
    },
    { campo: "documento", titulo: "CNPJ", valor: (t) => documentoFiscal(t.documento, ""), soExcel: true },
    { campo: "ctes", titulo: "CT-e", valor: (t) => t.ctes, formato: "quantidade" },
    { campo: "notas", titulo: "Notas", valor: (t) => t.notas, formato: "quantidade" },
    ...CARGA,
    {
      campo: "vlrNotas",
      titulo: "Vl. Notas",
      valor: (t) => t.vlrNotas,
      formato: "moeda",
      celula: (t) =>
        totalNotas(t.vlrNotas, () => ({
          titulo: t.nome,
          ctes: (r?.ctes ?? []).filter((c) => c.transportadoraChave === t.chave),
        })),
    },
    { campo: "vlrFrete", titulo: "Vl. Frete", valor: (t) => t.vlrFrete, formato: "moeda" },
    { campo: "mediaCte", titulo: "Média por CT-e", valor: (t) => t.mediaCte, formato: "moeda" },
    { campo: "percFrete", titulo: "Frete %", valor: (t) => t.percFrete, formato: "percentual" },
    FRETE_KG,
    {
      campo: "repetidos",
      titulo: "Repetidos",
      valor: (t) => t.repetidos,
      formato: "quantidade",
      celula: (t) => (
        <span className={cn(t.repetidos > 0 && "font-semibold text-destructive")}>{numero(t.repetidos)}</span>
      ),
    },
  ];

  const colunasCliente: Coluna<FreteCliente>[] = [
    {
      campo: "codigoErp",
      titulo: "Código",
      valor: (c) => c.parceiro?.codigoErp ?? null,
      celula: (c) => codigo(c.parceiro?.codigoErp),
    },
    {
      campo: "cliente",
      titulo: "Razão Social",
      valor: (c) => c.parceiro?.nome ?? "Sem nota",
      celula: (c) => nomeCliente(c.parceiro, "Sem nota"),
    },
    { campo: "municipio", titulo: "Município", valor: (c) => municipioUf(c.parceiro) },
    { campo: "notas", titulo: "Notas", valor: (c) => c.notas, formato: "quantidade" },
    ...CARGA,
    {
      campo: "vlrNotas",
      titulo: "Vl. Notas",
      valor: (c) => c.vlrNotas,
      formato: "moeda",
      celula: (c) =>
        totalNotas(c.vlrNotas, () => ({
          titulo: c.parceiro?.nome ?? "Sem nota",
          ctes: r?.ctes ?? [],
          filtro: notaDoCliente(c),
        })),
    },
    { campo: "vlrFrete", titulo: "Vl. Frete", valor: (c) => c.vlrFrete, formato: "moeda" },
    { campo: "percFrete", titulo: "Frete %", valor: (c) => c.percFrete, formato: "percentual" },
    FRETE_KG,
  ];

  const colunasMes: Coluna<FreteMes>[] = [
    { campo: "mes", titulo: "Mês", valor: (m) => m.mes, celula: (m) => mesBr(m.mes) },
    { campo: "ctes", titulo: "CT-e", valor: (m) => m.ctes, formato: "quantidade" },
    ...CARGA,
    {
      campo: "vlrNotas",
      titulo: "Vl. Notas",
      valor: (m) => m.vlrNotas,
      formato: "moeda",
      celula: (m) =>
        totalNotas(m.vlrNotas, () => ({
          titulo: `CT-e de ${mesBr(m.mes)}`,
          ctes: (r?.ctes ?? []).filter((c) => c.dtEmissao.startsWith(m.mes)),
        })),
    },
    { campo: "vlrFrete", titulo: "Vl. Frete", valor: (m) => m.vlrFrete, formato: "moeda" },
    { campo: "percFrete", titulo: "Frete %", valor: (m) => m.percFrete, formato: "percentual" },
    FRETE_KG,
  ];

  const colunasSemCte: Coluna<FreteNotaSemCte>[] = [
    { campo: "numero", titulo: "Nota", valor: comSerie, celula: (n) => codigo(comSerie(n)) },
    { campo: "dtEmissao", titulo: "Emissão", valor: (n) => n.dtEmissao, formato: "data" },
    { campo: "dias", titulo: "Dias", valor: (n) => n.dias, formato: "quantidade" },
    {
      campo: "codigoErp",
      titulo: "Código",
      valor: (n) => n.parceiro?.codigoErp ?? null,
      celula: (n) => codigo(n.parceiro?.codigoErp),
    },
    {
      campo: "cliente",
      titulo: "Razão Social",
      valor: (n) => n.parceiro?.nome ?? null,
      celula: (n) => nomeCliente(n.parceiro),
    },
    { campo: "municipio", titulo: "Município", valor: (n) => municipioUf(n.parceiro) },
    { campo: "transportadora", titulo: "Transportadora", valor: (n) => n.transportadoraNome },
    { campo: "vlrNota", titulo: "Vl. Nota", valor: (n) => n.vlrNota, formato: "moeda" },
  ];

  const exportar = async () => {
    const empresa = usuario?.empresas.find((e) => e.empresaId === usuario.empresaAtivaId);
    const nomeTransportadora = r?.transportadoras.find((t) => t.chave === transportadora)?.nome;
    const gerar = <T,>(colunas: Coluna<T>[], linhas: T[]) =>
      exportarRelatorioExcel({
        titulo: `Fretes - ${rotuloAba(aba)}`,
        colunas,
        linhas,
        empresaNome: empresa?.nomeFantasia,
        logoUrl: empresa?.logoUrl,
        usuarioNome: usuario?.nome,
        filtros: [
          `Emissão: ${dataCivilBr(de)} a ${dataCivilBr(ate)}`,
          PAPEIS_FRETE[papel],
          ...(aba === "ctes" && filtro !== "todos" ? [`Situação: ${FILTROS[filtro]}`] : []),
          ...(transportadora ? [`Transportadora: ${nomeTransportadora ?? transportadora}`] : []),
          ...(busca.trim() ? [`Busca: ${busca.trim()}`] : []),
        ],
      });
    setExportando(true);
    try {
      if (aba === "ctes") await gerar(colunasCte, ctes);
      else if (aba === "relacao") await gerar(colunasRelacao, relacao);
      else if (aba === "transportadoras") await gerar(colunasTransportadora, transportadoras);
      else if (aba === "clientes") await gerar(colunasCliente, clientes);
      else if (aba === "meses")
        await gerar(
          colunasMes.map((c) => (c.campo === "mes" ? { ...c, valor: (m: FreteMes) => mesBr(m.mes) } : c)),
          meses,
        );
      else if (aba === "semCte") await gerar(colunasSemCte, semCte);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o arquivo.");
    } finally {
      setExportando(false);
    }
  };

  const vazia = { ctes, relacao, transportadoras, clientes, meses, semCte }[aba].length === 0;
  const estado = { isLoading: consulta.isLoading, error: consulta.error };
  const irParaCtes = (f: Filtro) => {
    setFiltro(f);
    setAba("ctes");
  };

  return (
    <div className="space-y-4">
      <CrudHeader
        search={busca}
        onSearchChange={setBusca}
        placeholder={`Buscar CT-e, nota, ${PARCEIRO_DO_FRETE[papel].um} ou transportadora...`}
        onRefresh={() => void consulta.refetch()}
        isRefreshing={consulta.isFetching}
        actions={
          <>
            {podeExportar && (
              <Button variant="outline" disabled={exportando || vazia} onClick={() => void exportar()}>
                {exportando ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
                Excel
              </Button>
            )}
            <FiltersPopover
              active={!!transportadora || !ehAtalho(PERIODO_PADRAO, { de, ate })}
              onClear={() => {
                setPeriodo(periodoDoAtalho(PERIODO_PADRAO));
                setTransportadora(undefined);
              }}
            >
              <div className="space-y-2">
                <FieldLabel htmlFor="fretes-de">Emissão de</FieldLabel>
                <Input id="fretes-de" type="date" value={de} onChange={(e) => setPeriodo({ de: e.target.value, ate })} />
              </div>
              <div className="space-y-2">
                <FieldLabel htmlFor="fretes-ate">até</FieldLabel>
                <Input id="fretes-ate" type="date" value={ate} onChange={(e) => setPeriodo({ de, ate: e.target.value })} />
              </div>
              {!periodoOk && (
                <p className="text-xs text-destructive">Informe um período válido, de até um ano.</p>
              )}
              <div className="space-y-2">
                <FieldLabel>Transportadora</FieldLabel>
                <Select
                  value={transportadora ?? "none"}
                  onValueChange={(v) => setTransportadora(v === "none" ? undefined : v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Todas</SelectItem>
                    {(r?.transportadoras ?? []).map((t) => (
                      <SelectItem key={t.chave} value={t.chave}>
                        {t.nome}
                      </SelectItem>
                    ))}
                    {transportadora && !r?.transportadoras.some((t) => t.chave === transportadora) && (
                      <SelectItem value={transportadora}>Sem CT-e no período</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </FiltersPopover>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)} className="max-w-full overflow-x-auto">
          <TabsList>
            {abas.map((a) => (
              <TabsTrigger key={a} value={a}>
                {rotuloAba(a)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Escolha
          opcoes={PAPEIS_FRETE}
          valor={papel}
          onChange={(p) => {
            setPapel(p);
            if (p === "compra" && aba === "semCte") setAba("ctes");
          }}
        />
        <AtalhosPeriodo periodo={{ de, ate }} onChange={setPeriodo} />
        {aba === "ctes" && (
          <QuickFilterGroup>
            {(Object.keys(FILTROS) as Filtro[]).map((f) => {
              const n = r ? doRecorte.filter((c) => passa(c, f)).length : undefined;
              return (
                <QuickFilterButton key={f} active={filtro === f} onClick={() => setFiltro(f)}>
                  {FILTROS[f]}
                  {n !== undefined && (
                    <span
                      className={cn(
                        "ml-1 tabular-nums",
                        f === "repetidos" && n > 0 ? "font-semibold text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {numero(n)}
                    </span>
                  )}
                </QuickFilterButton>
              );
            })}
          </QuickFilterGroup>
        )}
        <span className="text-xs text-muted-foreground">
          Emissão de {dataCivilBr(de)} até {dataCivilBr(ate)}
          {r && (
            <>
              {" · "}Frete {moeda(r.vlrFrete)}
              {r.percFrete !== null && (
                <>
                  {" · "}
                  {percentual(r.percFrete)} das notas transportadas (
                  {totalNotas(r.vlrNotas, () => ({
                    titulo: `Todos os CT-e de ${dataCivilBr(de)} até ${dataCivilBr(ate)}`,
                    ctes: r.ctes,
                  }))}
                  )
                </>
              )}
            </>
          )}
        </span>
      </div>

      {aba === "relacao" && (
        <p className="text-xs text-muted-foreground">
          Uma linha por NF-e transportada. O frete do CT-e com mais de uma nota é repartido pelo valor de cada uma.
        </p>
      )}
      {aba === "clientes" && (
        <p className="text-xs text-muted-foreground">
          CT-e com mais de uma nota: frete, peso e volumes são repartidos pelo valor de cada nota.
        </p>
      )}
      {aba === "semCte" && (
        <p className="text-xs text-muted-foreground">
          Notas de venda com frete por conta da empresa e transportadora informada, sem CT-e recebido na Central de Notas.
        </p>
      )}

      {aba === "ctes" && (
        <Lista
          tela="administrativo-fretes-ctes"
          colunas={colunasCte}
          linhas={ctes}
          rowKey={(c) => c.id}
          onRowClick={abreCte ? (c) => setCteId(c.id) : undefined}
          emptyMessage="Nenhum CT-e pago pela empresa nesta situação e período."
          {...estado}
        />
      )}
      {aba === "relacao" && (
        <Lista
          tela="administrativo-fretes-relacao"
          colunas={colunasRelacao}
          linhas={relacao}
          rowKey={(l) => `${l.cte.id}-${l.nota.id ?? l.nota.numero}`}
          onRowClick={abreCte ? (l) => setCteId(l.cte.id) : undefined}
          emptyMessage="Nenhuma nota transportada em CT-e pago pela empresa no período."
          {...estado}
        />
      )}
      {aba === "transportadoras" && (
        <Lista
          tela="administrativo-fretes-transportadoras"
          colunas={colunasTransportadora}
          linhas={transportadoras}
          rowKey={(t) => t.chave}
          onRowClick={(t) => {
            setTransportadora(t.chave);
            irParaCtes("todos");
          }}
          emptyMessage="Nenhum CT-e pago pela empresa no período."
          {...estado}
        />
      )}
      {aba === "clientes" && (
        <Lista
          tela="administrativo-fretes-clientes"
          colunas={colunasCliente}
          linhas={clientes}
          rowKey={(c) => c.chave}
          emptyMessage="Nenhum CT-e pago pela empresa no período."
          {...estado}
        />
      )}
      {aba === "meses" && (
        <Lista
          tela="administrativo-fretes-meses"
          colunas={colunasMes}
          linhas={meses}
          rowKey={(m) => m.mes}
          emptyMessage="Nenhum CT-e pago pela empresa no período."
          {...estado}
        />
      )}
      {aba === "semCte" && (
        <Lista
          tela="administrativo-fretes-sem-cte"
          colunas={colunasSemCte}
          linhas={semCte}
          rowKey={(n) => n.notaId}
          onRowClick={abreNota ? (n) => setNotaId(n.notaId) : undefined}
          emptyMessage="Nenhuma nota sem CT-e no período."
          {...estado}
        />
      )}

      <DocumentoRecebidoSheet
        id={cteId}
        onOpenChange={(aberto) => !aberto && setCteId(null)}
        onAlterado={() => void consulta.refetch()}
      />
      <NotasTransportadasSheet alvo={notas} onOpenChange={(aberto) => !aberto && setNotas(null)} />
      <NotaSaidaSheet id={notaId} onOpenChange={(aberto) => !aberto && setNotaId(null)} />
      <PosicaoClienteSheet clienteId={clienteId} onOpenChange={(aberto) => !aberto && setClienteId(null)} />
    </div>
  );
}
