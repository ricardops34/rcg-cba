"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  OPORTUNIDADE_TIPOS,
  OPORTUNIDADE_TIPO_LABEL,
  type OportunidadeTipo,
  type OportunidadeCliente,
  type OportunidadesCarteira,
} from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { useListaLocal } from "@/hooks/use-lista-local";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { moeda, numero } from "@/lib/formato";
import { dataCivilBr } from "@/lib/data";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

/**
 * Comercial > Oportunidades da Carteira (03/12/2026).
 *
 * A lista dos clientes que o resumo por e-mail só conta: por proteção de
 * dados (LGPD), o nome do cliente não vai por e-mail — fica aqui, atrás do
 * login e do recorte de carteira (o vendedor vê a dele, a supervisão a
 * equipe; quem decide é a API). Mesmos critérios do e-mail.
 */

const data = (v: string | null) => dataCivilBr(v);

const VALOR_LABEL: Record<OportunidadeTipo, string> = {
  chance: "Potencial (1 compra)",
  risco: "Comprava por mês",
  comodato: "",
};

const municipioUf = (c: OportunidadeCliente) =>
  c.municipio ? `${c.municipio}${c.uf ? ` - ${c.uf}` : ""}` : "—";

/** Código, Razão Social e Município: o cliente como na Posição de Cliente. */
const colunasCliente: ColumnDef<OportunidadeCliente>[] = [
  {
    header: "Código",
    sortKey: "codigoErp",
    cell: (c) => <span className="font-mono text-xs">{c.codigoErp || "—"}</span>,
  },
  {
    header: "Razão Social",
    sortKey: "nome",
    className: "whitespace-normal",
    cell: (c) => <span className="block max-w-72 font-medium">{c.nome}</span>,
  },
  { header: "Município", sortKey: "municipio", cell: municipioUf },
  { header: "Vendedor", sortKey: "vendedorNome", cell: (c) => c.vendedorNome ?? "—" },
  { header: "Últ. Compra", sortKey: "ultimaCompra", cell: (c) => data(c.ultimaCompra) },
  {
    header: "Dias sem comprar",
    sortKey: "diasSemComprar",
    className: "text-right tabular-nums",
    cell: (c) => numero(c.diasSemComprar),
  },
];

const colunasComodato: ColumnDef<OportunidadeCliente>[] = [
  ...colunasCliente,
  {
    header: "Situação",
    cell: (c) => (
      <span className="space-x-1">
        {c.semCompra && <Badge variant="outline">Sem compra</Badge>}
        {c.semAplicaveis && <Badge variant="outline">Sem os produtos do equipamento</Badge>}
      </span>
    ),
  },
];

const colunasVenda = (rotuloValor: string): ColumnDef<OportunidadeCliente>[] => [
  ...colunasCliente,
  {
    header: "Compra a cada",
    sortKey: "ciclo",
    className: "text-right tabular-nums",
    cell: (c) => (c.ciclo == null ? "—" : `${c.ciclo} dias`),
  },
  {
    header: "Compras em 12 meses",
    sortKey: "compras",
    className: "text-right tabular-nums",
    cell: (c) => numero(c.compras),
  },
  {
    header: "Valor em 12 meses",
    sortKey: "valor12m",
    className: "text-right tabular-nums",
    cell: (c) => moeda(c.valor12m),
  },
  {
    // O rótulo muda com a aba (chance: potencial; risco: comprava por mês).
    id: "valor",
    header: rotuloValor,
    sortKey: "valor",
    className: "text-right font-medium tabular-nums",
    cell: (c) => moeda(c.valor),
  },
];

export default function OportunidadesCarteiraPage() {
  const inicial = useSearchParams().get("aba");
  const [tipo, setTipo] = useState<OportunidadeTipo>(
    (OPORTUNIDADE_TIPOS as readonly string[]).includes(inicial ?? "")
      ? (inicial as OportunidadeTipo)
      : "chance",
  );
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  // O cliente abre a posição em cortina, nunca o cadastro para edição
  // (pedido de 04/12/2026); o cadastro se vê de dentro da posição.
  const [posicaoId, setPosicaoId] = useState<string | null>(null);

  // Mesmo filtro de vendedor das outras telas (docs/padrao-telas.md): busca,
  // vários de uma vez e a quantidade de clientes de cada um.
  const vendedores = useVendedoresEscopo().data?.data ?? [];
  const consulta = useQuery({
    queryKey: ["oportunidades-carteira", tipo, vendedorIds],
    queryFn: () =>
      apiFetch<OportunidadesCarteira>("/oportunidades-carteira", {
        query: { tipo, vendedorIds: vendedorIds.length ? vendedorIds.join(",") : undefined },
      }),
    retry: false,
  });
  const r = consulta.data;
  const lista = useListaLocal(r?.clientes, {
    tela: "oportunidades-carteira",
    ordenacao: {
      codigoErp: (c) => c.codigoErp,
      nome: (c) => c.nome,
      municipio: (c) => c.municipio,
      vendedorNome: (c) => c.vendedorNome,
      ultimaCompra: (c) => c.ultimaCompra,
      diasSemComprar: (c) => c.diasSemComprar,
      ciclo: (c) => c.ciclo,
      compras: (c) => c.compras,
      valor12m: (c) => c.valor12m,
      valor: (c) => c.valor,
    },
  });
  const total = (r?.clientes ?? []).reduce((s, c) => s + (c.valor ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs value={tipo} onValueChange={(v) => setTipo(v as OportunidadeTipo)}>
          <TabsList>
            {OPORTUNIDADE_TIPOS.map((t) => (
              <TabsTrigger key={t} value={t}>
                {OPORTUNIDADE_TIPO_LABEL[t]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {vendedores.length > 1 && (
          <div className="w-64 space-y-1">
            <p className="text-xs text-muted-foreground">Vendedor</p>
            <VendedoresMultiSelect
              value={vendedorIds}
              onChange={setVendedorIds}
              placeholder="Toda a carteira"
            />
          </div>
        )}
      </div>

      {r && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge variant="secondary" className="text-sm">
            {r.clientes.length} cliente{r.clientes.length === 1 ? "" : "s"}
          </Badge>
          {tipo !== "comodato" && (
            <span className="text-muted-foreground">
              {VALOR_LABEL[tipo]}: <strong className="text-foreground">{moeda(total)}</strong>
              {tipo === "risco" && " por mês"}
            </span>
          )}
          {consulta.isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
      )}

      {/* Antes da tabela: lista vazia sem o motivo parecia defeito (13/12/2026). */}
      {r && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {r.criterio && <p>{r.criterio}</p>}
          {r.fora.length > 0 && (
            <p>
              <span className="font-medium text-foreground">
                {tipo === "comodato"
                  ? `${numero(r.carteira)} com equipamento em comodato. Fora da lista:`
                  : `${numero(r.carteira)} na carteira. Fora da lista:`}
              </span>{" "}
              {r.fora.map((f) => `${numero(f.clientes)} ${f.motivo}`).join(" · ")}.
            </p>
          )}
        </div>
      )}

      <EntityTable
        key={tipo}
        columns={tipo === "comodato" ? colunasComodato : colunasVenda(VALOR_LABEL[tipo])}
        rows={lista.rows}
        rowKey={(c) => c.clienteId}
        isLoading={consulta.isLoading}
        error={consulta.error}
        emptyMessage="Nenhum cliente neste critério. Veja acima por que os outros ficaram de fora."
        onRowClick={(c) => setPosicaoId(c.clienteId)}
        storageKey={`oportunidades-carteira-${tipo === "comodato" ? "comodato" : "venda"}`}
        mobileCard={(c) => (
          <div className="space-y-1">
            <p className="text-sm font-medium">{c.nome}</p>
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{c.codigoErp || "—"}</span>
              {c.municipio ? ` · ${c.municipio}${c.uf ? ` - ${c.uf}` : ""}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Última compra {data(c.ultimaCompra)}
              {tipo !== "comodato" && c.valor != null ? ` · ${moeda(c.valor)}` : ""}
            </p>
          </div>
        )}
        {...lista.tabela}
      />

      <PosicaoClienteSheet clienteId={posicaoId} onOpenChange={(aberto) => !aberto && setPosicaoId(null)} />
    </div>
  );
}
