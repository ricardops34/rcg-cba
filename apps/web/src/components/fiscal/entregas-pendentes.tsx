"use client";

import { useState } from "react";
import type { EntregaLinha } from "@plataforma/contracts";
import { useListaLocal } from "@/hooks/use-lista-local";
import { dataCivilBr } from "@/lib/data";
import { numero } from "@/lib/formato";
import { useAuthStore } from "@/stores/auth-store";
import { BadgeEntrega } from "@/components/comercial/entrega-nota";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { Badge } from "@/components/ui/badge";

const emAtraso = (l: EntregaLinha) => l.atrasada && l.fase !== "entregue";
const comOcorrencia = (l: EntregaLinha) => l.fase === "ocorrencia";
const diasAtraso = (l: EntregaLinha) => (emAtraso(l) && l.prazoDias !== null ? l.dias - l.prazoDias : null);

const FILTROS = {
  todas: { rotulo: "Todas", passa: (l: EntregaLinha) => emAtraso(l) || comOcorrencia(l) },
  atraso: { rotulo: "Em atraso", passa: emAtraso },
  ocorrencia: { rotulo: "Com ocorrência", passa: comOcorrencia },
} as const;
type Filtro = keyof typeof FILTROS;

const ORDENACAO: Record<string, (l: EntregaLinha) => string | number | null> = {
  transportadora: (l) => l.transportadoraNome,
  cliente: (l) => l.cliente?.razaoSocial ?? null,
  numero: (l) => l.numero,
  ctes: (l) => l.ctes.join(", "),
  dtEmissao: (l) => l.dtEmissao,
  coletaEm: (l) => l.coletaEm,
  atraso: diasAtraso,
  andamento: (l) => l.andamento?.descricao ?? null,
};
const COLUNAS: ColumnDef<EntregaLinha>[] = [
  {
    header: "Transportadora",
    sortKey: "transportadora",
    className: "whitespace-normal",
    cell: (l) => <span className="block max-w-60 font-medium">{l.transportadoraNome}</span>,
  },
  {
    header: "Razão Social",
    sortKey: "cliente",
    className: "whitespace-normal",
    cell: (l) => (
      <span className="flex max-w-72 flex-col">
        {l.cliente?.razaoSocial ?? "—"}
        {l.municipio && (
          <span className="text-xs text-muted-foreground">
            {l.municipio}
            {l.uf ? ` - ${l.uf}` : ""}
          </span>
        )}
      </span>
    ),
  },
  {
    header: "NF-e",
    sortKey: "numero",
    cell: (l) => <span className="font-mono text-xs">{l.serie ? `${l.numero}/${l.serie}` : l.numero}</span>,
  },
  {
    header: "CT-e",
    sortKey: "ctes",
    cell: (l) => <span className="font-mono text-xs">{l.ctes.join(", ") || "—"}</span>,
  },
  { header: "Emissão", sortKey: "dtEmissao", cell: (l) => dataCivilBr(l.dtEmissao) },
  { header: "Coleta", sortKey: "coletaEm", cell: (l) => dataCivilBr(l.coletaEm, "Não informada") },
  {
    header: "Atraso",
    sortKey: "atraso",
    className: "text-right",
    cell: (l) => {
      const d = diasAtraso(l);
      return d === null ? (
        "—"
      ) : (
        <Badge variant="destructive" className="tabular-nums" title={`Prazo: ${l.prazoDias} dia(s)`}>
          {numero(d)} d
        </Badge>
      );
    },
  },
  {
    header: "Situação e último andamento",
    sortKey: "andamento",
    className: "whitespace-normal",
    cell: (l) => (
      <span className="flex max-w-80 flex-col items-start gap-1">
        <BadgeEntrega situacao={l.situacao} />
        {l.andamento && (
          <span className="text-xs text-muted-foreground">
            {dataCivilBr(l.andamento.em.slice(0, 10))} · {l.andamento.descricao}
            {l.andamento.cidade ? ` (${l.andamento.cidade})` : ""}
          </span>
        )}
      </span>
    ),
  },
];

/** O que cobrar da transportadora: com ocorrência primeiro, depois o maior atraso. */
export function EntregasPendentes({ linhas, rastreioAtivo }: { linhas: EntregaLinha[]; rastreioAtivo: boolean }) {
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [notaId, setNotaId] = useState<string | null>(null);
  const abreNota = useAuthStore((s) => s.hasPermission("notas-saida", "visualizar"));
  const visiveis = linhas
    .filter(FILTROS[filtro].passa)
    .sort(
      (a, b) =>
        Number(comOcorrencia(b)) - Number(comOcorrencia(a)) || (diasAtraso(b) ?? -1) - (diasAtraso(a) ?? -1),
    );
  const lista = useListaLocal(visiveis, {
    tela: "dashboard-fretes-pendentes",
    tamanhoPadrao: 10,
    ordenacao: ORDENACAO,
  });
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Entregas em atraso e com ocorrência</h2>
        <QuickFilterGroup>
          {(Object.keys(FILTROS) as Filtro[]).map((f) => (
            <QuickFilterButton key={f} active={filtro === f} onClick={() => setFiltro(f)}>
              {FILTROS[f].rotulo}
              <span className="ml-1 text-muted-foreground tabular-nums">
                {numero(linhas.filter(FILTROS[f].passa).length)}
              </span>
            </QuickFilterButton>
          ))}
        </QuickFilterGroup>
      </div>
      {!rastreioAtivo && (
        <p className="text-sm text-warning">
          O rastreio das transportadoras está desligado nesta empresa. Sem ele o sistema não sabe de atraso nem de
          ocorrência: esta lista vazia não quer dizer que está tudo em dia.
        </p>
      )}
      <EntityTable
        columns={COLUNAS}
        rows={lista.rows}
        rowKey={(l) => l.notaId}
        isLoading={false}
        error={null}
        onRowClick={abreNota ? (l) => setNotaId(l.notaId) : undefined}
        emptyMessage="Nenhuma entrega em atraso ou com ocorrência no período."
        storageKey="dashboard-fretes-pendentes"
        {...lista.tabela}
      />
      <NotaSaidaSheet id={notaId} rotinaExportar="entregas" onOpenChange={(aberto) => !aberto && setNotaId(null)} />
    </section>
  );
}
