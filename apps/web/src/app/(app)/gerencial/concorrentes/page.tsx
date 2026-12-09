"use client";

import { useState } from "react";
import { toast } from "sonner";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { Concorrente } from "@plataforma/contracts";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { ApiError } from "@/lib/api-client";
import { numero } from "@/lib/formato";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { StatusQuickFilter, type StatusFilterValue } from "@/components/crud/status-quick-filter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { confirmar } from "@/components/ui/confirmar";

interface FormState {
  nome: string;
  cnpj: string;
  observacao: string;
  ativo: boolean;
}

const FORM_VAZIO: FormState = { nome: "", cnpj: "", observacao: "", ativo: true };

/**
 * Gerencial > Concorrentes (2026-12-09). No cliente: "Atendido por
 * concorrente" + qual. O vendedor cadastra na hora de dentro do cliente; aqui
 * se corrige o nome, se completa e se desativa.
 */
export default function ConcorrentesPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("nome");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [status, setStatus] = useState<StatusFilterValue>("todos");

  const [editando, setEditando] = useState<Concorrente | null>(null);
  const [aberto, setAberto] = useState(false);
  const [form, setForm] = useState<FormState>(FORM_VAZIO);

  const { data, isLoading, isFetching, refetch, error } = useResourceList<Concorrente>("concorrentes", {
    search,
    page,
    pageSize,
    sortBy,
    sortOrder,
    ...(status !== "todos" ? { ativo: status === "ativos" } : {}),
  });
  const { create, update, remove } = useResourceMutations("concorrentes");

  const abrir = (c: Concorrente | null) => {
    setEditando(c);
    setForm(
      c
        ? { nome: c.nome, cnpj: c.cnpj ?? "", observacao: c.observacao ?? "", ativo: c.ativo }
        : FORM_VAZIO,
    );
    setAberto(true);
  };

  const salvar = async () => {
    if (!form.nome.trim()) {
      toast.error("Informe o nome do concorrente");
      return;
    }
    const input = {
      nome: form.nome.trim(),
      cnpj: form.cnpj.trim() || null,
      observacao: form.observacao.trim() || null,
      ativo: form.ativo,
    };
    try {
      if (editando) {
        await update.mutateAsync({ id: editando.id, input });
        toast.success("Concorrente atualizado");
      } else {
        await create.mutateAsync(input);
        toast.success("Concorrente cadastrado");
      }
      setAberto(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao salvar o concorrente");
    }
  };

  const excluir = async (c: Concorrente) => {
    if (!(await confirmar({ titulo: `Excluir o concorrente "${c.nome}"?`, acao: "Excluir", destrutiva: true }))) return;
    try {
      await remove.mutateAsync(c.id);
      toast.success("Concorrente excluído");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao excluir");
    }
  };

  const columns: ColumnDef<Concorrente>[] = [
    { header: "Nome", sortKey: "nome", cell: (c) => <span className="font-medium">{c.nome}</span> },
    { header: "CNPJ", cell: (c) => <span className="font-mono text-xs">{c.cnpj || "—"}</span> },
    {
      header: "Clientes",
      className: "text-right",
      cell: (c) => <span className="tabular-nums">{numero(c.totalClientes ?? 0)}</span>,
    },
    {
      header: "Situação",
      sortKey: "ativo",
      cell: (c) => <StatusDot active={c.ativo} />,
    },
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
          <DropdownMenuContent align="end" onClick={(ev) => ev.stopPropagation()}>
            <DropdownMenuItem onClick={() => abrir(c)}>
              <Pencil className="size-4" /> Editar
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => excluir(c)}>
              <Trash2 className="size-4" /> Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        onCreate={() => abrir(null)}
        createLabel="Novo concorrente"
        placeholder="Buscar por nome ou CNPJ..."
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
        page={page}
        pageSize={pageSize}
        total={data?.total ?? 0}
        totalPages={data?.totalPages ?? 1}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(campo, ordem) => {
          setSortBy(campo);
          setSortOrder(ordem);
        }}
        onRowClick={abrir}
        emptyMessage="Nenhum concorrente cadastrado. O vendedor também pode cadastrar de dentro do cliente."
        mobileCard={(c) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{c.nome}</p>
              <p className="text-xs text-muted-foreground">{numero(c.totalClientes ?? 0)} cliente(s)</p>
            </div>
            <StatusDot active={c.ativo} />
          </div>
        )}
      />

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editando ? "Editar concorrente" : "Novo concorrente"}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(ev) => {
              ev.preventDefault();
              void salvar();
            }}
          >
            <div className="space-y-2">
              <FieldLabel htmlFor="concorrente-nome">Nome</FieldLabel>
              <Input
                id="concorrente-nome"
                value={form.nome}
                maxLength={120}
                autoFocus
                onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="concorrente-cnpj">CNPJ</FieldLabel>
              <Input
                id="concorrente-cnpj"
                value={form.cnpj}
                maxLength={20}
                onChange={(e) => setForm((f) => ({ ...f, cnpj: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="concorrente-obs">Observação</FieldLabel>
              <Textarea
                id="concorrente-obs"
                value={form.observacao}
                maxLength={1000}
                rows={3}
                onChange={(e) => setForm((f) => ({ ...f, observacao: e.target.value }))}
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="concorrente-ativo"
                checked={form.ativo}
                onCheckedChange={(v) => setForm((f) => ({ ...f, ativo: v }))}
              />
              <FieldLabel htmlFor="concorrente-ativo">Ativo</FieldLabel>
            </div>
            {editando && !form.ativo && (editando.totalClientes ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground">
                Inativo, ele sai da lista de escolha; os clientes já marcados continuam com ele.
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAberto(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={create.isPending || update.isPending}>
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
