"use client";

import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { SITUACAO_ENTREGA_LABEL, type NotaSaida } from "@plataforma/contracts";
import { useResourceList } from "@/hooks/use-resource";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import { BadgeEntrega } from "@/components/comercial/entrega-nota";
import { SegundaViaNota } from "@/components/comercial/segunda-via";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { Badge } from "@/components/ui/badge";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { moeda } from "@/lib/formato";

type NotaRow = NotaSaida & {
  cliente?: {
    id: string;
    razaoSocial: string;
    nomeFantasia: string | null;
  } | null;
  fornecedor?: {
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

// Consulta read-only, com o mesmo escopo hierárquico de Clientes.
export default function NotasSaidaPage() {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  const [ano, setAno] = useState("");
  const [mes, setMes] = useState<string | undefined>(undefined);
  const [entrega, setEntrega] = useState<string | undefined>(undefined);
  // Normais x devoluções de compra (tipo D, destinatário é fornecedor)
  const [aba, setAba] = useState<"normais" | "devolucoes">("normais");
  const devolucoes = aba === "devolucoes";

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
    useResourceList<NotaRow>("notas-saida", {
      search,
      page,
      pageSize,
      ...(sortBy ? { sortBy, sortOrder } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
      ...(ano && /^\d{4}$/.test(ano) ? { ano: Number(ano) } : {}),
      ...(mes ? { mes: Number(mes) } : {}),
      ...(entrega ? { entrega } : {}),
      devolucao: devolucoes,
    });

  const filtrosAtivos = vendedorIds.length > 0 || !!ano || !!mes || !!entrega;
  const limparFiltros = () => {
    setVendedorIds([]);
    setAno("");
    setMes(undefined);
    setEntrega(undefined);
    setPage(1);
  };

  const columns: ColumnDef<NotaRow>[] = [
    {
      header: "Nota",
      sortKey: "numero",
      cell: (n) => (
        <div className="flex items-center gap-2">
          <span className="font-mono font-medium">
            {n.numero}
            {n.serie && (
              <span className="text-muted-foreground">/{n.serie}</span>
            )}
          </span>
          {n.comodato && <Badge variant="outline">Comodato</Badge>}
        </div>
      ),
    },
    {
      header: "Emissão",
      sortKey: "dtEmissao",
      cell: (n) => dataCivilBr(n.dtEmissao),
    },
    devolucoes
      ? {
          header: "Fornecedor",
          cell: (n: NotaRow) => (
            <span className="text-xs">
              {n.fornecedor
                ? n.fornecedor.nomeFantasia || n.fornecedor.razaoSocial
                : "—"}
            </span>
          ),
        }
      : {
          header: "Cliente",
          cell: (n: NotaRow) => (
            <span className="text-xs">
              {n.cliente
                ? n.cliente.nomeFantasia || n.cliente.razaoSocial
                : "—"}
            </span>
          ),
        },
    ...(devolucoes
      ? []
      : [
          {
            header: "Vendedor",
            cell: (n: NotaRow) => (
              <span className="text-xs">
                {n.vendedor ? n.vendedor.nomeReduzido || n.vendedor.nome : "—"}
              </span>
            ),
          },
        ]),
    {
      header: "Vlr. itens",
      sortKey: "vlrItens",
      cell: (n) => moeda(n.vlrItens),
    },
    {
      header: "Vlr. bruto",
      sortKey: "vlrBruto",
      cell: (n) => moeda(n.vlrBruto),
    },
    {
      header: "Entrega",
      cell: (n) => (
        <div className="space-y-0.5">
          <BadgeEntrega situacao={n.entregaSituacao} />
          {n.transportadoraNome && (
            <p className="text-xs text-muted-foreground">{n.transportadoraNome}</p>
          )}
        </div>
      ),
    },
    {
      header: "Status",
      sortKey: "ativo",
      cell: (n) => <StatusDot active={n.ativo} />,
    },
    {
      header: "2ª via",
      className: "w-20 text-right",
      cell: (n) => (
        <SegundaViaNota notaId={n.id} numero={n.numero} temXml={n.temXml} />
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
            {mostrarFiltroVendedor && !devolucoes && (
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
              <FieldLabel>Entrega</FieldLabel>
              <Select
                value={entrega ?? "none"}
                onValueChange={(v) => {
                  setEntrega(v === "none" ? undefined : v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Todas</SelectItem>
                  <SelectItem value="em_aberto">
                    Por transportadora, não entregues
                  </SelectItem>
                  {Object.entries(SITUACAO_ENTREGA_LABEL).map(([v, rotulo]) => (
                    <SelectItem key={v} value={v}>
                      {rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <FieldLabel htmlFor="filtro-ano">Ano</FieldLabel>
              <Input
                id="filtro-ano"
                placeholder="Ex.: 2025"
                inputMode="numeric"
                maxLength={4}
                value={ano}
                onChange={(e) => {
                  setAno(e.target.value.replace(/\D/g, ""));
                  setPage(1);
                }}
              />
            </div>

            <div className="space-y-2">
              <FieldLabel>Mês</FieldLabel>
              <Select
                value={mes ?? "none"}
                onValueChange={(v) => {
                  setMes(v === "none" ? undefined : v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Todos</SelectItem>
                  {Array.from({ length: 12 }, (_, i) => String(i + 1)).map(
                    (m) => (
                      <SelectItem key={m} value={m}>
                        {m.padStart(2, "0")}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
          </FiltersPopover>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={aba}
          onValueChange={(v) => {
            setAba(v as "normais" | "devolucoes");
            setPage(1);
          }}
        >
          <TabsList>
            <TabsTrigger value="normais">Notas de saída</TabsTrigger>
            <TabsTrigger value="devolucoes">Devoluções de compra</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <EntityTable
        columns={columns}
        rows={data?.data ?? []}
        rowKey={(n) => n.id}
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
        onRowClick={(n) => router.push(`/comercial/notas-saida/${n.id}`)}
        emptyMessage={
          devolucoes ? "Nenhuma devolução de compra." : "Nenhuma nota de saída."
        }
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
