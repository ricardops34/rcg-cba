"use client";

import { useState } from "react";
import {
  EMAIL_ENVIADO_STATUS,
  EMAIL_ENVIADO_STATUS_LABEL,
  EMAIL_ENVIADO_TIPOS,
  EMAIL_ENVIADO_TIPO_LABEL,
  type EmailEnviado,
  type EmailEnviadoStatus,
  type EmailEnviadoTipo,
} from "@plataforma/contracts";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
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
import { useResourceList } from "@/hooks/use-resource";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { codigoClienteErp } from "@/lib/codigo-cliente";

/**
 * Comercial > E-mails Enviados (docs/planos/2026-12-07-acompanhamento-emails.md):
 * o vendedor acompanha os e-mails dos clientes dele; supervisor e gerente, os
 * da equipe. O recorte é da API.
 */

type Para = "todos" | "cliente" | "equipe";
const PARA: [Para, string][] = [
  ["todos", "Todos"],
  ["cliente", "Clientes"],
  ["equipe", "Equipe"],
];

const COR_STATUS: Record<
  EmailEnviadoStatus,
  "default" | "secondary" | "outline" | "destructive"
> = {
  enviando: "outline",
  enviado: "secondary",
  aberto: "default",
  lido: "default",
  respondido: "default",
  devolvido: "destructive",
  falhou: "destructive",
  sem_email: "outline",
};

const dataHora = (v: string) => new Date(v).toLocaleString("pt-BR");
const nomeVendedor = (e: EmailEnviado) => e.vendedor?.nomeReduzido || e.vendedor?.nome || "—";
const recebedor = (e: EmailEnviado) => e.cliente?.razaoSocial ?? e.usuarioNome ?? "—";

const Situacao = ({ e }: { e: EmailEnviado }) => (
  <div className="space-y-1">
    <Badge variant={COR_STATUS[e.status]}>{EMAIL_ENVIADO_STATUS_LABEL[e.status]}</Badge>
    {e.statusEm && <p className="text-xs text-muted-foreground">{dataHora(e.statusEm)}</p>}
    {e.erro && (
      <p className="max-w-64 text-xs whitespace-normal text-muted-foreground">{e.erro}</p>
    )}
  </div>
);

const colunas: ColumnDef<EmailEnviado>[] = [
  { header: "Enviado em", sortKey: "createdAt", cell: (e) => dataHora(e.createdAt) },
  { header: "Tipo", cell: (e) => EMAIL_ENVIADO_TIPO_LABEL[e.tipo] },
  {
    header: "Código",
    cell: (e) => (
      <span className="font-mono text-xs">{codigoClienteErp(e.cliente?.codigoErp) ?? "—"}</span>
    ),
  },
  {
    header: "Cliente ou usuário",
    className: "whitespace-normal",
    cell: (e) => <span className="block max-w-72 font-medium">{recebedor(e)}</span>,
  },
  { header: "E-mail", cell: (e) => e.destino ?? "—" },
  {
    header: "Assunto",
    className: "whitespace-normal",
    cell: (e) => <span className="block max-w-80">{e.assunto}</span>,
  },
  { header: "Vendedor", cell: nomeVendedor },
  { header: "Enviado por", cell: (e) => e.autorNome ?? "Automático" },
  { header: "Situação", cell: (e) => <Situacao e={e} /> },
];

export default function EmailsEnviadosPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [para, setPara] = useState<Para>("todos");
  const [tipo, setTipo] = useState<EmailEnviadoTipo | "todos">("todos");
  const [status, setStatus] = useState<EmailEnviadoStatus | "todos">("todos");
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [posicaoId, setPosicaoId] = useState<string | null>(null);
  const vendedores = useVendedoresEscopo().data?.data ?? [];

  const { data, isLoading, isFetching, refetch, error } = useResourceList<EmailEnviado>(
    "emails-enviados",
    {
      search,
      page,
      pageSize,
      sortBy: "createdAt",
      sortOrder,
      ...(para !== "todos" ? { para } : {}),
      ...(tipo !== "todos" ? { tipo } : {}),
      ...(status !== "todos" ? { status } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
      ...(de ? { de } : {}),
      ...(ate ? { ate } : {}),
    },
  );

  /** Todo filtro volta para a primeira página. */
  const filtrar =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={filtrar(setSearch)}
        placeholder="Cliente, e-mail ou assunto"
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        actions={
          <FiltersPopover
            active={
              tipo !== "todos" || status !== "todos" || vendedorIds.length > 0 || !!de || !!ate
            }
            onClear={() => {
              setTipo("todos");
              setStatus("todos");
              setVendedorIds([]);
              setDe("");
              setAte("");
              setPage(1);
            }}
          >
            {vendedores.length > 1 && (
              <div className="space-y-2">
                <FieldLabel>Vendedor</FieldLabel>
                <VendedoresMultiSelect value={vendedorIds} onChange={filtrar(setVendedorIds)} />
              </div>
            )}
            <div className="space-y-2">
              <FieldLabel>Tipo</FieldLabel>
              <Select
                value={tipo}
                onValueChange={(v) => filtrar(setTipo)(v as EmailEnviadoTipo | "todos")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {EMAIL_ENVIADO_TIPOS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {EMAIL_ENVIADO_TIPO_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <FieldLabel>Situação</FieldLabel>
              <Select
                value={status}
                onValueChange={(v) => filtrar(setStatus)(v as EmailEnviadoStatus | "todos")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas</SelectItem>
                  {EMAIL_ENVIADO_STATUS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {EMAIL_ENVIADO_STATUS_LABEL[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="emails-de">De</FieldLabel>
              <Input
                id="emails-de"
                type="date"
                value={de}
                onChange={(ev) => filtrar(setDe)(ev.target.value)}
              />
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="emails-ate">Até</FieldLabel>
              <Input
                id="emails-ate"
                type="date"
                value={ate}
                onChange={(ev) => filtrar(setAte)(ev.target.value)}
              />
            </div>
          </FiltersPopover>
        }
      />

      <QuickFilterGroup>
        {PARA.map(([valor, rotulo]) => (
          <QuickFilterButton
            key={valor}
            active={para === valor}
            onClick={() => filtrar(setPara)(valor)}
          >
            {rotulo}
          </QuickFilterButton>
        ))}
      </QuickFilterGroup>

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(e) => e.id}
        isLoading={isLoading}
        error={error}
        page={data?.page ?? page}
        pageSize={data?.pageSize ?? pageSize}
        total={data?.total ?? 0}
        totalPages={data?.totalPages ?? 1}
        onPageChange={setPage}
        onPageSizeChange={filtrar(setPageSize)}
        onRowClick={(e) => e.cliente && setPosicaoId(e.cliente.id)}
        emptyMessage="Nenhum e-mail enviado com estes filtros."
        storageKey="emails-enviados"
        sortBy="createdAt"
        sortOrder={sortOrder}
        onSortChange={(_, ordem) => setSortOrder(ordem)}
        mobileCard={(e) => (
          <div className="space-y-1">
            <p className="text-sm font-medium">{recebedor(e)}</p>
            <p className="text-xs text-muted-foreground">
              {EMAIL_ENVIADO_TIPO_LABEL[e.tipo]} · {dataHora(e.createdAt)}
            </p>
            <p className="text-xs break-all text-muted-foreground">{e.destino ?? "—"}</p>
            <Situacao e={e} />
          </div>
        )}
      />

      <p className="text-xs text-muted-foreground">
        Enviado quer dizer que o servidor de e-mail aceitou a mensagem; não confirma a entrega nem a
        leitura. Aberto quer dizer que a imagem do e-mail foi carregada: é um indício, porque alguns
        programas bloqueiam a imagem e outros a carregam sozinhos. Sem essa marca, o e-mail pode ter
        sido lido.
      </p>
      <PosicaoClienteSheet
        clienteId={posicaoId}
        onOpenChange={(aberto) => !aberto && setPosicaoId(null)}
      />
    </div>
  );
}
