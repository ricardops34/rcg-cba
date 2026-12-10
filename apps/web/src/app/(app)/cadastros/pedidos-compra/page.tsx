"use client";

import { useState } from "react";
import type { PedidoCompra } from "@plataforma/contracts";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList } from "@/hooks/use-resource";
import { dataCivilBr } from "@/lib/data";
import { moeda } from "@/lib/formato";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { FornecedorCombobox } from "@/components/crud/fornecedor-combobox";
import { Badge } from "@/components/ui/badge";
import { FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PedidoCompraSheet } from "@/components/compras/pedido-compra-sheet";
import {
  SITUACAO_PEDIDO_COMPRA,
  SITUACAO_PEDIDO_COMPRA_LABEL,
  SITUACAO_PEDIDO_COMPRA_VARIANT,
} from "@/components/compras/pedido-compra-status";

// Espelho read-only da SC7 (Central de Notas): entra e sai por
// /integracao/pedidos-compra. Clique na linha abre os itens.
export default function PedidosCompraPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [situacao, setSituacao] = useState<string | undefined>(undefined);
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  const [detalheId, setDetalheId] = useState<string | null>(null);

  const { data, isLoading, isFetching, refetch, error } = useResourceList<PedidoCompra>("pedidos-compra", {
    search,
    page,
    pageSize,
    ativo: "true",
    ...(sortBy ? { sortBy, sortOrder } : {}),
    ...(situacao ? { situacao } : {}),
    ...(fornecedorId ? { fornecedorId } : {}),
  });

  const colunas: ColumnDef<PedidoCompra>[] = [
    { header: "Número", sortKey: "numero", cell: (p) => <span className="font-mono text-xs">{p.numero}</span> },
    { header: "Emissão", sortKey: "dtEmissao", cell: (p) => <span className="tabular-nums">{dataCivilBr(p.dtEmissao)}</span> },
    { header: "Código", cell: (p) => <span className="font-mono text-xs">{p.fornecedor?.codigoErp ?? "—"}</span> },
    { header: "Fornecedor", cell: (p) => <span className="font-medium">{p.fornecedor?.razaoSocial ?? "—"}</span> },
    {
      header: "Vl. Total",
      sortKey: "vlrTotal",
      className: "text-right",
      cell: (p) => <span className="tabular-nums">{moeda(p.vlrTotal)}</span>,
    },
    {
      header: "Situação",
      sortKey: "situacao",
      cell: (p) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={SITUACAO_PEDIDO_COMPRA_VARIANT[p.situacao]}>{SITUACAO_PEDIDO_COMPRA_LABEL[p.situacao]}</Badge>
          {p.liberado === false && <Badge variant="destructive">Bloqueado</Badge>}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        placeholder="Buscar número ou fornecedor..."
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        actions={
          <FiltersPopover
            active={!!situacao || !!fornecedorId}
            onClear={() => {
              setSituacao(undefined);
              setFornecedorId(null);
              setPage(1);
            }}
          >
            <div className="space-y-2">
              <FieldLabel>Situação</FieldLabel>
              <Select
                value={situacao ?? "none"}
                onValueChange={(v) => {
                  setSituacao(v === "none" ? undefined : v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Todas</SelectItem>
                  {SITUACAO_PEDIDO_COMPRA.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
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
          </FiltersPopover>
        }
      />

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(p) => p.id}
        onRowClick={(p) => setDetalheId(p.id)}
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
        emptyMessage="Nenhum pedido de compra."
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        storageKey="cadastros-pedidos-compra"
      />

      <PedidoCompraSheet id={detalheId} onOpenChange={(open) => !open && setDetalheId(null)} />
    </div>
  );
}
