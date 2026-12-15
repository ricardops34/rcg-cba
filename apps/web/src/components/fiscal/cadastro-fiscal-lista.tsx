"use client";

import { useState, type ReactNode } from "react";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList } from "@/hooks/use-resource";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface FiltroExtra {
  rotulo: string;
  param: string;
  opcoes: { valor: string; rotulo: string }[];
}

interface Props<T extends { id: string }> {
  /** Recurso da API (`/tes`, `/naturezas`, `/centros-custo`). */
  recurso: string;
  colunas: ColumnDef<T>[];
  vazio: string;
  /** Filtro de seleção além do Status (ex.: Entrada/Saída na TES). */
  filtroExtra?: FiltroExtra;
  storageKey?: string;
  onRowClick?: (linha: T) => void;
}

/**
 * Listagem dos cadastros fiscais da Central de Notas — espelhos read-only do
 * ERP: sem "Novo" e sem ações de linha (o cadastro entra e sai por
 * /integracao). Padrão de docs/padrao-telas.md: CrudHeader + EntityTable.
 */
export function CadastroFiscalLista<T extends { id: string }>({
  recurso,
  colunas,
  vazio,
  filtroExtra,
  storageKey,
  onRowClick,
}: Props<T>) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [status, setStatus] = useState<string | undefined>("true");
  const [extra, setExtra] = useState<string | undefined>(undefined);

  const { data, isLoading, isFetching, refetch, error } = useResourceList<T>(recurso, {
    search,
    page,
    pageSize,
    ...(sortBy ? { sortBy, sortOrder } : {}),
    ...(status ? { ativo: status } : {}),
    ...(filtroExtra && extra ? { [filtroExtra.param]: extra } : {}),
  });

  const filtrosAtivos = status !== "true" || !!extra;
  const limparFiltros = () => {
    setStatus("true");
    setExtra(undefined);
    setPage(1);
  };

  const selecao = (
    rotulo: string,
    valor: string | undefined,
    aoMudar: (v: string | undefined) => void,
    opcoes: { valor: string; rotulo: string }[],
  ): ReactNode => (
    <div className="space-y-2">
      <FieldLabel>{rotulo}</FieldLabel>
      <Select
        value={valor ?? "none"}
        onValueChange={(v) => {
          aoMudar(v === "none" ? undefined : v);
          setPage(1);
        }}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Todos" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Todos</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.valor} value={o.valor}>
              {o.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        actions={
          <FiltersPopover active={filtrosAtivos} onClear={limparFiltros}>
            {selecao("Status", status, setStatus, [
              { valor: "true", rotulo: "Ativos" },
              { valor: "false", rotulo: "Inativos" },
            ])}
            {filtroExtra && selecao(filtroExtra.rotulo, extra, setExtra, filtroExtra.opcoes)}
          </FiltersPopover>
        }
      />

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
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
        emptyMessage={vazio}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        storageKey={storageKey}
        onRowClick={onRowClick}
      />
    </div>
  );
}
