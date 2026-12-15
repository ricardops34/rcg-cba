"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Pencil, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  VINCULO_ANIVERSARIANTE_LABEL,
  type AniversarianteCadastro,
  type VinculoAniversariante,
} from "@plataforma/contracts";
import { useResourceMutations } from "@/hooks/use-resource";
import { useListaLocal } from "@/hooks/use-lista-local";
import { ApiError, apiFetch } from "@/lib/api-client";
import { diaMesBr } from "@/lib/aniversariantes";
import { useAuthStore } from "@/stores/auth-store";
import { AniversarianteDialog } from "@/components/crud/aniversariante-dialog";
import { AniversariantesImportarDialog } from "@/components/crud/aniversariantes-importar-dialog";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { Button } from "@/components/ui/button";
import { confirmar } from "@/components/ui/confirmar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const VINCULOS: VinculoAniversariante[] = ["usuario", "vendedor", "nenhum"];
const ORDENACAO = {
  nome: (a: AniversarianteCadastro) => a.nome,
  data: (a: AniversarianteCadastro) => a.mes * 100 + a.dia,
  setor: (a: AniversarianteCadastro) => a.setor,
  vinculo: (a: AniversarianteCadastro) => VINCULO_ANIVERSARIANTE_LABEL[a.vinculo],
};

// O aniversário de cada pessoa mora só aqui: usuário, vendedor, perfil e a carga
// do ERP leem e gravam no mesmo registro.
export default function AniversariantesPage() {
  const pode = useAuthStore((s) => s.hasPermission);
  const [search, setSearch] = useState("");
  const [vinculo, setVinculo] = useState<VinculoAniversariante | null>(null);
  const [editando, setEditando] = useState<AniversarianteCadastro | "novo" | null>(null);
  const [importando, setImportando] = useState(false);

  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["aniversariantes", "list"],
    queryFn: () => apiFetch<AniversarianteCadastro[]>("/aniversariantes"),
  });
  const { remove } = useResourceMutations("aniversariantes");

  const filtrados = useMemo(() => {
    const termo = semAcento(search.trim());
    return (data ?? []).filter(
      (a) =>
        (!vinculo || a.vinculo === vinculo) &&
        (!termo || semAcento(`${a.nome} ${a.setor ?? ""}`).includes(termo)),
    );
  }, [data, search, vinculo]);
  const lista = useListaLocal(filtrados, {
    tela: "aniversariantes",
    ordenacao: ORDENACAO,
    ordemInicial: { sortBy: "data", sortOrder: "asc" },
  });

  const podeEditar = pode("aniversariantes", "editar");
  const podeExcluir = pode("aniversariantes", "excluir");

  const excluir = async (a: AniversarianteCadastro) => {
    if (!(await confirmar({ titulo: `Excluir o aniversário de ${a.nome}?`, acao: "Excluir", destrutiva: true }))) return;
    try {
      await remove.mutateAsync(a.id);
      toast.success("Aniversariante excluído");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Erro ao excluir o aniversariante");
    }
  };

  const acoes = (a: AniversarianteCadastro) => {
    const excluivel = podeExcluir && a.vinculo !== "usuario";
    if (!podeEditar && !excluivel) return null;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label="Ações" variant="ghost" size="icon" className="size-8" onClick={(e) => e.stopPropagation()}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          {podeEditar && (
            <DropdownMenuItem onClick={() => setEditando(a)}>
              <Pencil className="size-4" /> Editar
            </DropdownMenuItem>
          )}
          {excluivel && (
            <DropdownMenuItem variant="destructive" onClick={() => void excluir(a)}>
              <Trash2 className="size-4" /> Excluir
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const colunas: ColumnDef<AniversarianteCadastro>[] = [
    { header: "Nome", sortKey: "nome", cell: (a) => <span className="font-medium">{a.nome}</span> },
    { header: "Aniversário", sortKey: "data", cell: (a) => <span className="tabular-nums">{diaMesBr(a.dia, a.mes)}</span> },
    { header: "Setor", sortKey: "setor", cell: (a) => a.setor || "—" },
    { header: "Vínculo", sortKey: "vinculo", cell: (a) => VINCULO_ANIVERSARIANTE_LABEL[a.vinculo] },
    { header: "", className: "w-10", cell: acoes },
  ];

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={setSearch}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        onCreate={pode("aniversariantes", "cadastrar") ? () => setEditando("novo") : undefined}
        createLabel="Novo aniversariante"
        placeholder="Buscar por nome ou setor..."
        actions={
          pode("aniversariantes", "importar") && (
            <Button variant="outline" onClick={() => setImportando(true)}>
              <Upload className="size-4" /> Importar planilha
            </Button>
          )
        }
      />
      <QuickFilterGroup>
        <QuickFilterButton active={!vinculo} onClick={() => setVinculo(null)}>
          Todos
        </QuickFilterButton>
        {VINCULOS.map((v) => (
          <QuickFilterButton key={v} active={vinculo === v} onClick={() => setVinculo(v)}>
            {VINCULO_ANIVERSARIANTE_LABEL[v]}
          </QuickFilterButton>
        ))}
      </QuickFilterGroup>

      <EntityTable
        columns={colunas}
        rows={lista.rows}
        rowKey={(a) => a.id}
        isLoading={isLoading}
        error={error}
        {...lista.tabela}
        onRowClick={podeEditar ? setEditando : undefined}
        mobileCard={(a) => (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-medium">{a.nome}</p>
              <p className="text-xs text-muted-foreground">
                {[a.setor, VINCULO_ANIVERSARIANTE_LABEL[a.vinculo]].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-sm tabular-nums">{diaMesBr(a.dia, a.mes)}</span>
              {acoes(a)}
            </div>
          </div>
        )}
        emptyMessage="Nenhum aniversariante. Inclua pelo botão Novo aniversariante ou importe uma planilha."
      />

      {editando && (
        <AniversarianteDialog
          key={editando === "novo" ? "novo" : editando.id}
          atual={editando === "novo" ? null : editando}
          onFechar={() => setEditando(null)}
        />
      )}
      {importando && <AniversariantesImportarDialog onFechar={() => setImportando(false)} />}
    </div>
  );
}
