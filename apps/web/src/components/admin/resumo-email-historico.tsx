"use client";

import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eraser, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  RESUMO_DESTINO_LABEL,
  RESUMO_DESTINOS,
  RESUMO_EMAIL_HISTORICO_MAX,
  RESUMO_EMAIL_TIPO_LABEL,
  RESUMO_EMAIL_TIPOS,
  type ResumoDestino,
  type ResumoEmailEnvio,
  type ResumoEmailTipo,
} from "@plataforma/contracts";
import { diaLocal } from "@/lib/acessos";
import { ApiError, apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useListaLocal } from "@/hooks/use-lista-local";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmar } from "@/components/ui/confirmar";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const STATUS: Record<ResumoEmailEnvio["status"], string> = {
  enviando: "Enviando",
  enviado: "Enviado",
  erro: "Erro",
  sem_email: "Sem e-mail",
  sem_smtp: "Sem SMTP",
};
const naoSaiu = (h: ResumoEmailEnvio) => h.status !== "enviado" && h.status !== "enviando";

type Rapido = "todos" | "enviados" | "falhas" | "abertos" | "nao_abertos" | "testes";
const naoAberto = (h: ResumoEmailEnvio) => h.status === "enviado" && h.comLeitura && !h.abertoEm;
const RAPIDOS: { valor: Rapido; rotulo: string; passa: (h: ResumoEmailEnvio) => boolean }[] = [
  { valor: "todos", rotulo: "Todos", passa: () => true },
  { valor: "enviados", rotulo: "Enviados", passa: (h) => h.status === "enviado" },
  { valor: "falhas", rotulo: "Não enviados", passa: naoSaiu },
  { valor: "abertos", rotulo: "Abertos", passa: (h) => !!h.abertoEm },
  { valor: "nao_abertos", rotulo: "Não abertos", passa: naoAberto },
  { valor: "testes", rotulo: "Testes", passa: (h) => h.teste },
];
const PERIODOS = [
  { rotulo: "7 dias", dias: 6 },
  { rotulo: "30 dias", dias: 29 },
  { rotulo: "90 dias", dias: 89 },
];
const DIAS_PADRAO = 29;

/** A chave do período em texto: "S2026-12-14" vira "Semana de 14/12/2026". */
function periodoLegivel(h: ResumoEmailEnvio) {
  if (h.teste) return "Teste";
  const [, ano, mes, dia] = /(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(h.periodo) ?? [];
  if (!ano) return h.periodo;
  const data = [dia, mes, ano].filter(Boolean).join("/");
  return h.periodo.startsWith("S") ? `Semana de ${data}` : data;
}

const ORDENACAO = {
  createdAt: (h: ResumoEmailEnvio) => h.createdAt,
  tipo: (h: ResumoEmailEnvio) => RESUMO_EMAIL_TIPO_LABEL[h.tipo],
  usuarioNome: (h: ResumoEmailEnvio) => h.usuarioNome,
  publico: (h: ResumoEmailEnvio) => RESUMO_DESTINO_LABEL[h.publico],
  periodo: (h: ResumoEmailEnvio) => /\d{4}.*$/.exec(h.periodo)?.[0],
  destino: (h: ResumoEmailEnvio) => h.destino,
  status: (h: ResumoEmailEnvio) => STATUS[h.status],
  leitura: (h: ResumoEmailEnvio) => h.abertoEm ?? (naoAberto(h) ? "0" : null),
};

const COLUNAS: ColumnDef<ResumoEmailEnvio>[] = [
  {
    header: "Quando",
    sortKey: "createdAt",
    className: "whitespace-nowrap",
    cell: (h) => new Date(h.createdAt).toLocaleString("pt-BR"),
  },
  { header: "E-mail", sortKey: "tipo", cell: (h) => RESUMO_EMAIL_TIPO_LABEL[h.tipo] },
  { header: "Pessoa", sortKey: "usuarioNome", className: "font-medium", cell: (h) => h.usuarioNome ?? "—" },
  { header: "Como", sortKey: "publico", cell: (h) => RESUMO_DESTINO_LABEL[h.publico] },
  { header: "Período", sortKey: "periodo", cell: periodoLegivel },
  { header: "Para", sortKey: "destino", cell: (h) => h.destino ?? "—" },
  {
    header: "Situação",
    sortKey: "status",
    cell: (h) => (
      <div className="max-w-sm min-w-40 whitespace-normal">
        <Badge variant={h.status === "enviado" ? "success" : naoSaiu(h) ? "destructive" : "outline"}>
          {STATUS[h.status]}
        </Badge>
        {h.erro && <p className="mt-1 text-xs break-words text-destructive">{h.erro}</p>}
      </div>
    ),
  },
  {
    header: "Leitura",
    sortKey: "leitura",
    className: "whitespace-nowrap",
    cell: (h) =>
      h.abertoEm ? (
        <div>
          <Badge variant="success">Aberto</Badge>
          <p className="mt-1 text-xs text-muted-foreground">{new Date(h.abertoEm).toLocaleString("pt-BR")}</p>
        </div>
      ) : naoAberto(h) ? (
        <Badge variant="secondary">Não aberto</Badge>
      ) : (
        "—"
      ),
  },
];

/**
 * Histórico dos e-mails automáticos (pedido do usuário, 16/12/2026): busca,
 * filtros e ordenação do padrão e, para o administrador, a exclusão. O envio de
 * hoje não se exclui: é o registro que impede mandar o e-mail de novo.
 */
export function ResumoEmailHistorico({
  podeExcluir,
  config,
}: {
  podeExcluir: boolean;
  /** Controle de leitura e tempo de histórico, que se salvam com a configuração. */
  config: React.ReactNode;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [de, setDe] = useState(() => diaLocal(DIAS_PADRAO));
  const [ate, setAte] = useState(() => diaLocal());
  const [tipo, setTipo] = useState<ResumoEmailTipo | undefined>(undefined);
  const [publico, setPublico] = useState<ResumoDestino | undefined>(undefined);
  const [rapido, setRapido] = useState<Rapido>("todos");
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [excluindo, setExcluindo] = useState(false);

  const periodo = { de: de || diaLocal(DIAS_PADRAO), ate: ate || diaLocal() };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["resumo-email", "envios", periodo],
    queryFn: () => apiFetch<ResumoEmailEnvio[]>("/resumo-email/envios", { query: periodo }),
    placeholderData: keepPreviousData,
  });

  // Filtro novo desfaz a seleção: excluir o que saiu da vista seria surpresa.
  const filtrar = (mudar: () => void) => {
    mudar();
    setSelecionados([]);
  };

  const termo = search.trim().toLocaleLowerCase("pt-BR");
  const base = data?.filter(
    (h) =>
      (!tipo || h.tipo === tipo) &&
      (!publico || h.publico === publico) &&
      (!termo ||
        [h.usuarioNome, h.destino, RESUMO_EMAIL_TIPO_LABEL[h.tipo], h.erro].some((t) =>
          t?.toLocaleLowerCase("pt-BR").includes(termo),
        )),
  );
  const filtradas = base?.filter(RAPIDOS.find((r) => r.valor === rapido)!.passa);
  const lista = useListaLocal(filtradas, {
    tela: "resumo-email-historico",
    ordenacao: ORDENACAO,
    ordemInicial: { sortBy: "createdAt", sortOrder: "desc" },
  });

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const bloqueio = (h: ResumoEmailEnvio) =>
    !h.teste && new Date(h.createdAt) >= hoje ? "Envio de hoje: pode ser excluído a partir de amanhã" : null;
  const excluiveis = (filtradas ?? []).filter((h) => !bloqueio(h)).map((h) => h.id);

  const excluir = async (ids: string[], titulo: string) => {
    if (
      !(await confirmar({
        titulo,
        descricao: "Some só o registro do envio. Não dá para desfazer.",
        acao: "Excluir",
        destrutiva: true,
      }))
    )
      return;
    setExcluindo(true);
    try {
      const r = await apiFetch<{ excluidos: number; ignorados: number }>("/resumo-email/envios/excluir", {
        method: "POST",
        body: { ids },
      });
      toast.success(
        `${r.excluidos} registro(s) excluído(s).` + (r.ignorados ? ` ${r.ignorados} não puderam ser excluídos.` : ""),
      );
      setSelecionados([]);
      await queryClient.invalidateQueries({ queryKey: ["resumo-email", "envios"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Não foi possível excluir.");
    } finally {
      setExcluindo(false);
    }
  };
  const registros = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "registro" : "registros"}`;
  const noPeriodo = (dias: number) => de === diaLocal(dias) && ate === diaLocal();

  return (
    <div className="space-y-3">
      <CrudHeader
        search={search}
        onSearchChange={(v) => filtrar(() => setSearch(v))}
        placeholder="Buscar pessoa, endereço ou erro..."
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
        actions={
          <>
            <FiltersPopover
              active={!!tipo || !!publico || !PERIODOS.some((p) => noPeriodo(p.dias))}
              onClear={() =>
                filtrar(() => {
                  setTipo(undefined);
                  setPublico(undefined);
                  setDe(diaLocal(DIAS_PADRAO));
                  setAte(diaLocal());
                })
              }
            >
              <div className="space-y-2">
                <FieldLabel htmlFor="historico-de">Enviados entre</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="historico-de"
                    type="date"
                    value={de}
                    max={ate}
                    onChange={(e) => filtrar(() => setDe(e.target.value))}
                  />
                  <Input
                    type="date"
                    aria-label="Até"
                    value={ate}
                    min={de}
                    onChange={(e) => filtrar(() => setAte(e.target.value))}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <FieldLabel htmlFor="historico-tipo">E-mail</FieldLabel>
                <Select
                  value={tipo ?? "todos"}
                  onValueChange={(v) => filtrar(() => setTipo(v === "todos" ? undefined : (v as ResumoEmailTipo)))}
                >
                  <SelectTrigger id="historico-tipo" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os e-mails</SelectItem>
                    {RESUMO_EMAIL_TIPOS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {RESUMO_EMAIL_TIPO_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <FieldLabel htmlFor="historico-publico">Recebeu como</FieldLabel>
                <Select
                  value={publico ?? "todos"}
                  onValueChange={(v) => filtrar(() => setPublico(v === "todos" ? undefined : (v as ResumoDestino)))}
                >
                  <SelectTrigger id="historico-publico" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {RESUMO_DESTINOS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {RESUMO_DESTINO_LABEL[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </FiltersPopover>
            {podeExcluir && (
              <Button
                variant="outline"
                disabled={excluindo || isFetching || excluiveis.length === 0}
                onClick={() =>
                  void excluir(excluiveis, `Limpar o histórico: excluir ${registros(excluiveis.length)} do filtro atual?`)
                }
              >
                <Eraser className="size-4" /> Limpar histórico
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <QuickFilterGroup>
          {PERIODOS.map((p) => (
            <QuickFilterButton
              key={p.dias}
              active={noPeriodo(p.dias)}
              onClick={() =>
                filtrar(() => {
                  setDe(diaLocal(p.dias));
                  setAte(diaLocal());
                })
              }
            >
              {p.rotulo}
            </QuickFilterButton>
          ))}
        </QuickFilterGroup>
        <QuickFilterGroup>
          {RAPIDOS.map((r) => {
            const n = base?.filter(r.passa).length;
            return (
              <QuickFilterButton
                key={r.valor}
                active={rapido === r.valor}
                onClick={() => filtrar(() => setRapido(r.valor))}
              >
                {r.rotulo}
                {n !== undefined && (
                  <span
                    className={cn(
                      "ml-1 tabular-nums",
                      r.valor === "falhas" && n ? "font-semibold text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {n.toLocaleString("pt-BR")}
                  </span>
                )}
              </QuickFilterButton>
            );
          })}
        </QuickFilterGroup>
      </div>

      {podeExcluir && selecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="text-sm font-medium">{selecionados.length} selecionado(s)</span>
          <Button
            size="sm"
            variant="destructive"
            disabled={excluindo}
            onClick={() => void excluir(selecionados, `Excluir ${registros(selecionados.length)}?`)}
          >
            <Trash2 className="size-4" /> Excluir selecionados
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelecionados([])}>
            Limpar seleção
          </Button>
        </div>
      )}

      <EntityTable
        columns={COLUNAS}
        rows={lista.rows}
        rowKey={(h) => h.id}
        isLoading={isLoading}
        error={error}
        emptyMessage="Nenhum envio com este filtro no período."
        storageKey="resumo-email-historico"
        {...lista.tabela}
        {...(podeExcluir
          ? {
              selectedKeys: selecionados,
              onSelectedKeysChange: setSelecionados,
              rowSelectionBlocked: bloqueio,
            }
          : {})}
      />
      {config}
      {data?.length === RESUMO_EMAIL_HISTORICO_MAX && (
        <p className="text-xs text-muted-foreground">
          Mostrando os {registros(RESUMO_EMAIL_HISTORICO_MAX)} mais recentes do período. Encurte o período para ver os
          demais.
        </p>
      )}
    </div>
  );
}
