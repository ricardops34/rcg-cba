"use client";

import { useMemo, useState } from "react";
import type { FreteCliente, FreteCte, FreteNota } from "@plataforma/contracts";
import { useListaLocal } from "@/hooks/use-lista-local";
import { moeda, numero, percentual } from "@/lib/formato";
import { useAuthStore } from "@/stores/auth-store";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { DocumentoRecebidoSheet } from "@/components/fiscal/documento-recebido-sheet";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Os CT-e cujas notas abrem na cortina; `filtro` recorta as notas (um cliente). */
export interface NotasTransportadasAlvo {
  titulo: string;
  ctes: FreteCte[];
  filtro?: (n: FreteNota) => boolean;
  /** Nome da aba dos parceiros; na compra, os fornecedores. */
  rotuloParceiros?: string;
  /** Aba que abre primeiro; padrão, as notas. */
  aba?: Aba;
}

type Aba = "notas" | "clientes";

interface Linha {
  chave: string;
  nota: FreteNota;
  ctes: string[];
  vlrFrete: number;
}

/**
 * Uma linha por nota, mesmo em dois CT-e: assim a soma fecha com o total que
 * foi clicado. O frete se reparte pelo valor das notas e, sem o valor de
 * alguma, em partes iguais — a mesma conta dos resumos da API.
 */
function porNota({ ctes, filtro }: NotasTransportadasAlvo): Linha[] {
  const m = new Map<string, Linha>();
  for (const cte of ctes) {
    const soma = cte.notas.reduce((s, n) => s + (n.valor ?? 0), 0);
    const porValor = cte.notas.every((n) => (n.valor ?? 0) > 0);
    for (const nota of cte.notas) {
      if (filtro && !filtro(nota)) continue;
      const chave = nota.id ?? nota.documentoId ?? `fora:${nota.numero}:${nota.parceiro?.nome ?? ""}`;
      const l = m.get(chave) ?? { chave, nota, ctes: [], vlrFrete: 0 };
      l.ctes.push(cte.numero);
      l.vlrFrete += cte.vlrFrete * (porValor ? nota.valor! / soma : 1 / cte.notas.length);
      m.set(chave, l);
    }
  }
  return [...m.values()];
}

interface LinhaCliente {
  chave: string;
  codigo: string | null;
  nome: string;
  municipio: string | null;
  notas: number;
  valor: number;
  vlrFrete: number;
  /** Frete das notas com valor, a base do percentual. */
  freteBase: number;
}

const municipioDe = (n: FreteNota) =>
  n.parceiro?.municipio ? `${n.parceiro.municipio}${n.parceiro.uf ? ` - ${n.parceiro.uf}` : ""}` : null;
const chaveCliente = (n: FreteNota) => n.parceiro?.id ?? n.parceiro?.nome ?? "fora";
const FORA = "Nota fora da plataforma";

function agruparClientes(linhas: Linha[]): LinhaCliente[] {
  const m = new Map<string, LinhaCliente>();
  for (const l of linhas) {
    const chave = chaveCliente(l.nota);
    const c = m.get(chave) ?? {
      chave,
      codigo: l.nota.parceiro?.codigoErp ?? null,
      nome: l.nota.parceiro?.nome ?? FORA,
      municipio: municipioDe(l.nota),
      notas: 0,
      valor: 0,
      vlrFrete: 0,
      freteBase: 0,
    };
    c.notas++;
    c.valor += l.nota.valor ?? 0;
    c.vlrFrete += l.vlrFrete;
    if (l.nota.valor !== null) c.freteBase += l.vlrFrete;
    m.set(chave, c);
  }
  return [...m.values()].sort((a, b) => b.vlrFrete - a.vlrFrete);
}

const percCliente = (c: LinhaCliente) => (c.valor > 0 ? (c.freteBase / c.valor) * 100 : null);
const ORDENACAO_CLIENTES: Record<string, (c: LinhaCliente) => string | number | null> = {
  codigo: (c) => c.codigo,
  cliente: (c) => c.nome,
  municipio: (c) => c.municipio,
  notas: (c) => c.notas,
  valor: (c) => c.valor,
  frete: (c) => c.vlrFrete,
  perc: percCliente,
};

const percDe = (l: Linha) => (l.nota.valor ? (l.vlrFrete / l.nota.valor) * 100 : null);

const ORDENACAO: Record<string, (l: Linha) => string | number | null> = {
  nota: (l) => l.nota.numero,
  cte: (l) => l.ctes.join(", "),
  codigo: (l) => l.nota.parceiro?.codigoErp ?? null,
  cliente: (l) => l.nota.parceiro?.nome ?? null,
  municipio: (l) => l.nota.parceiro?.municipio ?? null,
  valor: (l) => l.nota.valor,
  frete: (l) => l.vlrFrete,
  perc: percDe,
};

/** As notas de uma linha de "por cliente"; o fornecedor da devolução não tem id, vale o nome. */
export const notaDoCliente =
  ({ parceiro: p }: FreteCliente) =>
  ({ parceiro: n }: FreteNota) =>
    p ? !!n && n.id === p.id && (!!p.id || n.nome === p.nome) : !n;

/** Cortina com as notas que compõem um total de notas transportadas. */
export function NotasTransportadasSheet({
  alvo,
  onOpenChange,
}: {
  alvo: NotasTransportadasAlvo | null;
  onOpenChange: (aberto: boolean) => void;
}) {
  return (
    <Sheet open={!!alvo} onOpenChange={onOpenChange}>
      <ResizableSheetContent defaultWidth={960} storageKey="plataforma-cortina-largura-notas-transportadas">
        {alvo && <Conteudo alvo={alvo} />}
      </ResizableSheetContent>
    </Sheet>
  );
}

function Conteudo({ alvo }: { alvo: NotasTransportadasAlvo }) {
  const abreNota = useAuthStore((s) => s.hasPermission("notas-saida", "visualizar"));
  const abreDocumento = useAuthStore((s) => s.hasPermission("central-notas", "visualizar"));
  const [notaId, setNotaId] = useState<string | null>(null);
  const [documentoId, setDocumentoId] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>(alvo.aba ?? "notas");
  const [cliente, setCliente] = useState<LinhaCliente | null>(null);
  const todas = useMemo(() => porNota(alvo), [alvo]);
  const clientes = useMemo(() => agruparClientes(todas), [todas]);
  const linhas = useMemo(
    () => (cliente ? todas.filter((l) => chaveCliente(l.nota) === cliente.chave) : todas),
    [todas, cliente],
  );
  const listaClientes = useListaLocal(clientes, {
    tela: "notas-transportadas-clientes",
    ordenacao: ORDENACAO_CLIENTES,
  });
  const lista = useListaLocal(linhas, { tela: "notas-transportadas", ordenacao: ORDENACAO });

  // Nota fora da plataforma não tem valor: não entra na base do percentual.
  const comValor = linhas.filter((l) => l.nota.valor !== null);
  const total = comValor.reduce((s, l) => s + (l.nota.valor ?? 0), 0);
  const freteBase = comValor.reduce((s, l) => s + l.vlrFrete, 0);
  const semValor = linhas.length - comValor.length;

  const colunas: ColumnDef<Linha>[] = [
    {
      header: "NF-e",
      sortKey: "nota",
      cell: (l) => <span className="font-mono text-xs">{l.nota.numero}</span>,
    },
    {
      header: "CT-e",
      sortKey: "cte",
      cell: (l) => <span className="font-mono text-xs">{l.ctes.join(", ")}</span>,
    },
    {
      header: "Código",
      sortKey: "codigo",
      cell: (l) => <span className="font-mono text-xs">{l.nota.parceiro?.codigoErp || "—"}</span>,
    },
    {
      header: "Razão Social",
      sortKey: "cliente",
      cell: (l) => (
        <span className="block max-w-72 font-medium whitespace-normal">
          {l.nota.parceiro?.nome ?? FORA}
        </span>
      ),
    },
    {
      header: "Município",
      sortKey: "municipio",
      cell: (l) => municipioDe(l.nota) ?? "—",
    },
    {
      header: "Vl. Nota",
      sortKey: "valor",
      className: "text-right tabular-nums",
      cell: (l) => moeda(l.nota.valor),
    },
    {
      header: "Vl. Frete",
      sortKey: "frete",
      className: "text-right tabular-nums",
      cell: (l) => moeda(l.vlrFrete),
    },
    {
      header: "Frete %",
      sortKey: "perc",
      className: "text-right tabular-nums",
      cell: (l) => percentual(percDe(l)),
    },
  ];

  const numerica = "text-right tabular-nums";
  const colunasCliente: ColumnDef<LinhaCliente>[] = [
    {
      header: "Código",
      sortKey: "codigo",
      cell: (c) => <span className="font-mono text-xs">{c.codigo || "—"}</span>,
    },
    {
      header: "Razão Social",
      sortKey: "cliente",
      cell: (c) => <span className="block max-w-72 font-medium whitespace-normal">{c.nome}</span>,
    },
    { header: "Município", sortKey: "municipio", cell: (c) => c.municipio ?? "—" },
    { header: "Notas", sortKey: "notas", className: numerica, cell: (c) => numero(c.notas) },
    { header: "Vl. Notas", sortKey: "valor", className: numerica, cell: (c) => moeda(c.valor) },
    { header: "Vl. Frete", sortKey: "frete", className: numerica, cell: (c) => moeda(c.vlrFrete) },
    { header: "Frete %", sortKey: "perc", className: numerica, cell: (c) => percentual(percCliente(c)) },
  ];

  return (
    <>
      <SheetHeader className="pr-12">
        <SheetTitle>Notas transportadas</SheetTitle>
        <SheetDescription>{alvo.titulo}</SheetDescription>
      </SheetHeader>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-sm">
          {numero(linhas.length)} nota(s) · <span className="font-semibold">{moeda(total)}</span> · Frete{" "}
          {moeda(freteBase)}
          {total > 0 && ` (${percentual((freteBase / total) * 100)})`}
        </p>
        {semValor > 0 && (
          <p className="text-xs text-muted-foreground">
            {numero(semValor)} nota(s) fora da plataforma, sem valor: não entram nos totais acima.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={aba}
            onValueChange={(v) => {
              setAba(v as Aba);
              if (v === "clientes") setCliente(null);
            }}
          >
            <TabsList>
              <TabsTrigger value="notas">Notas transportadas</TabsTrigger>
              <TabsTrigger value="clientes">{alvo.rotuloParceiros ?? "Clientes atendidos"} ({numero(clientes.length)})</TabsTrigger>
            </TabsList>
          </Tabs>
          {cliente && (
            <Button size="sm" variant="ghost" onClick={() => setCliente(null)}>
              Só {cliente.nome}: mostrar todos
            </Button>
          )}
        </div>
        {aba === "notas" ? (
          <EntityTable
            columns={colunas}
            rows={lista.rows}
            rowKey={(l) => l.chave}
            onRowClick={(l) => {
              if (l.nota.id && abreNota) setNotaId(l.nota.id);
              else if (l.nota.documentoId && abreDocumento) setDocumentoId(l.nota.documentoId);
            }}
            emptyMessage="Nenhuma nota nestes CT-e."
            storageKey="notas-transportadas"
            {...lista.tabela}
          />
        ) : (
          <EntityTable
            columns={colunasCliente}
            rows={listaClientes.rows}
            rowKey={(c) => c.chave}
            onRowClick={(c) => {
              setCliente(c);
              setAba("notas");
            }}
            emptyMessage="Nenhuma nota nestes CT-e."
            storageKey="notas-transportadas-clientes"
            {...listaClientes.tabela}
          />
        )}
      </div>
      <NotaSaidaSheet id={notaId} onOpenChange={(aberto) => !aberto && setNotaId(null)} />
      <DocumentoRecebidoSheet
        id={documentoId}
        onOpenChange={(aberto) => !aberto && setDocumentoId(null)}
        onAlterado={() => undefined}
      />
    </>
  );
}
