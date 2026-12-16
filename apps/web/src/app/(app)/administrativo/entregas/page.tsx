"use client";

import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  ENTREGA_FASES,
  ENTREGA_FASE_LABEL,
  ENTREGAS_MAX_DIAS,
  SITUACAO_ENTREGA_LABEL,
  type EntregaFase,
  type EntregaLinha,
  type EntregaTransportadora,
  type EntregasResultado,
} from "@plataforma/contracts";
import { useAuthStore } from "@/stores/auth-store";
import { useFiltrosUrl } from "@/hooks/use-filtros-url";
import { useListaLocal } from "@/hooks/use-lista-local";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { documentoFiscal, moeda, numero, percentual } from "@/lib/formato";
import {
  periodoComparado,
  periodoDoAtalho,
  type AtalhoPeriodo,
  type Comparacao,
  type Periodo,
} from "@/lib/periodo-comparativo";
import { exportarRelatorioExcel, type ColunaRelatorio } from "@/lib/relatorio-export";
import { cn } from "@/lib/utils";
import { BadgeEntrega } from "@/components/comercial/entrega-nota";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { EntregasDashboard } from "@/components/fiscal/entregas-dashboard";
import { AtalhosPeriodo, ehAtalho, SelecaoComparacao } from "@/components/graficos/painel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Filtro = EntregaFase | "atrasadas" | "todas";
const FILTROS: { valor: Filtro; rotulo: string }[] = [
  ...ENTREGA_FASES.map((f) => ({ valor: f as Filtro, rotulo: ENTREGA_FASE_LABEL[f] })),
  { valor: "atrasadas", rotulo: "Atrasadas" },
  { valor: "todas", rotulo: "Todas" },
];

/** Atrasada que ainda dá para cobrar: a entregue fora do prazo fica no resumo. */
const atrasadaAberta = (l: EntregaLinha) => l.atrasada && l.fase !== "entregue";
const passa = (l: EntregaLinha, f: Filtro) =>
  f === "todas" || (f === "atrasadas" ? atrasadaAberta(l) : l.fase === f);

const PERIODO_PADRAO: AtalhoPeriodo = "tres";

const semAcento = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const municipioUf = (l: EntregaLinha) =>
  l.municipio ? `${l.municipio}${l.uf ? ` - ${l.uf}` : ""}` : "—";
const dias = (n: number | null) => (n === null ? "—" : `${numero(n)} d`);

const ORDENACAO_NOTAS: Record<string, (l: EntregaLinha) => string | number | null> = {
  numero: (l) => l.numero,
  dtEmissao: (l) => l.dtEmissao,
  codigoErp: (l) => l.cliente?.codigoErp ?? null,
  cliente: (l) => l.cliente?.razaoSocial ?? null,
  municipio: (l) => l.municipio,
  vendedor: (l) => l.vendedorNome,
  transportadora: (l) => l.transportadoraNome,
  situacao: (l) => SITUACAO_ENTREGA_LABEL[l.situacao],
  coletaEm: (l) => l.coletaEm,
  entregueEm: (l) => l.entregueEm,
  dias: (l) => l.dias,
  vlrNota: (l) => l.vlrNota,
  vlrFrete: (l) => l.vlrFrete,
};
const ORDENACAO_TRANSPORTADORAS: Record<string, (t: EntregaTransportadora) => string | number | null> = {
  nome: (t) => t.nome,
  notas: (t) => t.notas,
  entregues: (t) => t.entregues,
  atrasadas: (t) => t.atrasadas,
  ocorrencias: (t) => t.ocorrencias,
  mediaColeta: (t) => t.mediaColeta,
  mediaEntrega: (t) => t.mediaEntrega,
  prazoDias: (t) => t.prazoDias,
  percNoPrazo: (t) => t.percNoPrazo,
  vlrNotas: (t) => t.vlrNotas,
  vlrFrete: (t) => t.vlrFrete,
  percFrete: (t) => t.percFrete,
};

const EXCEL_NOTAS: ColunaRelatorio<EntregaLinha>[] = [
  { campo: "numero", titulo: "Nota", valor: (l) => (l.serie ? `${l.numero}/${l.serie}` : l.numero) },
  { campo: "dtEmissao", titulo: "Emissão", valor: (l) => l.dtEmissao, formato: "data" },
  { campo: "codigoErp", titulo: "Código", valor: (l) => l.cliente?.codigoErp ?? null },
  { campo: "cliente", titulo: "Razão Social", valor: (l) => l.cliente?.razaoSocial ?? null },
  { campo: "municipio", titulo: "Município", valor: (l) => l.municipio },
  { campo: "uf", titulo: "UF", valor: (l) => l.uf },
  { campo: "vendedor", titulo: "Vendedor", valor: (l) => l.vendedorNome },
  { campo: "transportadora", titulo: "Transportadora", valor: (l) => l.transportadoraNome },
  { campo: "ctes", titulo: "CT-e", valor: (l) => l.ctes.join(", ") },
  { campo: "situacao", titulo: "Situação", valor: (l) => SITUACAO_ENTREGA_LABEL[l.situacao] },
  { campo: "coletaEm", titulo: "Coleta", valor: (l) => l.coletaEm, formato: "data" },
  { campo: "entregueEm", titulo: "Entrega", valor: (l) => l.entregueEm, formato: "data" },
  { campo: "dias", titulo: "Dias", valor: (l) => l.dias, formato: "quantidade" },
  { campo: "prazoDias", titulo: "Prazo", valor: (l) => l.prazoDias, formato: "quantidade" },
  { campo: "atrasada", titulo: "Fora do prazo", valor: (l) => (l.atrasada ? "Sim" : "") },
  { campo: "vlrNota", titulo: "Vl. Nota", valor: (l) => l.vlrNota, formato: "moeda" },
  { campo: "vlrFrete", titulo: "Vl. Frete", valor: (l) => l.vlrFrete, formato: "moeda" },
];
const EXCEL_TRANSPORTADORAS: ColunaRelatorio<EntregaTransportadora>[] = [
  { campo: "nome", titulo: "Transportadora", valor: (t) => t.nome },
  { campo: "documento", titulo: "CNPJ", valor: (t) => documentoFiscal(t.documento, "") },
  { campo: "fornecedor", titulo: "Fornecedor", valor: (t) => t.fornecedor?.codigoErp ?? null },
  { campo: "notas", titulo: "Notas", valor: (t) => t.notas, formato: "quantidade" },
  { campo: "entregues", titulo: "Entregues", valor: (t) => t.entregues, formato: "quantidade" },
  { campo: "atrasadas", titulo: "Atrasadas", valor: (t) => t.atrasadas, formato: "quantidade" },
  { campo: "ocorrencias", titulo: "Ocorrências", valor: (t) => t.ocorrencias, formato: "quantidade" },
  { campo: "mediaColeta", titulo: "Dias até a coleta", valor: (t) => t.mediaColeta, formato: "numero" },
  { campo: "mediaEntrega", titulo: "Dias até a entrega", valor: (t) => t.mediaEntrega, formato: "numero" },
  { campo: "prazoDias", titulo: "Prazo", valor: (t) => t.prazoDias, formato: "quantidade" },
  { campo: "percNoPrazo", titulo: "No prazo", valor: (t) => t.percNoPrazo, formato: "percentual" },
  { campo: "vlrNotas", titulo: "Vl. Notas", valor: (t) => t.vlrNotas, formato: "moeda" },
  { campo: "vlrFrete", titulo: "Vl. Frete", valor: (t) => t.vlrFrete, formato: "moeda" },
  { campo: "percFrete", titulo: "Frete sobre as notas", valor: (t) => t.percFrete, formato: "percentual" },
];
const semFrete = <T,>(c: ColunaRelatorio<T>[], mostra: boolean) =>
  mostra ? c : c.filter((x) => x.campo !== "vlrFrete" && x.campo !== "percFrete");

/**
 * Administrativo > Entregas (15/12/2026): da emissão à entrega, as notas que vão
 * por transportadora, e o resumo de cada uma. A API devolve o período inteiro;
 * busca, filtros rápidos e ordenação são aqui.
 */
export default function EntregasPage() {
  const url = useFiltrosUrl();
  // Quem vem de Transportadoras, com uma escolhida, quer as notas dela.
  const [aba, setAba] = useState<"dashboard" | "notas" | "transportadoras">(() =>
    url.texto("transportadora") ? "notas" : "dashboard",
  );
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [transportadora, setTransportadora] = useState<string | undefined>(url.texto("transportadora"));
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  const [{ de, ate }, setPeriodo] = useState<Periodo>(() => periodoDoAtalho(PERIODO_PADRAO));
  const [comparacao, setComparacao] = useState<Comparacao>("anterior");
  const [notaId, setNotaId] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const usuario = useAuthStore((s) => s.user);

  const periodoOk =
    !!de && !!ate && de <= ate && Date.parse(ate) - Date.parse(de) <= ENTREGAS_MAX_DIAS * 86_400_000;
  const consulta = useQuery({
    queryKey: ["entregas", de, ate, vendedorIds],
    queryFn: () =>
      apiFetch<EntregasResultado>("/entregas", {
        query: { de, ate, vendedorIds: vendedorIds.length ? vendedorIds.join(",") : undefined },
      }),
    enabled: periodoOk,
    placeholderData: keepPreviousData,
  });
  const r = consulta.data;
  const anterior = periodoOk ? periodoComparado({ de, ate }, comparacao) : null;
  const consultaAnterior = useQuery({
    queryKey: ["entregas", anterior?.de, anterior?.ate, vendedorIds],
    queryFn: () =>
      apiFetch<EntregasResultado>("/entregas", {
        query: {
          de: anterior!.de,
          ate: anterior!.ate,
          vendedorIds: vendedorIds.length ? vendedorIds.join(",") : undefined,
        },
      }),
    enabled: aba === "dashboard" && !!anterior,
  });
  const daTransportadora = (ls?: EntregaLinha[]) =>
    ls?.filter((l) => !transportadora || l.transportadoraChave === transportadora);
  const mostraFrete = r?.mostraFrete ?? false;

  // A contagem dos filtros rápidos acompanha a busca e a transportadora.
  const doRecorte = useMemo(() => {
    const termo = semAcento(busca.trim());
    return (r?.linhas ?? []).filter(
      (l) =>
        (!transportadora || l.transportadoraChave === transportadora) &&
        (!termo ||
          semAcento(
            [
              l.numero,
              l.cliente?.codigoErp,
              l.cliente?.razaoSocial,
              l.municipio,
              l.transportadoraNome,
              ...l.ctes,
            ].join(" "),
          ).includes(termo)),
    );
  }, [r, busca, transportadora]);
  const linhas = useMemo(() => doRecorte.filter((l) => passa(l, filtro)), [doRecorte, filtro]);
  const transportadoras = useMemo(() => {
    const termo = semAcento(busca.trim());
    return (r?.transportadoras ?? []).filter(
      (t) =>
        (!transportadora || t.chave === transportadora) &&
        (!termo || semAcento(`${t.nome} ${t.documento ?? ""}`).includes(termo)),
    );
  }, [r, busca, transportadora]);

  const listaNotas = useListaLocal(linhas, { tela: "entregas", ordenacao: ORDENACAO_NOTAS });
  const listaTransp = useListaLocal(transportadoras, {
    tela: "entregas-transportadoras",
    ordenacao: ORDENACAO_TRANSPORTADORAS,
  });

  const exportar = async () => {
    const empresa = usuario?.empresas.find((e) => e.empresaId === usuario.empresaAtivaId);
    const comum = {
      empresaNome: empresa?.nomeFantasia,
      logoUrl: empresa?.logoUrl,
      usuarioNome: usuario?.nome,
      filtros: [
        `Emissão: ${dataCivilBr(de)} a ${dataCivilBr(ate)}`,
        ...(aba === "notas" ? [`Situação: ${FILTROS.find((f) => f.valor === filtro)?.rotulo}`] : []),
        ...(transportadora
          ? [`Transportadora: ${r?.transportadoras.find((t) => t.chave === transportadora)?.nome ?? transportadora}`]
          : []),
        ...(vendedorIds.length ? [`Vendedores: ${vendedorIds.length} escolhido(s)`] : []),
        ...(busca.trim() ? [`Busca: ${busca.trim()}`] : []),
      ],
    };
    setExportando(true);
    try {
      if (aba === "notas")
        await exportarRelatorioExcel({
          ...comum,
          titulo: "Entregas",
          colunas: semFrete(EXCEL_NOTAS, mostraFrete),
          linhas,
        });
      else
        await exportarRelatorioExcel({
          ...comum,
          titulo: "Entregas por transportadora",
          colunas: semFrete(EXCEL_TRANSPORTADORAS, mostraFrete),
          linhas: transportadoras,
        });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o arquivo.");
    } finally {
      setExportando(false);
    }
  };

  const colunasNotas: ColumnDef<EntregaLinha>[] = [
    {
      header: "Nota",
      sortKey: "numero",
      cell: (l) => (
        <span className="font-mono text-xs">
          {l.numero}
          {l.serie ? `/${l.serie}` : ""}
        </span>
      ),
    },
    { header: "Emissão", sortKey: "dtEmissao", cell: (l) => dataCivilBr(l.dtEmissao) },
    {
      header: "Código",
      sortKey: "codigoErp",
      cell: (l) => <span className="font-mono text-xs">{l.cliente?.codigoErp || "—"}</span>,
    },
    {
      header: "Razão Social",
      sortKey: "cliente",
      className: "whitespace-normal",
      cell: (l) =>
        l.cliente ? (
          <button
            type="button"
            className="block max-w-72 text-left font-medium underline-offset-4 hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              setClienteId(l.cliente!.id);
            }}
          >
            {l.cliente.razaoSocial}
          </button>
        ) : (
          "—"
        ),
    },
    { header: "Município", sortKey: "municipio", cell: municipioUf },
    { header: "Vendedor", sortKey: "vendedor", cell: (l) => l.vendedorNome ?? "—" },
    { header: "Transportadora", sortKey: "transportadora", cell: (l) => l.transportadoraNome },
    { header: "Situação", sortKey: "situacao", cell: (l) => <BadgeEntrega situacao={l.situacao} /> },
    {
      header: "Coleta",
      sortKey: "coletaEm",
      cell: (l) => dataCivilBr(l.coletaEm, l.fase === "sem_coleta" ? "Não informada" : "—"),
    },
    { header: "Entrega", sortKey: "entregueEm", cell: (l) => dataCivilBr(l.entregueEm) },
    {
      header: "Dias",
      sortKey: "dias",
      className: "text-right",
      cell: (l) => (
        <Badge
          variant={l.atrasada ? "destructive" : "outline"}
          className="tabular-nums"
          title={l.prazoDias === null ? "Sem prazo conhecido" : `Prazo: ${l.prazoDias} dia(s)`}
        >
          {dias(l.dias)}
        </Badge>
      ),
    },
    {
      header: "Vl. Nota",
      sortKey: "vlrNota",
      className: "text-right tabular-nums",
      cell: (l) => moeda(l.vlrNota),
    },
    ...(mostraFrete
      ? [
          {
            header: "Vl. Frete",
            sortKey: "vlrFrete",
            className: "text-right tabular-nums",
            cell: (l: EntregaLinha) => moeda(l.vlrFrete),
          },
        ]
      : []),
  ];

  const colunasTransp: ColumnDef<EntregaTransportadora>[] = [
    {
      header: "Transportadora",
      sortKey: "nome",
      className: "whitespace-normal",
      cell: (t) => (
        <span className="flex max-w-72 flex-col">
          <span className="font-medium">{t.nome}</span>
          <span className="text-xs text-muted-foreground">
            {documentoFiscal(t.documento)}
            {!t.transportadoraId && <span className="ml-2 text-warning">sem cadastro</span>}
            {t.fornecedor && <span className="ml-2">Fornecedor {t.fornecedor.codigoErp ?? ""}</span>}
          </span>
        </span>
      ),
    },
    { header: "Notas", sortKey: "notas", className: "text-right tabular-nums", cell: (t) => numero(t.notas) },
    {
      header: "Entregues",
      sortKey: "entregues",
      className: "text-right tabular-nums",
      cell: (t) => numero(t.entregues),
    },
    {
      header: "Atrasadas",
      sortKey: "atrasadas",
      className: "text-right tabular-nums",
      cell: (t) => (
        <span className={cn(t.atrasadas > 0 && "font-semibold text-destructive")}>{numero(t.atrasadas)}</span>
      ),
    },
    {
      header: "Ocorrências",
      sortKey: "ocorrencias",
      className: "text-right tabular-nums",
      cell: (t) => numero(t.ocorrencias),
    },
    {
      header: "Até a coleta",
      sortKey: "mediaColeta",
      className: "text-right tabular-nums",
      cell: (t) => dias(t.mediaColeta),
    },
    {
      header: "Até a entrega",
      sortKey: "mediaEntrega",
      className: "text-right tabular-nums",
      cell: (t) => dias(t.mediaEntrega),
    },
    {
      header: "Prazo",
      sortKey: "prazoDias",
      className: "text-right tabular-nums",
      cell: (t) => (
        <span
          title={
            t.prazoOrigem === "cadastro"
              ? "Prazo do cadastro da transportadora"
              : t.prazoOrigem === "historico"
                ? "Pelo histórico: 9 em cada 10 entregas chegaram até este dia"
                : "Sem prazo no cadastro e com poucas entregas para calcular"
          }
        >
          {dias(t.prazoDias)}
        </span>
      ),
    },
    {
      header: "No prazo",
      sortKey: "percNoPrazo",
      className: "text-right tabular-nums",
      cell: (t) => percentual(t.percNoPrazo),
    },
    {
      header: "Vl. Notas",
      sortKey: "vlrNotas",
      className: "text-right tabular-nums",
      cell: (t) => moeda(t.vlrNotas),
    },
    ...(mostraFrete
      ? [
          {
            header: "Vl. Frete",
            sortKey: "vlrFrete",
            className: "text-right tabular-nums",
            cell: (t: EntregaTransportadora) => moeda(t.vlrFrete),
          },
          {
            header: "Frete %",
            sortKey: "percFrete",
            className: "text-right tabular-nums",
            cell: (t: EntregaTransportadora) => percentual(t.percFrete),
          },
        ]
      : []),
  ];

  const limpar = () => {
    setPeriodo(periodoDoAtalho(PERIODO_PADRAO));
    setVendedorIds([]);
    setTransportadora(undefined);
  };
  const filtrosAtivos =
    !!transportadora || vendedorIds.length > 0 || !ehAtalho(PERIODO_PADRAO, { de, ate });

  return (
    <div className="space-y-4">
      <CrudHeader
        search={busca}
        onSearchChange={(v) => {
          setBusca(v);
          // O dashboard não se filtra por texto: a busca leva às notas.
          if (v.trim() && aba === "dashboard") setAba("notas");
        }}
        placeholder="Buscar nota, cliente, transportadora ou CT-e..."
        onRefresh={() => {
          void consulta.refetch();
          if (aba === "dashboard" && anterior) void consultaAnterior.refetch();
        }}
        isRefreshing={consulta.isFetching}
        actions={
          <>
            {aba !== "dashboard" && (
              <Button
                variant="outline"
                disabled={exportando || !(aba === "notas" ? linhas.length : transportadoras.length)}
                onClick={() => void exportar()}
              >
                {exportando ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
                Excel
              </Button>
            )}
            <FiltersPopover active={filtrosAtivos} onClear={limpar}>
              <div className="space-y-2">
                <FieldLabel htmlFor="entregas-de">Emissão de</FieldLabel>
                <Input id="entregas-de" type="date" value={de} onChange={(e) => setPeriodo({ de: e.target.value, ate })} />
              </div>
              <div className="space-y-2">
                <FieldLabel htmlFor="entregas-ate">até</FieldLabel>
                <Input id="entregas-ate" type="date" value={ate} onChange={(e) => setPeriodo({ de, ate: e.target.value })} />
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
                      <SelectItem value={transportadora}>Sem notas no período</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <FieldLabel>Vendedor</FieldLabel>
                <VendedoresMultiSelect value={vendedorIds} onChange={setVendedorIds} />
              </div>
            </FiltersPopover>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={aba} onValueChange={(v) => setAba(v as typeof aba)}>
          <TabsList>
            <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
            <TabsTrigger value="notas">Notas</TabsTrigger>
            <TabsTrigger value="transportadoras">Por transportadora</TabsTrigger>
          </TabsList>
        </Tabs>
        <AtalhosPeriodo periodo={{ de, ate }} onChange={setPeriodo} />
        {aba === "dashboard" && <SelecaoComparacao valor={comparacao} onChange={setComparacao} />}
        {aba === "notas" && (
          <QuickFilterGroup>
            {FILTROS.map((f) => {
              const n = r ? doRecorte.filter((l) => passa(l, f.valor)).length : undefined;
              const alerta = !!n && (f.valor === "atrasadas" || f.valor === "ocorrencia");
              return (
                <QuickFilterButton key={f.valor} active={filtro === f.valor} onClick={() => setFiltro(f.valor)}>
                  {f.rotulo}
                  {n !== undefined && (
                    <span
                      className={cn(
                        "ml-1 tabular-nums",
                        alerta ? "font-semibold text-destructive" : "text-muted-foreground",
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
        </span>
      </div>

      {r && !r.rastreioAtivo && (
        <p className="text-xs text-muted-foreground">
          O rastreio das transportadoras está desligado nesta empresa: a coleta só aparece pelo CT-e, e a
          entrega não é atualizada. Nota já entregue pode continuar em Sem coleta.
        </p>
      )}

      {aba === "dashboard" &&
        (r ? (
          <EntregasDashboard
            linhas={daTransportadora(r.linhas)!}
            periodo={{ de, ate }}
            antes={anterior ? daTransportadora(consultaAnterior.data?.linhas) : undefined}
            periodoAntes={anterior}
            rastreioAtivo={r.rastreioAtivo}
            onNotas={(f) => {
              setFiltro(f);
              setAba("notas");
            }}
            onTransportadora={(chave) => {
              setTransportadora(chave);
              setFiltro("todas");
              setAba("notas");
            }}
            onVerTransportadoras={() => setAba("transportadoras")}
          />
        ) : consulta.error ? (
          <p className="text-sm text-destructive">{consulta.error.message}</p>
        ) : (
          <Skeleton className="h-96 w-full" />
        ))}
      {aba === "notas" && (
        <EntityTable
          key="notas"
          columns={colunasNotas}
          rows={listaNotas.rows}
          rowKey={(l) => l.notaId}
          isLoading={consulta.isLoading}
          error={consulta.error}
          onRowClick={(l) => setNotaId(l.notaId)}
          emptyMessage="Nenhuma entrega nesta situação e período."
          storageKey="comercial-entregas"
          {...listaNotas.tabela}
        />
      )}
      {aba === "transportadoras" && (
        <EntityTable
          key="transportadoras"
          columns={colunasTransp}
          rows={listaTransp.rows}
          rowKey={(t) => t.chave}
          isLoading={consulta.isLoading}
          error={consulta.error}
          onRowClick={(t) => {
            setTransportadora(t.chave);
            setFiltro("todas");
            setAba("notas");
          }}
          emptyMessage="Nenhuma nota por transportadora no período."
          storageKey="comercial-entregas-transportadoras"
          {...listaTransp.tabela}
        />
      )}

      <NotaSaidaSheet id={notaId} onOpenChange={(aberto) => !aberto && setNotaId(null)} />
      <PosicaoClienteSheet clienteId={clienteId} onOpenChange={(aberto) => !aberto && setClienteId(null)} />
    </div>
  );
}
