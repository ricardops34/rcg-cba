"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  OBJETIVO_ORIGENS,
  type ObjetivoExcluirLoteResultado,
  type ObjetivoOrigem,
  type ObjetivoVendedorMes,
} from "@plataforma/contracts";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { apiFetch, ApiError } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import {
  StatusQuickFilter,
  type StatusFilterValue,
} from "@/components/crud/status-quick-filter";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { ObjetivoCopiarDialog } from "@/components/crud/objetivo-copiar-dialog";
import { ORIGEM_LABEL, ObjetivoOrigemCelula } from "@/components/crud/objetivo-origem";
import { ObjetivoGerarDialog } from "@/components/crud/objetivo-gerar-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Copy, MoreHorizontal, Pencil, Sparkles, Trash2 } from "lucide-react";
import { confirmar } from "@/components/ui/confirmar";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { moeda } from "@/lib/formato";

const MES_ABREV = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];


export default function ObjetivosPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("ano");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [status, setStatus] = useState<StatusFilterValue>("todos");
  const [ano, setAno] = useState("");
  const [mes, setMes] = useState<string | undefined>(undefined);
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  const [origem, setOrigem] = useState<ObjetivoOrigem | undefined>(undefined);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [excluindo, setExcluindo] = useState(false);
  const podeExcluir = useAuthStore((s) => s.hasPermission("objetivos", "excluir"));

  // Filtro novo volta à primeira página e desfaz a seleção: excluir em lote um
  // registro que saiu da vista seria surpresa.
  const aoFiltrar = () => {
    setPage(1);
    setSelecionados([]);
  };

  const vendedoresEscopoQuery = useVendedoresEscopo();
  const opcoesVendedor = vendedoresEscopoQuery.data?.data ?? [];

  const { data, isLoading, isFetching, refetch, error } =
    useResourceList<ObjetivoVendedorMes>("objetivos", {
      search,
      page,
      pageSize,
      sortBy,
      sortOrder,
      ...(status !== "todos" ? { ativo: status === "ativos" } : {}),
      ...(ano && /^\d{4}$/.test(ano) ? { ano: Number(ano) } : {}),
      ...(mes ? { mes: Number(mes) } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
      ...(origem ? { origem } : {}),
    });

  const { remove } = useResourceMutations("objetivos");
  const [copiarAberto, setCopiarAberto] = useState(false);
  const [gerarAberto, setGerarAberto] = useState(false);

  const openEdit = (o: ObjetivoVendedorMes) =>
    router.push(`/gerencial/objetivos/${o.id}`);

  const onDelete = async (o: ObjetivoVendedorMes) => {
    if (
      !(await confirmar({ titulo: `Excluir o objetivo de "${o.vendedor.nomeReduzido || o.vendedor.nome}" (${MES_ABREV[o.mes - 1]}/${o.ano})?`, acao: "Excluir", destrutiva: true }))
    )
      return;
    try {
      await remove.mutateAsync(o.id);
      setSelecionados((atual) => atual.filter((id) => id !== o.id));
      toast.success("Objetivo excluído");
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Erro ao excluir objetivo",
      );
    }
  };

  const onExcluirLote = async () => {
    const quantos =
      selecionados.length === 1 ? "1 objetivo" : `${selecionados.length} objetivos`;
    if (
      !(await confirmar({
        titulo: `Excluir ${quantos}?`,
        descricao:
          "Inclui os marcados em outras páginas. As metas deixam de contar nos dashboards, e o mês fica livre para cadastrar, copiar ou calcular de novo.",
        acao: "Excluir",
        destrutiva: true,
      }))
    )
      return;
    setExcluindo(true);
    try {
      const resultado = await apiFetch<ObjetivoExcluirLoteResultado>("/objetivos/excluir-lote", {
        method: "POST",
        body: { ids: selecionados },
      });
      toast.success(
        `${resultado.excluidos} objetivo(s) excluído(s).` +
          (resultado.ignorados
            ? ` ${resultado.ignorados} já não estavam disponíveis.`
            : ""),
      );
      setSelecionados([]);
      setPage(1);
      await refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao excluir objetivos");
    } finally {
      setExcluindo(false);
    }
  };

  const filtrosAtivos = !!ano || !!mes || vendedorIds.length > 0 || !!origem;
  const limparFiltros = () => {
    setAno("");
    setMes(undefined);
    setVendedorIds([]);
    setOrigem(undefined);
    aoFiltrar();
  };

  const columns: ColumnDef<ObjetivoVendedorMes>[] = [
    {
      header: "Vendedor",
      cell: (o) => (
        <span className="font-medium">
          {o.vendedor.nomeReduzido || o.vendedor.nome}
        </span>
      ),
    },
    {
      header: "Mês/Ano",
      sortKey: "mes",
      cell: (o) => `${MES_ABREV[o.mes - 1]}/${o.ano}`,
    },
    {
      header: "Valor da meta",
      sortKey: "valor",
      className: "text-right",
      cell: (o) => moeda(o.valor),
    },
    {
      header: "Nº clientes (meta)",
      className: "text-right",
      cell: (o) => o.numeroCliente ?? "—",
    },
    {
      header: "Origem",
      cell: (o) => <ObjetivoOrigemCelula objetivo={o} />,
    },
    {
      header: "Status",
      sortKey: "ativo",
      cell: (o) => <StatusDot active={o.ativo} />,
    },
    {
      header: "",
      className: "w-10",
      cell: (o) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button aria-label="Ações"
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={(ev) => ev.stopPropagation()}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openEdit(o)}>
              <Pencil className="size-4" /> Editar
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(o)}>
              <Trash2 className="size-4" /> Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <div data-tour="rotina" className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          aoFiltrar();
        }}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        onCreate={() => router.push("/gerencial/objetivos/novo")}
        createLabel="Novo objetivo"
        actions={
          <>
            <FiltersPopover active={filtrosAtivos} onClear={limparFiltros}>
              <div className="space-y-2">
                <FieldLabel htmlFor="filtro-ano">Ano</FieldLabel>
                <Input
                  id="filtro-ano"
                  placeholder="Ex.: 2026"
                  inputMode="numeric"
                  maxLength={4}
                  value={ano}
                  onChange={(e) => {
                    setAno(e.target.value.replace(/\D/g, ""));
                    aoFiltrar();
                  }}
                />
              </div>

              <div className="space-y-2">
                <FieldLabel>Mês</FieldLabel>
                <Select
                  value={mes ?? "none"}
                  onValueChange={(v) => {
                    setMes(v === "none" ? undefined : v);
                    aoFiltrar();
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Todos</SelectItem>
                    {Array.from({ length: 12 }, (_, i) => String(i + 1)).map(
                      (m) => (
                        <SelectItem key={m} value={m}>
                          {m.padStart(2, "0")}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <FieldLabel>Vendedor</FieldLabel>
                <VendedoresMultiSelect
                  value={vendedorIds}
                  onChange={(ids) => {
                    setVendedorIds(ids);
                    aoFiltrar();
                  }}
                  opcoes={opcoesVendedor}
                />
              </div>

              <div className="space-y-2">
                <FieldLabel>Origem</FieldLabel>
                <Select
                  value={origem ?? "none"}
                  onValueChange={(v) => {
                    setOrigem(v === "none" ? undefined : (v as ObjetivoOrigem));
                    aoFiltrar();
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Todas</SelectItem>
                    {OBJETIVO_ORIGENS.map((o) => (
                      <SelectItem key={o} value={o}>
                        {ORIGEM_LABEL[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </FiltersPopover>
            <Button variant="outline" onClick={() => setCopiarAberto(true)}>
              <Copy className="size-4" />
              Copiar período
            </Button>
            <Button variant="outline" onClick={() => setGerarAberto(true)}>
              <Sparkles className="size-4" />
              Gerar pelo realizado
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusQuickFilter
          value={status}
          onChange={(v) => {
            setStatus(v);
            aoFiltrar();
          }}
        />
      </div>

      {podeExcluir && selecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="text-sm font-medium">{selecionados.length} selecionado(s)</span>
          <Button size="sm" variant="destructive" disabled={excluindo} onClick={onExcluirLote}>
            <Trash2 className="size-4" /> Excluir selecionados
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelecionados([])}>
            Limpar seleção
          </Button>
        </div>
      )}

      <EntityTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(o) => o.id}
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
        onRowClick={openEdit}
        emptyMessage="Nenhum objetivo cadastrado."
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        {...(podeExcluir
          ? { selectedKeys: selecionados, onSelectedKeysChange: setSelecionados }
          : {})}
        storageKey="objetivos"
      />

      <ObjetivoCopiarDialog
        open={copiarAberto}
        onOpenChange={setCopiarAberto}
        onCopiado={() => refetch()}
      />
      <ObjetivoGerarDialog
        open={gerarAberto}
        onOpenChange={setGerarAberto}
        onGerado={() => refetch()}
      />
    </div>
  );
}
