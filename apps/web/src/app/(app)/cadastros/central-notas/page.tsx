"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import type { DocumentoRecebido, DocumentoRecebidoGrupo, DocumentoRecebidoResumo } from "@plataforma/contracts";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList } from "@/hooks/use-resource";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { moeda } from "@/lib/formato";
import { useAuthStore } from "@/stores/auth-store";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { FornecedorCombobox } from "@/components/crud/fornecedor-combobox";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DocumentoRecebidoSheet } from "@/components/fiscal/documento-recebido-sheet";
import { EnviarXmlDialog } from "@/components/fiscal/enviar-xml-dialog";
import { SefazColetaPainel } from "@/components/fiscal/sefaz-coleta-painel";
import {
  GRUPOS_DOCUMENTO,
  GRUPO_DOCUMENTO_LABEL,
  GRUPO_DOCUMENTO_VARIANT,
  MODELO_DOCUMENTO_LABEL,
  ORIGEM_DOCUMENTO_LABEL,
} from "@/components/fiscal/documento-recebido-status";

// Central de Notas (docs/planos/2026-12-10-central-de-notas.md): documentos
// fiscais emitidos contra a empresa — XML enviado na tela, vindo do ERP e
// coletado na SEFAZ (fase 3b), que é o que torna o "não lançado" completo.
export default function CentralNotasPage() {
  const queryClient = useQueryClient();
  const podeEnviar = useAuthStore((s) => s.hasPermission("central-notas", "cadastrar"));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [grupo, setGrupo] = useState<DocumentoRecebidoGrupo | undefined>("nao_lancado");
  const [modelo, setModelo] = useState<string | undefined>(undefined);
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  const [emissaoDe, setEmissaoDe] = useState("");
  const [emissaoAte, setEmissaoAte] = useState("");
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const filtros = {
    ...(search ? { search } : {}),
    ...(modelo ? { modelo } : {}),
    ...(fornecedorId ? { fornecedorId } : {}),
    ...(emissaoDe ? { emissaoDe } : {}),
    ...(emissaoAte ? { emissaoAte } : {}),
  };

  const { data, isLoading, isFetching, refetch, error } = useResourceList<DocumentoRecebido>("central-notas", {
    page,
    pageSize,
    ...filtros,
    ...(grupo ? { grupo } : {}),
    ...(sortBy ? { sortBy, sortOrder } : {}),
  });

  const { data: resumo } = useQuery({
    queryKey: ["central-notas", "resumo", filtros],
    queryFn: () => apiFetch<DocumentoRecebidoResumo>("/central-notas/resumo", { query: filtros }),
  });

  const recarregar = () => {
    void queryClient.invalidateQueries({ queryKey: ["central-notas"] });
  };

  const contagem = (g: DocumentoRecebidoGrupo) => resumo?.grupos.find((x) => x.grupo === g);

  const colunas: ColumnDef<DocumentoRecebido>[] = [
    { header: "Emissão", sortKey: "dtEmissao", cell: (d) => <span className="tabular-nums">{dataCivilBr(d.dtEmissao)}</span> },
    {
      header: "Idade",
      className: "text-right",
      cell: (d) =>
        d.idadeDias === null ? (
          "—"
        ) : (
          <span className={d.grupo === "nao_lancado" && d.idadeDias > 30 ? "font-medium text-destructive tabular-nums" : "tabular-nums"}>
            {d.idadeDias} d
          </span>
        ),
    },
    { header: "Modelo", cell: (d) => MODELO_DOCUMENTO_LABEL[d.modelo] },
    {
      header: "Número",
      sortKey: "numero",
      cell: (d) => (
        <span className="font-mono text-xs">
          {d.numero ?? "—"}
          {d.serie ? `/${d.serie}` : ""}
        </span>
      ),
    },
    {
      header: "Código",
      cell: (d) => <span className="font-mono text-xs">{(d.fornecedor ?? d.cliente)?.codigoErp ?? "—"}</span>,
    },
    {
      header: "Emitente",
      sortKey: "emitenteNome",
      cell: (d) => <span className="font-medium">{d.emitenteNome ?? "—"}</span>,
    },
    {
      header: "Vl. Total",
      sortKey: "valorTotal",
      className: "text-right",
      cell: (d) => <span className="tabular-nums">{moeda(d.valorTotal)}</span>,
    },
    {
      header: "Situação",
      cell: (d) => (
        <span className="flex flex-wrap gap-1">
          <Badge variant={GRUPO_DOCUMENTO_VARIANT[d.grupo]}>{GRUPO_DOCUMENTO_LABEL[d.grupo]}</Badge>
          {d.grupo === "cancelado" && d.notaEntrada && <Badge variant="destructive">Lançado no ERP</Badge>}
          {d.grupo === "lancado" && d.notaEntrada?.classificacao === "pre_nota" && (
            <Badge variant="outline">Pré-nota</Badge>
          )}
          {d.grupo === "lancado" && d.notaEntrada?.classificacao === "classificada" && (
            <Badge variant="secondary">Classificada</Badge>
          )}
          {d.manifestacao === "erro" ? (
            <Badge variant="destructive">Ciência com erro</Badge>
          ) : (
            !d.temXml && <Badge variant="outline">Sem XML</Badge>
          )}
        </span>
      ),
    },
    { header: "Origem", cell: (d) => <span className="text-xs">{ORIGEM_DOCUMENTO_LABEL[d.origem]}</span> },
  ];

  const filtroAtivo = !!modelo || !!fornecedorId || !!emissaoDe || !!emissaoAte;

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        placeholder="Buscar emitente, número, CNPJ ou chave..."
        onRefresh={() => {
          void refetch();
          recarregar();
        }}
        isRefreshing={isFetching}
        actions={
          <>
            <FiltersPopover
              active={filtroAtivo}
              onClear={() => {
                setModelo(undefined);
                setFornecedorId(null);
                setEmissaoDe("");
                setEmissaoAte("");
                setPage(1);
              }}
            >
              <div className="space-y-2">
                <FieldLabel>Modelo</FieldLabel>
                <Select
                  value={modelo ?? "none"}
                  onValueChange={(v) => {
                    setModelo(v === "none" ? undefined : v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Todos</SelectItem>
                    {Object.entries(MODELO_DOCUMENTO_LABEL).map(([valor, rotulo]) => (
                      <SelectItem key={valor} value={valor}>
                        {rotulo}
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
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <FieldLabel>Emissão de</FieldLabel>
                  <Input
                    type="date"
                    value={emissaoDe}
                    onChange={(e) => {
                      setEmissaoDe(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <FieldLabel>Até</FieldLabel>
                  <Input
                    type="date"
                    value={emissaoAte}
                    onChange={(e) => {
                      setEmissaoAte(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
              </div>
            </FiltersPopover>
            {podeEnviar && (
              <Button onClick={() => setEnviando(true)}>
                <FileUp className="size-4" />
                Enviar XML
              </Button>
            )}
          </>
        }
      />

      <QuickFilterGroup>
        {GRUPOS_DOCUMENTO.map((g) => {
          const c = contagem(g.value);
          return (
            <QuickFilterButton
              key={g.value}
              active={grupo === g.value}
              onClick={() => {
                setGrupo(g.value);
                setPage(1);
              }}
            >
              {g.label}
              {c ? (
                <span className="ml-1 tabular-nums text-muted-foreground">
                  {c.quantidade}
                  {c.quantidade > 0 ? ` · ${moeda(c.valor)}` : ""}
                </span>
              ) : null}
            </QuickFilterButton>
          );
        })}
        <QuickFilterButton
          active={!grupo}
          onClick={() => {
            setGrupo(undefined);
            setPage(1);
          }}
        >
          Todos
        </QuickFilterButton>
      </QuickFilterGroup>

      <SefazColetaPainel />

      {!!resumo?.canceladosLancados && (
        <p className="text-sm text-destructive">
          {resumo.canceladosLancados} documento(s) cancelado(s) na SEFAZ já estão lançados no ERP — confira e estorne a
          nota de entrada.
        </p>
      )}

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(d) => d.id}
        onRowClick={(d) => setDetalheId(d.id)}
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
        emptyMessage={
          grupo === "nao_lancado"
            ? "Nenhum documento sem lançar. Envie o XML pelo botão Enviar XML."
            : "Nenhum documento com esses filtros."
        }
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        storageKey="cadastros-central-notas"
      />

      <DocumentoRecebidoSheet
        id={detalheId}
        onOpenChange={(open) => !open && setDetalheId(null)}
        onAlterado={recarregar}
      />
      <EnviarXmlDialog open={enviando} onOpenChange={setEnviando} onEnviado={recarregar} />
    </div>
  );
}
