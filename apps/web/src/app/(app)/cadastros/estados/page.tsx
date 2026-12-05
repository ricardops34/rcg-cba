"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Estado } from "@plataforma/contracts";
import { useAuthStore } from "@/stores/auth-store";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { ApiError } from "@/lib/api-client";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { StatusQuickFilter, type StatusFilterValue } from "@/components/crud/status-quick-filter";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { confirmar } from "@/components/ui/confirmar";

export default function EstadosPage() {
  const router = useRouter();
  const ehAdminPlataforma =
    useAuthStore((state) => state.user?.administradorPlataforma) ?? false;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("sigla");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [status, setStatus] = useState<StatusFilterValue>("todos");

  const { data, isLoading, isFetching, refetch, error } = useResourceList<Estado>("estados", {
    search,
    page,
    pageSize,
    sortBy,
    sortOrder,
    ...(status !== "todos" ? { ativo: status === "ativos" } : {}),
  });

  const { remove } = useResourceMutations("estados");

  const openEdit = (e: Estado) => router.push(`/cadastros/estados/${e.id}`);

  const onDelete = async (e: Estado) => {
    if (!(await confirmar({ titulo: `Excluir o estado "${e.sigla}"?`, acao: "Excluir", destrutiva: true }))) return;
    try {
      await remove.mutateAsync(e.id);
      toast.success("Estado excluído");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao excluir estado");
    }
  };

  const todasColunas: ColumnDef<Estado>[] = [
    { header: "Sigla", sortKey: "sigla", cell: (e) => <p className="font-medium">{e.sigla}</p> },
    { header: "Descrição", sortKey: "descricao", cell: (e) => e.descricao },
    {
      header: "Cód. ERP",
      sortKey: "codigoErp",
      cell: (e) => <span className="font-mono text-xs">{e.codigoErp || "—"}</span>,
    },
    {
      header: "IBGE",
      cell: (e) => <span className="font-mono text-xs">{e.codigoIbge || "—"}</span>,
    },
    { header: "Status", sortKey: "ativo", cell: (e) => <StatusDot active={e.ativo} /> },
    {
      header: "",
      className: "w-10",
      cell: (e) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button aria-label="Ações" variant="ghost" size="icon" className="size-8" onClick={(ev) => ev.stopPropagation()}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openEdit(e)}>
              <Pencil className="size-4" /> Editar
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(e)}>
              <Trash2 className="size-4" /> Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  // Catálogo global: só a plataforma altera; as empresas apenas consultam.
  const columns = ehAdminPlataforma
    ? todasColunas
    : todasColunas.filter((c) => c.header !== "");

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
        onCreate={ehAdminPlataforma ? () => router.push("/cadastros/estados/novo") : undefined}
        createLabel="Novo estado"
      />

      <StatusQuickFilter
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      />

      <EntityTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(e) => e.id}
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
        emptyMessage="Nenhum estado cadastrado."
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
      />
    </div>
  );
}
