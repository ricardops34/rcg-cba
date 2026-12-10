"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { AmarracaoProduto, AmarracaoTipo } from "@plataforma/contracts";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { useAuthStore } from "@/stores/auth-store";
import { ApiError } from "@/lib/api-client";
import { codigoClienteErp } from "@/lib/codigo-cliente";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { confirmar } from "@/components/ui/confirmar";
import { AmarracaoDialog } from "@/components/fiscal/amarracao-dialog";
import {
  SITUACAO_AMARRACAO,
  SITUACAO_AMARRACAO_LABEL,
  SITUACAO_AMARRACAO_VARIANT,
} from "@/components/fiscal/amarracao-status";

/**
 * Amarração produto × fornecedor (SA5) e produto × cliente (SA7) — Central de
 * Notas, fase 1b. O ERP manda; a tela inclui e altera, e a mudança fica
 * "Aguardando ERP" até o ERP gravar e confirmar.
 */
export default function AmarracoesProdutoPage() {
  const [tipo, setTipo] = useState<AmarracaoTipo>("fornecedor");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [situacao, setSituacao] = useState<string | undefined>(undefined);
  const [dialogo, setDialogo] = useState<{ aberta: boolean; amarracao: AmarracaoProduto | null }>({
    aberta: false,
    amarracao: null,
  });

  const podeCadastrar = useAuthStore((s) => s.hasPermission("amarracoes-produto", "cadastrar"));
  const podeEditar = useAuthStore((s) => s.hasPermission("amarracoes-produto", "editar"));
  const podeExcluir = useAuthStore((s) => s.hasPermission("amarracoes-produto", "excluir"));

  const { data, isLoading, isFetching, refetch, error } = useResourceList<AmarracaoProduto>("amarracoes-produto", {
    tipo,
    search,
    page,
    ativo: "true",
    pageSize,
    ...(sortBy ? { sortBy, sortOrder } : {}),
    ...(situacao ? { situacaoErp: situacao } : {}),
  });
  const { remove } = useResourceMutations("amarracoes-produto");

  const excluir = async (a: AmarracaoProduto) => {
    if (
      !(await confirmar({
        titulo: `Excluir a amarração do código ${a.codigoParceiro}?`,
        descricao: "Ela ainda não foi gravada no ERP e sai da fila de envio.",
        acao: "Excluir",
        destrutiva: true,
      }))
    )
      return;
    try {
      await remove.mutateAsync(a.id);
      toast.success("Amarração excluída");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao excluir a amarração");
    }
  };

  const parceiro = (a: AmarracaoProduto) => a.fornecedor ?? a.cliente;
  const colunas: ColumnDef<AmarracaoProduto>[] = [
    {
      header: "Código",
      cell: (a) => (
        <span className="font-mono text-xs">
          {(tipo === "cliente" ? codigoClienteErp(parceiro(a)?.codigoErp) : parceiro(a)?.codigoErp) || "—"}
        </span>
      ),
    },
    {
      header: tipo === "fornecedor" ? "Fornecedor" : "Cliente",
      cell: (a) => <span className="font-medium">{parceiro(a)?.razaoSocial ?? "—"}</span>,
    },
    {
      header: tipo === "fornecedor" ? "Cód. no Fornecedor" : "Cód. no Cliente",
      sortKey: "codigoParceiro",
      cell: (a) => <span className="font-mono text-xs">{a.codigoParceiro}</span>,
    },
    {
      header: "Descrição no Parceiro",
      sortKey: "descricaoParceiro",
      cell: (a) => <span className="text-xs">{a.descricaoParceiro || "—"}</span>,
    },
    { header: "Cód. Produto", cell: (a) => <span className="font-mono text-xs">{a.produto.codigoErp || "—"}</span> },
    { header: "Produto", cell: (a) => a.produto.descricao },
    ...(tipo === "fornecedor"
      ? [
          {
            header: "Unid. NF-e",
            cell: (a: AmarracaoProduto) =>
              a.unidadeNfe === "2"
                ? `2ª (${a.produto.segundaUnidade ?? "—"})`
                : `1ª (${a.produto.unidade ?? "—"})`,
          },
        ]
      : []),
    {
      header: "Situação",
      sortKey: "situacaoErp",
      cell: (a) => {
        const selo = <Badge variant={SITUACAO_AMARRACAO_VARIANT[a.situacaoErp]}>{SITUACAO_AMARRACAO_LABEL[a.situacaoErp]}</Badge>;
        return a.erroErp ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span>{selo}</span>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm whitespace-pre-wrap">{a.erroErp}</TooltipContent>
          </Tooltip>
        ) : (
          selo
        );
      },
    },
    ...(podeEditar || podeExcluir
      ? [
          {
            header: "",
            className: "w-10",
            cell: (a: AmarracaoProduto) => (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button aria-label="Ações" variant="ghost" size="icon" className="size-8">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {podeEditar && (
                    <DropdownMenuItem onClick={() => setDialogo({ aberta: true, amarracao: a })}>
                      <Pencil className="size-4" /> Alterar
                    </DropdownMenuItem>
                  )}
                  {podeExcluir && !a.chave && (
                    <DropdownMenuItem variant="destructive" onClick={() => excluir(a)}>
                      <Trash2 className="size-4" /> Excluir
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          },
        ]
      : []),
  ];

  const selecao = (rotulo: string, valor: string | undefined, aoMudar: (v: string | undefined) => void, opcoes: { value: string; label: string }[]): ReactNode => (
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
          <SelectValue placeholder="Todas" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">Todas</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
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
        placeholder="Buscar código, produto ou parceiro..."
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        onCreate={podeCadastrar ? () => setDialogo({ aberta: true, amarracao: null }) : undefined}
        createLabel="Nova amarração"
        actions={
          <FiltersPopover
            active={!!situacao}
            onClear={() => {
              setSituacao(undefined);
              setPage(1);
            }}
          >
            {selecao("Situação", situacao, setSituacao, SITUACAO_AMARRACAO)}
          </FiltersPopover>
        }
      />

      <QuickFilterGroup>
        {(
          [
            ["fornecedor", "Produto × fornecedor"],
            ["cliente", "Produto × cliente"],
          ] as const
        ).map(([valor, rotulo]) => (
          <QuickFilterButton
            key={valor}
            active={tipo === valor}
            onClick={() => {
              setTipo(valor);
              setPage(1);
            }}
          >
            {rotulo}
          </QuickFilterButton>
        ))}
      </QuickFilterGroup>

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(a) => a.id}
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
        emptyMessage="Nenhuma amarração."
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        storageKey={`cadastros-amarracoes-${tipo}`}
      />

      <AmarracaoDialog
        aberta={dialogo.aberta}
        onOpenChange={(aberta) => setDialogo((d) => ({ ...d, aberta }))}
        amarracao={dialogo.amarracao}
        tipoInicial={tipo}
      />
    </div>
  );
}
