"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { TituloReceber } from "@plataforma/contracts";
import { useResourceList } from "@/hooks/use-resource";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { useFiltrosUrl } from "@/hooks/use-filtros-url";
import { TituloStatusBadge } from "@/components/comercial/titulo-status-badge";
import { SegundaViaTitulo } from "@/components/comercial/segunda-via";
import { FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { moeda } from "@/lib/formato";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";

type TituloRow = TituloReceber & {
  cliente?: {
    id: string;
    razaoSocial: string;
    nomeFantasia: string | null;
  } | null;
  vendedor?: { id: string; nome: string; nomeReduzido: string | null } | null;
};

interface VendedorEscopo {
  id: string;
  nome: string;
  nomeReduzido: string | null;
}

const dataBr = dataCivilBr;

// Consulta read-only, com o mesmo escopo hierárquico de Clientes.
export default function TitulosReceberPage() {
  const router = useRouter();
  // Filtros que podem vir do link do assistente — ver `useFiltrosUrl`. O
  // cliente é só leitura: quem chega por "os títulos vencidos do cliente X"
  // sai do recorte trocando de tela, não mexendo num controle.
  const urlFiltros = useFiltrosUrl();
  const [search, setSearch] = useState(() => urlFiltros.texto("search") ?? "");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [clienteId] = useState(() => urlFiltros.texto("clienteId"));
  const [vendedorIds, setVendedorIds] = useState<string[]>(() =>
    // O link do assistente manda um vendedor; a tela aceita vários.
    (urlFiltros.texto("vendedorIds") ?? urlFiltros.texto("vendedorId") ?? "")
      .split(",")
      .filter(Boolean),
  );
  const [status, setStatus] = useState<
    "todos" | "aberto" | "vencido" | "baixado"
  >(
    () =>
      urlFiltros.opcao("status", ["aberto", "vencido", "baixado"] as const) ??
      "todos",
  );

  const escopoQuery = useQuery({
    queryKey: ["escopo", "vendedores"],
    queryFn: () =>
      apiFetch<{ data: VendedorEscopo[]; restrito: boolean }>(
        "/escopo/vendedores",
      ),
  });
  const opcoesVendedor = escopoQuery.data?.data ?? [];
  const restrito = escopoQuery.data?.restrito ?? false;
  const mostrarFiltroVendedor = !restrito || opcoesVendedor.length > 1;

  const { data, isLoading, isFetching, refetch, error } =
    useResourceList<TituloRow>("titulos-receber", {
      search,
      page,
      pageSize,
      ...(sortBy ? { sortBy, sortOrder } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
      ...(clienteId ? { clienteId } : {}),
      ...(status !== "todos" ? { status } : {}),
    });

  const filtrosAtivos = vendedorIds.length > 0 || status !== "todos";
  const limparFiltros = () => {
    setVendedorIds([]);
    setStatus("todos");
    setPage(1);
  };

  const columns: ColumnDef<TituloRow>[] = [
    {
      header: "Título",
      sortKey: "numero",
      cell: (t) => (
        <span className="font-mono font-medium">
          {t.prefixo && (
            <span className="text-muted-foreground">{t.prefixo}-</span>
          )}
          {t.numero}
          {t.parcela && (
            <span className="text-muted-foreground">/{t.parcela}</span>
          )}
        </span>
      ),
    },
    {
      header: "Cliente",
      cell: (t) => (
        <span className="text-xs">
          {t.cliente ? t.cliente.nomeFantasia || t.cliente.razaoSocial : "—"}
        </span>
      ),
    },
    {
      header: "Vendedor",
      cell: (t) => (
        <span className="text-xs">
          {t.vendedor ? t.vendedor.nomeReduzido || t.vendedor.nome : "—"}
        </span>
      ),
    },
    { header: "Emissão", sortKey: "emissao", cell: (t) => dataBr(t.emissao) },
    {
      header: "Vencimento",
      sortKey: "vencimento",
      cell: (t) => <div>{dataBr(t.vencimento)}{t.vencimentoEfetivo && t.vencimentoEfetivo !== t.vencimento && <p className="text-xs text-muted-foreground">Dia útil: {dataBr(t.vencimentoEfetivo)}</p>}</div>,
    },
    { header: "Valor", sortKey: "valor", cell: (t) => moeda(t.valor) },
    { header: "Saldo", sortKey: "saldo", cell: (t) => moeda(t.saldo) },
    { header: "Status", cell: (t) => <TituloStatusBadge status={t.status} /> },
    {
      header: "Data de baixa",
      sortKey: "dtBaixa",
      cell: (t) => dataBr(t.dtBaixa),
    },
    {
      header: "Boleto",
      className: "w-16 text-right",
      cell: (t) => (
        <SegundaViaTitulo
          tituloId={t.id}
          numero={t.numero}
          temBoleto={t.temBoleto}
          status={t.status}
        />
      ),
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
          <FiltersPopover active={filtrosAtivos} onClear={limparFiltros}>
            {mostrarFiltroVendedor && (
              <div className="space-y-2">
                <FieldLabel>Vendedor</FieldLabel>
                <VendedoresMultiSelect
                  value={vendedorIds}
                  onChange={(ids) => {
                    setVendedorIds(ids);
                    setPage(1);
                  }}
                />
              </div>
            )}

            <div className="space-y-2">
              <FieldLabel>Status</FieldLabel>
              <Select
                value={status}
                onValueChange={(v) => {
                  setStatus(v as "todos" | "aberto" | "vencido" | "baixado");
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  <SelectItem value="aberto">Aberto</SelectItem>
                  <SelectItem value="vencido">Vencido</SelectItem>
                  <SelectItem value="baixado">Baixado</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </FiltersPopover>
        }
      />

      <EntityTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(t) => t.id}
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
        onRowClick={(t) => router.push(`/comercial/titulos-receber/${t.id}`)}
        emptyMessage="Nenhum título a receber."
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
