"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, EyeOff, FileUp, Printer, RotateCcw, Send, X } from "lucide-react";
import type {
  DocumentoRecebido,
  DocumentoRecebidoAtencao,
  DocumentoRecebidoGrupo,
  DocumentoRecebidoLancamentoFiltro,
  DocumentoRecebidoLoteResultado,
  DocumentoRecebidoModelo,
  DocumentoRecebidoResumo,
} from "@plataforma/contracts";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList } from "@/hooks/use-resource";
import { ApiError, apiArquivo, apiDownload, apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { documentoFiscal, moeda } from "@/lib/formato";
import { imprimirPdf } from "@/lib/imprimir-pdf";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { FornecedorCombobox } from "@/components/crud/fornecedor-combobox";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { limitesDoMes, mesAtual, SeletorMes, somarMeses } from "@/components/crud/seletor-mes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CentralNotasPainel, type FiltroPainel } from "@/components/fiscal/central-notas-painel";
import { EtapasDocumento, LegendaEtapas } from "@/components/fiscal/documento-etapas";
import { DocumentoRecebidoSheet, IgnorarDialog } from "@/components/fiscal/documento-recebido-sheet";
import { EnviarXmlDialog } from "@/components/fiscal/enviar-xml-dialog";
import { SefazColetaPainel } from "@/components/fiscal/sefaz-coleta-painel";
import {
  GRUPOS_DOCUMENTO,
  GRUPO_DOCUMENTO_LABEL,
  GRUPO_DOCUMENTO_VARIANT,
  MODELO_DOCUMENTO_LABEL,
  ORIGEM_DOCUMENTO_LABEL,
} from "@/components/fiscal/documento-recebido-status";

const ATENCAO_LABEL: Record<DocumentoRecebidoAtencao, string> = {
  ate_7: "Não lançados até 7 dias",
  de_8_a_30: "Não lançados de 8 a 30 dias",
  acima_30: "Não lançados acima de 30 dias",
  ciencia_erro: "Ciência com erro",
  sem_xml: "Não lançados sem XML",
  cancelado_lancado: "Cancelados e lançados no ERP",
  pre_nota: "Pré-notas a classificar",
};

const LANCAMENTO_LABEL: Record<DocumentoRecebidoLancamentoFiltro, string> = {
  pronto: "Pronto para lançar (tudo amarrado)",
  falta_amarrar: "Falta amarrar item",
  sem_fornecedor: "Emitente sem cadastro",
  com_pedido: "Cita pedido de compra",
};

const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");

/** Filtros do botão Filtros; vazio = sem filtro. */
type FiltrosExtras = {
  lancamento: string;
  origem: string;
  xml: string;
  uf: string;
  valorDe: string;
  valorAte: string;
  recebidoDe: string;
  recebidoAte: string;
};
const SEM_EXTRAS: FiltrosExtras = {
  lancamento: "",
  origem: "",
  xml: "",
  uf: "",
  valorDe: "",
  valorAte: "",
  recebidoDe: "",
  recebidoAte: "",
};

/** Select do popover de filtros com a opção "Todos" (valor vazio). */
function SelectFiltro({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  opcoes: { valor: string; rotulo: string }[];
}) {
  return (
    <div className="space-y-2">
      <FieldLabel>{rotulo}</FieldLabel>
      <Select value={valor || "todos"} onValueChange={(v) => onChange(v === "todos" ? "" : v)}>
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Todos" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="todos">Todos</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.valor} value={o.valor}>
              {o.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Idade({ d }: { d: DocumentoRecebido }) {
  if (d.idadeDias === null) return <span className="text-muted-foreground">—</span>;
  if (d.grupo !== "nao_lancado") return <span className="tabular-nums text-muted-foreground">{d.idadeDias} d</span>;
  return (
    <span
      className={cn(
        "inline-flex min-w-12 justify-center rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
        d.idadeDias > 30
          ? "bg-destructive/10 text-destructive"
          : d.idadeDias > 7
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
      )}
    >
      {d.idadeDias} d
    </span>
  );
}

// Central de Notas (docs/planos/2026-12-10-central-de-notas.md): documentos
// fiscais emitidos contra a empresa — XML enviado na tela, vindo do ERP e
// coletado na SEFAZ. Painel com o que pede ação em cima (decisão do usuário,
// 12/12/2026: "Central XML", não só uma listagem), lista com as etapas de
// cada documento e ações em lote.
export default function CentralNotasPage() {
  const queryClient = useQueryClient();
  const podeEnviar = useAuthStore((s) => s.hasPermission("central-notas", "cadastrar"));
  const podeEditar = useAuthStore((s) => s.hasPermission("central-notas", "editar"));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [filtroPainel, setFiltroPainel] = useState<FiltroPainel>({ grupo: "nao_lancado", atencao: undefined });
  const [modelo, setModelo] = useState<DocumentoRecebidoModelo | undefined>(undefined);
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  // Mês de emissão: abre sempre no atual (pedido do usuário, 13/12/2026).
  // null = todos os meses, ou o intervalo digitado nos Filtros.
  const [mes, setMes] = useState<string | null>(() => mesAtual());
  const [emissaoDe, setEmissaoDe] = useState("");
  const [emissaoAte, setEmissaoAte] = useState("");
  const [extras, setExtras] = useState<FiltrosExtras>(SEM_EXTRAS);
  const mudarExtra = (campo: keyof FiltrosExtras, valor: string) => {
    setExtras((e) => ({ ...e, [campo]: valor }));
    setSelecionados([]);
    setPage(1);
  };
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [ignorandoLote, setIgnorandoLote] = useState(false);
  const [processando, setProcessando] = useState(false);

  const { grupo, atencao } = filtroPainel;

  const periodo = mes ? limitesDoMes(mes) : { de: emissaoDe, ate: emissaoAte };
  const mudarMes = (m: string | null) => {
    setMes(m);
    setEmissaoDe("");
    setEmissaoAte("");
    setSelecionados([]);
    setPage(1);
  };
  // Intervalo digitado nos Filtros vale no lugar do mês.
  const mudarEmissao = (de: string, ate: string) => {
    setEmissaoDe(de);
    setEmissaoAte(ate);
    setMes(de || ate ? null : mesAtual());
    setSelecionados([]);
    setPage(1);
  };

  const filtros = {
    ...(search ? { search } : {}),
    ...(modelo ? { modelo } : {}),
    ...(fornecedorId ? { fornecedorId } : {}),
    ...(periodo?.de ? { emissaoDe: periodo.de } : {}),
    ...(periodo?.ate ? { emissaoAte: periodo.ate } : {}),
    ...Object.fromEntries(Object.entries(extras).filter(([, v]) => v !== "")),
  };

  const { data, isLoading, isFetching, refetch, error } = useResourceList<DocumentoRecebido>("central-notas", {
    page,
    pageSize,
    ...filtros,
    ...(grupo ? { grupo } : {}),
    ...(atencao ? { atencao } : {}),
    ...(sortBy ? { sortBy, sortOrder } : {}),
  });

  const filtrosResumo = { ...filtros, ...(grupo ? { grupo } : {}), ...(atencao ? { atencao } : {}) };
  const { data: resumo } = useQuery({
    queryKey: ["central-notas", "resumo", filtrosResumo],
    queryFn: () => apiFetch<DocumentoRecebidoResumo>("/central-notas/resumo", { query: filtrosResumo }),
  });

  // O que ficou sem lançar antes do mês em tela: sem este aviso, abrir no mês
  // atual esconderia justamente os mais velhos.
  const fimAnterior = mes ? limitesDoMes(somarMeses(mes, -1)).ate : null;
  const { data: resumoAnterior } = useQuery({
    queryKey: ["central-notas", "resumo", "anteriores", fimAnterior],
    queryFn: () =>
      apiFetch<DocumentoRecebidoResumo>("/central-notas/resumo", { query: { emissaoAte: fimAnterior! } }),
    enabled: !!fimAnterior,
  });
  const anteriores = fimAnterior ? resumoAnterior?.grupos.find((g) => g.grupo === "nao_lancado") : undefined;

  const recarregar = () => {
    void queryClient.invalidateQueries({ queryKey: ["central-notas"] });
  };

  const mudarFiltroPainel = (f: FiltroPainel) => {
    setFiltroPainel(f);
    setSelecionados([]);
    setPage(1);
  };

  const contagem = (g: DocumentoRecebidoGrupo) => resumo?.grupos.find((x) => x.grupo === g);
  const porModelo = (m: DocumentoRecebidoModelo) => resumo?.porModelo.find((x) => x.modelo === m)?.quantidade ?? 0;
  const totalModelos = resumo?.porModelo.reduce((s, m) => s + m.quantidade, 0) ?? 0;

  const lote = async (acao: () => Promise<void>) => {
    setProcessando(true);
    try {
      await acao();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível concluir a ação");
    } finally {
      setProcessando(false);
    }
  };

  const avisarLote = (r: DocumentoRecebidoLoteResultado, feito: string, naoSeAplica: string) => {
    toast.success(
      `${r.alterados} documento(s) ${feito}.` + (r.ignorados ? ` ${r.ignorados} ${naoSeAplica}.` : ""),
    );
    setSelecionados([]);
    recarregar();
  };

  const colunas: ColumnDef<DocumentoRecebido>[] = [
    { header: "Idade", className: "text-center", cell: (d) => <Idade d={d} /> },
    { header: "Emissão", sortKey: "dtEmissao", cell: (d) => <span className="tabular-nums">{dataCivilBr(d.dtEmissao)}</span> },
    {
      header: "Documento",
      sortKey: "numero",
      cell: (d) => (
        <span className="flex flex-col">
          <span className="font-mono text-xs">
            {d.numero ?? "—"}
            {d.serie ? `/${d.serie}` : ""}
          </span>
          <span className="text-xs text-muted-foreground">{MODELO_DOCUMENTO_LABEL[d.modelo]}</span>
        </span>
      ),
    },
    {
      header: "Emitente",
      sortKey: "emitenteNome",
      cell: (d) => {
        const p = d.fornecedor ?? d.cliente;
        return (
          <span className="flex flex-col">
            <span className="font-medium">{d.emitenteNome ?? "—"}</span>
            <span className="text-xs text-muted-foreground">
              <span className="tabular-nums">{documentoFiscal(d.emitenteDocumento)}</span>
              {p?.codigoErp ? <span className="ml-2 font-mono">{p.codigoErp}</span> : null}
              {!p && <span className="ml-2 text-amber-700 dark:text-amber-400">sem cadastro</span>}
              {p?.situacaoErp === "pendente" && <span className="ml-2">aguardando ERP</span>}
              {p?.situacaoErp === "erro" && <span className="ml-2 text-destructive">recusado pelo ERP</span>}
              {d.emitenteUf ? <span className="ml-2">{d.emitenteUf}</span> : null}
            </span>
          </span>
        );
      },
    },
    {
      header: "Vl. Total",
      sortKey: "valorTotal",
      className: "text-right",
      cell: (d) => <span className="tabular-nums">{moeda(d.valorTotal)}</span>,
    },
    { header: "Etapas", cell: (d) => <EtapasDocumento d={d} /> },
    {
      header: "Situação",
      cell: (d) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={GRUPO_DOCUMENTO_VARIANT[d.grupo]}>{GRUPO_DOCUMENTO_LABEL[d.grupo]}</Badge>
          {d.grupo === "cancelado" && d.notaEntrada && <Badge variant="destructive">Lançado no ERP</Badge>}
        </span>
      ),
    },
    { header: "Origem", cell: (d) => <span className="text-xs text-muted-foreground">{ORIGEM_DOCUMENTO_LABEL[d.origem]}</span> },
    {
      header: "",
      id: "acoes",
      className: "w-10 text-right",
      cell: (d) =>
        d.temXml ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            title="Baixar XML"
            onClick={(e) => {
              e.stopPropagation();
              apiDownload(`/central-notas/${d.id}/xml`, `${d.chave}.xml`).catch((err: unknown) =>
                toast.error(err instanceof ApiError ? err.message : "Não foi possível baixar o XML"),
              );
            }}
          >
            <Download className="size-4" />
          </Button>
        ) : null,
    },
  ];

  const filtroAtivo =
    !!fornecedorId || !!emissaoDe || !!emissaoAte || Object.values(extras).some((v) => v !== "");

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        placeholder="Buscar emitente, número, CNPJ, chave ou produto do XML..."
        onRefresh={() => {
          void refetch();
          recarregar();
        }}
        isRefreshing={isFetching}
        actions={
          <>
            <FiltersPopover
              active={filtroAtivo}
              onClear={() => {
                setFornecedorId(null);
                setExtras(SEM_EXTRAS);
                mudarMes(mesAtual());
              }}
            >
              <SelectFiltro
                rotulo="Lançamento"
                valor={extras.lancamento}
                onChange={(v) => mudarExtra("lancamento", v)}
                opcoes={(Object.keys(LANCAMENTO_LABEL) as DocumentoRecebidoLancamentoFiltro[]).map((k) => ({
                  valor: k,
                  rotulo: LANCAMENTO_LABEL[k],
                }))}
              />
              <div className="space-y-2">
                <FieldLabel>Fornecedor</FieldLabel>
                <FornecedorCombobox
                  value={fornecedorId}
                  onChange={(f) => {
                    setFornecedorId(f?.id ?? null);
                    setPage(1);
                  }}
                  placeholder="Todos"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <FieldLabel>Emissão de</FieldLabel>
                  <Input
                    type="date"
                    value={emissaoDe}
                    onChange={(e) => mudarEmissao(e.target.value, emissaoAte)}
                  />
                </div>
                <div className="space-y-2">
                  <FieldLabel>Até</FieldLabel>
                  <Input
                    type="date"
                    value={emissaoAte}
                    onChange={(e) => mudarEmissao(emissaoDe, e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <FieldLabel>Chegou de</FieldLabel>
                  <Input type="date" value={extras.recebidoDe} onChange={(e) => mudarExtra("recebidoDe", e.target.value)} />
                </div>
                <div className="space-y-2">
                  <FieldLabel>Até</FieldLabel>
                  <Input type="date" value={extras.recebidoAte} onChange={(e) => mudarExtra("recebidoAte", e.target.value)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <FieldLabel>Valor de</FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={extras.valorDe}
                    onChange={(e) => mudarExtra("valorDe", e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <FieldLabel>Até</FieldLabel>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={extras.valorAte}
                    onChange={(e) => mudarExtra("valorAte", e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <SelectFiltro
                  rotulo="UF"
                  valor={extras.uf}
                  onChange={(v) => mudarExtra("uf", v)}
                  opcoes={UFS.map((u) => ({ valor: u, rotulo: u }))}
                />
                <SelectFiltro
                  rotulo="Origem"
                  valor={extras.origem}
                  onChange={(v) => mudarExtra("origem", v)}
                  opcoes={Object.entries(ORIGEM_DOCUMENTO_LABEL).map(([valor, rotulo]) => ({ valor, rotulo }))}
                />
                <SelectFiltro
                  rotulo="XML"
                  valor={extras.xml}
                  onChange={(v) => mudarExtra("xml", v)}
                  opcoes={[
                    { valor: "com", rotulo: "Com XML" },
                    { valor: "sem", rotulo: "Sem XML" },
                  ]}
                />
              </div>
            </FiltersPopover>
            {podeEnviar && (
              <Button onClick={() => setEnviando(true)}>
                <FileUp className="size-4" />
                Enviar XML
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SeletorMes value={mes} onChange={mudarMes} />
        {!mes && (emissaoDe || emissaoAte) && (
          <span className="text-xs text-muted-foreground">
            Emissão {emissaoDe ? `de ${dataCivilBr(emissaoDe)} ` : ""}
            {emissaoAte ? `até ${dataCivilBr(emissaoAte)}` : ""}
          </span>
        )}
        {anteriores && anteriores.quantidade > 0 && fimAnterior && (
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {anteriores.quantidade.toLocaleString("pt-BR")} não lançado(s) de meses anteriores ({moeda(anteriores.valor)})
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={() => {
                mudarEmissao("", fimAnterior);
                mudarFiltroPainel({ grupo: "nao_lancado", atencao: undefined });
              }}
            >
              Ver
            </Button>
          </span>
        )}
      </div>

      <CentralNotasPainel resumo={resumo} filtro={filtroPainel} onFiltro={mudarFiltroPainel} />

      <SefazColetaPainel />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <QuickFilterGroup>
          {GRUPOS_DOCUMENTO.map((g) => {
            const c = contagem(g.value);
            return (
              <QuickFilterButton
                key={g.value}
                active={grupo === g.value && !atencao}
                onClick={() => mudarFiltroPainel({ grupo: g.value, atencao: undefined })}
              >
                {g.label}
                {c ? <span className="ml-1 tabular-nums text-muted-foreground">{c.quantidade}</span> : null}
              </QuickFilterButton>
            );
          })}
          <QuickFilterButton
            active={!grupo && !atencao}
            onClick={() => mudarFiltroPainel({ grupo: undefined, atencao: undefined })}
          >
            Todos
          </QuickFilterButton>
        </QuickFilterGroup>

        <QuickFilterGroup>
          <QuickFilterButton
            active={!modelo}
            onClick={() => {
              setModelo(undefined);
              setPage(1);
            }}
          >
            Todos <span className="ml-1 tabular-nums text-muted-foreground">{totalModelos}</span>
          </QuickFilterButton>
          {(Object.keys(MODELO_DOCUMENTO_LABEL) as DocumentoRecebidoModelo[])
            .filter((m) => m === modelo || porModelo(m) > 0)
            .map((m) => (
              <QuickFilterButton
                key={m}
                active={modelo === m}
                onClick={() => {
                  setModelo(m);
                  setPage(1);
                }}
              >
                {MODELO_DOCUMENTO_LABEL[m]} <span className="ml-1 tabular-nums text-muted-foreground">{porModelo(m)}</span>
              </QuickFilterButton>
            ))}
        </QuickFilterGroup>
      </div>

      {atencao && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Mostrando</span>
          <Badge variant="secondary" className="gap-1 pr-1">
            {ATENCAO_LABEL[atencao]}
            <button
              type="button"
              aria-label="Tirar o filtro"
              className="rounded-sm p-0.5 hover:bg-background"
              onClick={() => mudarFiltroPainel({ grupo: "nao_lancado", atencao: undefined })}
            >
              <X className="size-3" />
            </button>
          </Badge>
        </div>
      )}

      {selecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="text-sm font-medium">{selecionados.length} selecionado(s)</span>
          <Button
            size="sm"
            variant="outline"
            disabled={processando}
            onClick={() =>
              lote(async () => {
                await apiDownload("/central-notas/lote/xml", "xml.zip", { ids: selecionados });
              })
            }
          >
            <Download className="size-4" /> Baixar XML (zip)
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={processando}
            onClick={() =>
              lote(async () => {
                const { blob, nome } = await apiArquivo("/central-notas/lote/danfe", "documentos.pdf", {
                  ids: selecionados,
                });
                imprimirPdf(blob);
                const fora = selecionados.length - Number(/(\d+)/.exec(nome)?.[1] ?? selecionados.length);
                if (fora > 0) {
                  toast.info(`${fora} fora da impressão: documento ainda sem XML ou CT-e OS.`);
                }
              })
            }
          >
            <Printer className="size-4" /> Imprimir DANFE/DACTE
          </Button>
          {podeEnviar && (
            <Button
              size="sm"
              variant="outline"
              disabled={processando}
              onClick={() =>
                lote(async () => {
                  const r = await apiFetch<DocumentoRecebidoLoteResultado>("/central-notas/lote/enviar-erp", {
                    method: "POST",
                    body: { ids: selecionados },
                  });
                  avisarLote(r, "na fila do ERP", "não podem ir agora (o detalhe do documento diz o motivo)");
                })
              }
            >
              <Send className="size-4" /> Enviar ao ERP
            </Button>
          )}
          {podeEditar && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={processando}
                onClick={() =>
                  lote(async () => {
                    const r = await apiFetch<DocumentoRecebidoLoteResultado>("/central-notas/lote/manifestar", {
                      method: "POST",
                      body: { ids: selecionados },
                    });
                    avisarLote(r, "voltaram à fila da Ciência", "não estavam com Ciência com erro");
                  })
                }
              >
                <RotateCcw className="size-4" /> Reenviar Ciência
              </Button>
              <Button size="sm" variant="outline" disabled={processando} onClick={() => setIgnorandoLote(true)}>
                <EyeOff className="size-4" /> Ignorar
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelecionados([])}>
            Limpar seleção
          </Button>
        </div>
      )}

      <LegendaEtapas />

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(d) => d.id}
        onRowClick={(d) => setDetalheId(d.id)}
        isLoading={isLoading}
        error={error}
        page={data?.page ?? page}
        pageSize={data?.pageSize ?? pageSize}
        total={data?.total ?? 0}
        totalPages={data?.totalPages ?? 1}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        emptyMessage={
          mes
            ? "Nenhum documento neste mês com esses filtros. Escolha outro mês ou Todos os meses."
            : grupo === "nao_lancado" && !atencao
              ? "Nenhum documento sem lançar. Envie o XML pelo botão Enviar XML."
              : "Nenhum documento com esses filtros."
        }
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        selectedKeys={selecionados}
        onSelectedKeysChange={setSelecionados}
        storageKey="cadastros-central-notas"
      />

      <DocumentoRecebidoSheet
        id={detalheId}
        onOpenChange={(open) => !open && setDetalheId(null)}
        onAlterado={recarregar}
      />
      <EnviarXmlDialog open={enviando} onOpenChange={setEnviando} onEnviado={recarregar} />
      <IgnorarDialog
        open={ignorandoLote}
        onOpenChange={setIgnorandoLote}
        quantidade={selecionados.length}
        onConfirmar={async (motivo) => {
          try {
            const r = await apiFetch<DocumentoRecebidoLoteResultado>("/central-notas/lote/ignorar", {
              method: "POST",
              body: { ids: selecionados, motivo },
            });
            setIgnorandoLote(false);
            avisarLote(r, "ignorado(s)", "já estavam ignorados");
          } catch (e) {
            toast.error(e instanceof ApiError ? e.message : "Não foi possível ignorar");
          }
        }}
      />
    </div>
  );
}
