"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  LEAD_COLETA_SITUACAO_LABEL,
  PROSPECCAO_MEI_LABEL,
  PROSPECCAO_PORTE_LABEL,
  type ProspeccaoColeta,
} from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { useListaLocal } from "@/hooks/use-lista-local";
import { numero } from "@/lib/formato";
import { ColetaLeadsForm } from "@/components/comercial/coleta-leads-form";
import { BarraAnimada } from "@/components/graficos/barra-animada";

/**
 * CRM > Prospecção de Leads (docs/planos/2026-11-20-prospeccao-leads-receita.md).
 *
 * Supervisor e gerente coletam empresas na base da Receita por UF, municípios e
 * CNAEs. A coleta roda em segundo plano e importa como lead (origem Receita,
 * sem vendedor) só as **ativas que não são clientes nem leads**; o resto entra
 * nas contagens. Os leads aparecem na tela de Leads para a distribuição.
 *
 * A fonte (pública ou base própria) e os limites são parâmetros de Administração
 * > Base da Receita. A pública só aceita um município e um CNAE por busca, então a coleta
 * percorre cada combinação, com teto; a própria faz uma busca só.
 */
function dataHora(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "Campo Grande, Terenos e mais 3" — a célula não pode virar parágrafo. */
function resumo(nomes: string[], max = 2) {
  if (nomes.length <= max) return nomes.join(", ");
  return `${nomes.slice(0, max).join(", ")} e mais ${nomes.length - max}`;
}

/** "Sem MEI · Microempresa, Pequeno porte · com rua" — vazio quando sem filtro. */
function resumoClassificacao(f: ProspeccaoColeta["filtros"]) {
  const partes: string[] = [];
  if (f.mei && f.mei !== "todas") partes.push(PROSPECCAO_MEI_LABEL[f.mei]);
  if (f.portes?.length) partes.push(f.portes.map((p) => PROSPECCAO_PORTE_LABEL[p]).join(", "));
  if (f.ruas?.length) partes.push(`rua: ${f.ruas.join(", ")}`);
  if (f.ceps?.length) partes.push(`CEP: ${f.ceps.join(", ")}`);
  if (f.comEndereco) partes.push("com rua");
  if (f.comContato) partes.push("com contato");
  if (f.abertaDesde)
    partes.push(`aberta desde ${f.abertaDesde.split("-").reverse().join("/")}`);
  return partes.join(" · ");
}

const COR_SITUACAO: Record<ProspeccaoColeta["situacao"], string> = {
  rodando: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  concluida: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  erro: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

const contagem = (
  header: string,
  campo: "encontrados" | "jaClientes" | "jaLeads" | "inativos" | "foraDoFiltro",
): ColumnDef<ProspeccaoColeta> => ({
  header,
  sortKey: campo,
  className: `text-right tabular-nums${campo === "encontrados" ? "" : " text-muted-foreground"}`,
  cell: (c) => numero(c[campo]),
});

const colunas: ColumnDef<ProspeccaoColeta>[] = [
  {
    header: "Quando",
    sortKey: "iniciadaEm",
    className: "whitespace-nowrap text-xs align-top",
    cell: (c) => (
      <>
        {dataHora(c.iniciadaEm)}
        {c.usuarioNome && <span className="block text-muted-foreground">{c.usuarioNome}</span>}
      </>
    ),
  },
  {
    header: "Filtros",
    className: "min-w-56 whitespace-normal text-xs align-top",
    cell: (c) => (
      <>
        <span className="font-medium">{c.filtros.uf}</span> ·{" "}
        {resumo(c.filtros.municipios.map((m) => m.nome))}
        <span className="block text-muted-foreground">
          {resumo(
            c.filtros.cnaes.map((x) => x.descricao ?? x.codigo),
            1,
          )}
        </span>
        {resumoClassificacao(c.filtros) && (
          <span className="block text-muted-foreground">{resumoClassificacao(c.filtros)}</span>
        )}
      </>
    ),
  },
  {
    header: "Situação",
    sortKey: "situacao",
    className: "min-w-40 whitespace-normal align-top",
    cell: (c) => (
      <>
        <span
          className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${COR_SITUACAO[c.situacao]}`}
        >
          {LEAD_COLETA_SITUACAO_LABEL[c.situacao]}
        </span>
        {c.progresso && (
          <div className="mt-1.5 space-y-1">
            <BarraAnimada
              perc={(c.progresso.feitas / Math.max(1, c.progresso.total)) * 100}
              cor="bg-sky-500"
            />
            <p className="text-xs text-muted-foreground">
              {c.progresso.feitas} de {c.progresso.total} buscas
            </p>
          </div>
        )}
        {c.erro && <p className="mt-1 text-xs text-muted-foreground">{c.erro}</p>}
      </>
    ),
  },
  contagem("Lidas", "encontrados"),
  {
    header: "Importadas",
    sortKey: "importados",
    className: "text-right tabular-nums",
    cell: (c) =>
      c.importados > 0 ? <Badge variant="secondary">{numero(c.importados)}</Badge> : numero(c.importados),
  },
  contagem("Já clientes", "jaClientes"),
  contagem("Já leads", "jaLeads"),
  contagem("Inativas", "inativos"),
  contagem("Fora do filtro", "foraDoFiltro"),
];

export default function ProspeccaoPage() {
  const podeColetar = useAuthStore((s) => s.hasPermission("prospeccao-leads", "cadastrar"));

  const coletasQuery = useQuery({
    queryKey: ["prospeccao", "coletas"],
    queryFn: () => apiFetch<ProspeccaoColeta[]>("/leads/prospeccao/coletas"),
    // Enquanto há coleta rodando, a tela acompanha o progresso.
    refetchInterval: (q) =>
      (q.state.data ?? []).some((c) => c.situacao === "rodando") ? 3000 : false,
  });
  const lista = useListaLocal(coletasQuery.data, {
    tela: "prospeccao-coletas",
    ordenacao: {
      iniciadaEm: (c) => c.iniciadaEm,
      situacao: (c) => LEAD_COLETA_SITUACAO_LABEL[c.situacao],
      encontrados: (c) => c.encontrados,
      importados: (c) => c.importados,
      jaClientes: (c) => c.jaClientes,
      jaLeads: (c) => c.jaLeads,
      inativos: (c) => c.inativos,
      foraDoFiltro: (c) => c.foraDoFiltro,
    },
  });

  return (
    <div data-tour="rotina" className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Colete empresas na base da Receita por município e atividade (CNAE). Só as{" "}
        <strong>ativas que ainda não são clientes nem leads</strong> viram lead — sem
        vendedor, para a distribuição na tela de{" "}
        <Link href="/comercial/leads" className="underline underline-offset-2">
          Leads
        </Link>
        .
      </p>

      {podeColetar && (
        <Card>
          <CardContent className="space-y-4">
            <p className="text-sm font-semibold">Nova coleta</p>
            <ColetaLeadsForm />
          </CardContent>
        </Card>
      )}

      <section className="space-y-2">
        <p className="text-sm font-semibold">Coletas</p>
        <EntityTable
          columns={colunas}
          rows={lista.rows}
          rowKey={(c) => c.id}
          isLoading={coletasQuery.isLoading}
          error={coletasQuery.error}
          emptyMessage="Nenhuma coleta ainda."
          storageKey="prospeccao-coletas"
          {...lista.tabela}
        />
      </section>
    </div>
  );
}
