"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Cnae } from "@plataforma/contracts";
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

export default function CnaesPage() {
  const router = useRouter();
  const ehAdminPlataforma =
    useAuthStore((state) => state.user?.administradorPlataforma) ?? false;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("descricao");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [status, setStatus] = useState<StatusFilterValue>("todos");

  const { data, isLoading, isFetching, refetch, error } = useResourceList<Cnae>("cnaes", {
    search,
    page,
    pageSize,
    sortBy,
    sortOrder,
    ...(status !== "todos" ? { ativo: status === "ativos" } : {}),
  });

  const { remove } = useResourceMutations("cnaes");

  const openEdit = (c: Cnae) => router.push(`/cadastros/cnaes/${c.id}`);

  const onDelete = async (c: Cnae) => {
    if (!(await confirmar({ titulo: `Excluir o CNAE "${c.descricao}"?`, acao: "Excluir", destrutiva: true }))) return;
    try {
      await remove.mutateAsync(c.id);
      toast.success("CNAE excluído");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao excluir CNAE");
    }
  };

  const todasColunas: ColumnDef<Cnae>[] = [
    { header: "Descrição", sortKey: "descricao", cell: (c) => <p className="font-medium">{c.descricao}</p> },
    {
      header: "Código",
      sortKey: "codigoErp",
      cell: (c) => <span className="font-mono text-xs">{c.codigoErp || "—"}</span>,
    },
    {
      header: "Subclasse",
      cell: (c) => <span className="font-mono text-xs">{c.subclasse || "—"}</span>,
    },
    { header: "Seção", sortKey: "secao", cell: (c) => c.secao || "—" },
    { header: "Status", sortKey: "ativo", cell: (c) => <StatusDot active={c.ativo} /> },
    {
      header: "",
      className: "w-10",
      cell: (c) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button aria-label="Ações" variant="ghost" size="icon" className="size-8" onClick={(ev) => ev.stopPropagation()}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openEdit(c)}>
              <Pencil className="size-4" /> Editar
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => onDelete(c)}>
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
        onCreate={ehAdminPlataforma ? () => router.push("/cadastros/cnaes/novo") : undefined}
        createLabel="Novo CNAE"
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
        rowKey={(c) => c.id}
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
        emptyMessage="Nenhum CNAE cadastrado."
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
