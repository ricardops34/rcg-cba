"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Cliente, TipoPessoa } from "@plataforma/contracts";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { apiFetch, ApiError } from "@/lib/api-client";
import { useVendedoresEscopo, vendedorFiltroLabel } from "@/hooks/use-vendedores-escopo";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { StatusQuickFilter, type StatusFilterValue } from "@/components/crud/status-quick-filter";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { useFiltrosUrl } from "@/hooks/use-filtros-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Landmark, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useAuthStore } from "@/stores/auth-store";
import {
  ClientesReceitaFaixa,
  ClientesReceitaLoteDialog,
  useExecucaoReceita,
} from "@/components/crud/clientes-receita-lote";
import { confirmar } from "@/components/ui/confirmar";

type SimNaoTodos = "todos" | "sim" | "nao";
type TipoPessoaFiltro = "todos" | TipoPessoa;

// A listagem devolve o vendedor da carteira junto (include no backend).
type ClienteRow = Cliente & {
  vendedor?: { id: string; nome: string; nomeReduzido: string | null } | null;
};

export default function ClientesPage() {
  const router = useRouter();
  // Filtros que podem vir prontos na URL — é assim que o botão do assistente
  // ("ver os 42 clientes ativos em Campo Grande") abre a tela já no recorte de
  // que se falou, em vez de despejar a base inteira. Ver `useFiltrosUrl`.
  const urlFiltros = useFiltrosUrl();
  const [search, setSearch] = useState(() => urlFiltros.texto("search") ?? "");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("razaoSocial");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  // Abre em "Ativos" (pedido do usuário, 2026-10-07); o link que já traz
  // ?ativo= (assistente) continua mandando.
  const [status, setStatus] = useState<StatusFilterValue>(() => {
    const ativo = urlFiltros.booleano("ativo");
    return ativo === undefined ? "ativos" : ativo ? "ativos" : "inativos";
  });
  const [tipoPessoa, setTipoPessoa] = useState<TipoPessoaFiltro>("todos");
  const [uf, setUf] = useState<string | undefined>(() => urlFiltros.texto("uf"));
  const [municipio, setMunicipio] = useState<string | undefined>(() =>
    urlFiltros.texto("municipio"),
  );
  const [cnae, setCnae] = useState<string | undefined>(() =>
    urlFiltros.texto("cnae"),
  );
  const [vendedorId, setVendedorId] = useState<string | undefined>(() =>
    urlFiltros.texto("vendedorId"),
  );
  const [carteira, setCarteira] = useState<SimNaoTodos>("todos");

  // Opções de vendedor já restritas ao escopo do usuário logado — não usa
  // /vendedores direto (aquele endpoint não tem restrição de carteira). uf
  // (faceta irmã já selecionada) restringe a lista a vendedores com cliente
  // naquela UF, e vice-versa (ufsEscopoQuery abaixo usa vendedorId).
  const vendedoresEscopoQuery = useVendedoresEscopo({ uf });
  const opcoesVendedor = vendedoresEscopoQuery.data?.data ?? [];
  const restrito = vendedoresEscopoQuery.data?.restrito ?? false;
  // Restrito a uma única opção = o próprio usuário; filtrar não faz sentido.
  const mostrarFiltroVendedor = !restrito || opcoesVendedor.length > 1;

  // UFs distintas presentes na carteira visível ao usuário — só lista o que
  // realmente existe no cadastro.
  const ufsEscopoQuery = useQuery({
    queryKey: ["clientes", "ufs-escopo", vendedorId],
    queryFn: () =>
      apiFetch<{ data: { uf: string; total: number }[] }>("/clientes/ufs-escopo", {
        query: { vendedorId },
      }),
  });
  const opcoesUf = ufsEscopoQuery.data?.data ?? [];

  // Atualização em lote pela Receita: grava no cadastro de muitos clientes
  // sem revisão campo a campo, por isso pede a permissão de aprovar (a rota
  // confere de novo). O andamento aparece para todos que abrem a tela.
  // Aprovar (administração) ou Importar (Gerente/Supervisor, 20/11/2026): o
  // lote da Receita, sem dar a aprovação de cadastro junto.
  const temPermissao = useAuthStore((s) => s.hasPermission);
  const podeAtualizarPelaReceita =
    temPermissao("clientes", "aprovar") || temPermissao("clientes", "importar");
  const [receitaAberto, setReceitaAberto] = useState(false);

  const { data, isLoading, isFetching, refetch, error } = useResourceList<ClienteRow>("clientes", {
    search,
    page,
    pageSize,
    sortBy,
    sortOrder,
    ...(status !== "todos" ? { ativo: status === "ativos" } : {}),
    ...(tipoPessoa !== "todos" ? { tipoPessoa } : {}),
    ...(uf ? { uf } : {}),
    ...(municipio ? { municipio } : {}),
    ...(cnae ? { cnae } : {}),
    ...(vendedorId ? { vendedorId } : {}),
    ...(carteira !== "todos" ? { carteira: carteira === "sim" } : {}),
  });
  const receita = useExecucaoReceita(() => void refetch());

  const { remove } = useResourceMutations("clientes");

  const openEdit = (c: ClienteRow) => router.push(`/cadastros/clientes/${c.id}`);

  const onDelete = async (c: ClienteRow) => {
    if (!(await confirmar({ titulo: `Excluir o cliente "${c.razaoSocial}"?`, acao: "Excluir", destrutiva: true }))) return;
    try {
      await remove.mutateAsync(c.id);
      toast.success("Cliente excluído");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao excluir cliente");
    }
  };

  const filtrosAtivos =
    tipoPessoa !== "todos" ||
    !!uf ||
    !!municipio ||
    !!cnae ||
    !!vendedorId ||
    carteira !== "todos";

  const limparFiltros = () => {
    setTipoPessoa("todos");
    setUf(undefined);
    setMunicipio(undefined);
    setCnae(undefined);
    setVendedorId(undefined);
    setCarteira("todos");
    setPage(1);
  };

  const columns: ColumnDef<ClienteRow>[] = [
    {
      header: "Razão social",
      sortKey: "razaoSocial",
      cell: (c) => (
        <div>
          <p className="font-medium">{c.razaoSocial}</p>
          {c.nomeFantasia && <p className="text-xs text-muted-foreground">{c.nomeFantasia}</p>}
        </div>
      ),
    },
    {
      header: "Código",
      sortKey: "codigoErp",
      cell: (c) => <span className="font-mono text-xs">{c.codigoErp || "—"}</span>,
    },
    {
      header: "CNPJ/CPF",
      sortKey: "cnpjCpf",
      cell: (c) => <span className="font-mono text-xs">{c.cnpjCpf || "—"}</span>,
    },
    {
      header: "Município/UF",
      sortKey: "municipio",
      cell: (c) =>
        c.municipio || c.uf ? (
          <span className="text-xs">{[c.municipio, c.uf].filter(Boolean).join("/")}</span>
        ) : (
          "—"
        ),
    },
    {
      header: "Vendedor",
      cell: (c) => (
        <span className="text-xs">{c.vendedor ? c.vendedor.nomeReduzido || c.vendedor.nome : "—"}</span>
      ),
    },
    {
      header: "Contato",
      cell: (c) => (
        <div className="text-xs">
          {c.telefone && <p>{c.telefone}</p>}
          {c.email && <p className="text-muted-foreground">{c.email}</p>}
          {!c.telefone && !c.email && "—"}
        </div>
      ),
    },
    { header: "Status", sortKey: "ativo", cell: (c) => <StatusDot active={c.ativo} /> },
    {
      header: "",
      className: "w-10",
      cell: (c) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8" onClick={(ev) => ev.stopPropagation()}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => openEdit(c)}>
              <Pencil className="size-4" /> Editar
            </DropdownMenuItem>
            {/* Cliente do ERP (chave de integração ou código ERP) não se exclui aqui; a API também recusa. */}
            {c.chave || c.codigoErp ? (
              <DropdownMenuItem disabled title="Cliente vindo do ERP: não pode ser excluído aqui">
                <Trash2 className="size-4" /> Excluir (cliente do ERP)
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem variant="destructive" onClick={() => onDelete(c)}>
                <Trash2 className="size-4" /> Excluir
              </DropdownMenuItem>
            )}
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
        onCreate={() => router.push("/cadastros/clientes/novo")}
        createLabel="Novo cliente"
        actions={
          <>
          {podeAtualizarPelaReceita && (
            <Button
              variant="outline"
              size="sm"
              disabled={receita.rodando}
              title={receita.rodando ? "Já há uma atualização em andamento" : undefined}
              onClick={() => setReceitaAberto(true)}
            >
              <Landmark className="size-4" /> Atualizar pela Receita
            </Button>
          )}
          <FiltersPopover active={filtrosAtivos} onClear={limparFiltros}>
            <div className="space-y-2">
              <FieldLabel>Tipo de pessoa</FieldLabel>
              <Select
                value={tipoPessoa}
                onValueChange={(v) => {
                  setTipoPessoa(v as TipoPessoaFiltro);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="juridica">Jurídica</SelectItem>
                  <SelectItem value="fisica">Física</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <FieldLabel>UF</FieldLabel>
              <Select
                value={uf ?? "todas"}
                onValueChange={(v) => {
                  setUf(v === "todas" ? undefined : v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas</SelectItem>
                  {opcoesUf.map((o) => (
                    <SelectItem key={o.uf} value={o.uf}>
                      {o.uf} ({o.total})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Município e CNAE entram como texto: são muitas opções para um
                select, e o caso de uso é o link que já vem com o valor pronto
                (do assistente ou de um favorito). Digitados à mão funcionam
                igual — município é o nome inteiro, CNAE é prefixo do código. */}
            <div className="space-y-2">
              <FieldLabel>Município</FieldLabel>
              <Input
                value={municipio ?? ""}
                placeholder="Nome do município"
                onChange={(e) => {
                  setMunicipio(e.target.value || undefined);
                  setPage(1);
                }}
              />
            </div>

            <div className="space-y-2">
              <FieldLabel>Ramo (CNAE)</FieldLabel>
              <Input
                value={cnae ?? ""}
                placeholder="2 a 7 dígitos, ex.: 5611"
                inputMode="numeric"
                onChange={(e) => {
                  const so = e.target.value.replace(/\D/g, "").slice(0, 7);
                  setCnae(so || undefined);
                  setPage(1);
                }}
              />
            </div>

            {mostrarFiltroVendedor && (
              <div className="space-y-2">
                <FieldLabel>Vendedor</FieldLabel>
                <Select
                  value={vendedorId ?? "none"}
                  onValueChange={(v) => {
                    setVendedorId(v === "none" ? undefined : v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Qualquer" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Qualquer</SelectItem>
                    {opcoesVendedor.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {vendedorFiltroLabel(v)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <FieldLabel>Cliente de carteira</FieldLabel>
              <Select
                value={carteira}
                onValueChange={(v) => {
                  setCarteira(v as SimNaoTodos);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="sim">Sim</SelectItem>
                  <SelectItem value="nao">Não</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </FiltersPopover>
          </>
        }
      />

      <ClientesReceitaFaixa execucao={receita.execucao} />
      <ClientesReceitaLoteDialog
        open={receitaAberto}
        onOpenChange={setReceitaAberto}
        onIniciado={() => void receita.refetch()}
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
        emptyMessage="Nenhum cliente cadastrado."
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
