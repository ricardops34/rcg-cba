"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { Categoria, Produto } from "@plataforma/contracts";
import { useResourceList } from "@/hooks/use-resource";
import { apiFetch, assetUrl } from "@/lib/api-client";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import {
  StatusQuickFilter,
  type StatusFilterValue,
} from "@/components/crud/status-quick-filter";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ProdutoSheet } from "@/components/comercial/produto-detalhe";
import { FileText, ImageIcon, Images } from "lucide-react";
import { useAuthStore } from "@/stores/auth-store";

type ProdutoRow = Produto & {
  categoria?: { id: string; descricao: string } | null;
  subCategoria?: { id: string; descricao: string } | null;
  armazem?: { id: string; descricao: string } | null;
};

export default function ProdutosPage() {
  const router = useRouter();
  const podeImportarFotos = useAuthStore((state) =>
    state.hasPermission("produtos", "importar"),
  );
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("descricao");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  // Abre nos ativos: é o catálogo que se vende. Os demais seguem a um clique.
  const [status, setStatus] = useState<StatusFilterValue>("ativos");
  const [categoriaId, setCategoriaId] = useState<string | undefined>(undefined);
  // O detalhe abre em cortina por cima da lista, como em Clientes e na
  // Posição de Cliente: navegar e voltar recriava a lista.
  const [produtoId, setProdutoId] = useState<string | null>(null);

  const categoriasQuery = useQuery({
    queryKey: ["categorias", "select", "raizes"],
    queryFn: () =>
      apiFetch<{ data: Categoria[] }>("/categorias", {
        query: { pageSize: 100, raiz: true, ativo: true, usado: true },
      }),
  });

  const { data, isLoading, isFetching, refetch, error } =
    useResourceList<ProdutoRow>("produtos", {
      search,
      page,
      pageSize,
      sortBy,
      sortOrder,
      ...(status !== "todos" ? { ativo: status === "ativos" } : {}),
      // Só o catálogo que se vende: categoria ativa e usada (como no Estoque).
      categoriaAtiva: true,
      ...(categoriaId ? { categoriaId } : {}),
    });

  const filtrosAtivos = !!categoriaId;
  const limparFiltros = () => {
    setCategoriaId(undefined);
    setPage(1);
  };

  const columns: ColumnDef<ProdutoRow>[] = [
    {
      header: "Foto",
      className: "w-14",
      cell: (p) => <MiniaturaProduto produto={p} />,
    },
    {
      header: "Código",
      sortKey: "codigoErp",
      cell: (p) => <span className="font-mono text-xs">{p.codigoErp}</span>,
    },
    {
      header: "Produto",
      sortKey: "descricao",
      cell: (p) => (
        <div>
          <p className="font-medium">{p.descricao}</p>
          {p.marca && (
            <p className="text-xs text-muted-foreground">{p.marca}</p>
          )}
        </div>
      ),
    },
    {
      header: "Categoria",
      cell: (p) =>
        p.categoria ? (
          <span>
            {p.categoria.descricao}
            {p.subCategoria && (
              <span className="text-muted-foreground">
                {" "}
                · {p.subCategoria.descricao}
              </span>
            )}
          </span>
        ) : (
          "—"
        ),
    },
    { header: "Unidade", cell: (p) => p.unidade || "—" },
    {
      header: "Status",
      sortKey: "ativo",
      cell: (p) => <StatusDot active={p.ativo} />,
    },
  ];

  return (
    <div data-tour="rotina" className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        actions={
          <>
            <FiltersPopover active={filtrosAtivos} onClear={limparFiltros}>
              <div className="space-y-2">
                <FieldLabel>Categoria</FieldLabel>
                <Select
                  value={categoriaId ?? "none"}
                  onValueChange={(v) => {
                    setCategoriaId(v === "none" ? undefined : v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Todas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Todas</SelectItem>
                    {(categoriasQuery.data?.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.descricao}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </FiltersPopover>
            {podeImportarFotos ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => router.push("/comercial/produtos/fotos")}
                >
                  <Images className="size-4" /> Importar fotos
                </Button>
                <Button
                  variant="outline"
                  onClick={() => router.push("/comercial/produtos/fichas")}
                >
                  <FileText className="size-4" /> Importar fichas
                </Button>
              </>
            ) : null}
          </>
        }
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
        rowKey={(p) => p.id}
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
        onRowClick={(p) => setProdutoId(p.id)}
        // No celular, cartão com a foto à esquerda — a tabela não cabe.
        mobileCard={(p) => (
          <div className="flex items-start gap-3">
            <MiniaturaProduto produto={p} tamanho="size-16" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-sm font-medium break-words">
                <span className="font-mono text-xs text-muted-foreground">{p.codigoErp}</span>{" "}
                {p.descricao}
              </p>
              {p.marca && <p className="text-xs text-muted-foreground">{p.marca}</p>}
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{p.categoria?.descricao ?? "Sem categoria"}</span>
                <span>· Und.: {p.unidade || "—"}</span>
                <StatusDot active={p.ativo} />
              </p>
            </div>
          </div>
        )}
        emptyMessage="Nenhum produto cadastrado."
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
      />

      <ProdutoSheet
        id={produtoId}
        completo
        onOpenChange={(aberto) => {
          if (!aberto) setProdutoId(null);
        }}
      />
    </div>
  );
}

/**
 * A foto principal do produto, pequena, no início da linha (pedido de
 * 2026-12-04). As fotos são padronizadas no envio (quadrado de 1200 px, fundo
 * branco — lib/padronizar-foto.ts), então o quadro quadrado não corta nem
 * deforma. Sem foto, um ícone no lugar para a coluna não ficar torta.
 */
function MiniaturaProduto({
  produto,
  tamanho = "size-10",
}: {
  produto: Produto;
  tamanho?: string;
}) {
  const foto = produto.fotos.find((f) => f.principal) ?? produto.fotos[0];
  // A miniatura (160 px, ~10 kB) quando existe; senão a foto inteira.
  const url = foto ? assetUrl(foto.miniaturaUrl ?? foto.url) : null;
  return (
    <div
      className={`${tamanho} flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white`}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-contain"
        />
      ) : (
        <ImageIcon className="size-4 text-muted-foreground/50" aria-hidden />
      )}
    </div>
  );
}
