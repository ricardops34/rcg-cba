"use client";

import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  LEAD_ETAPA_LABEL,
  LEAD_ETAPAS,
  LEAD_TEMPERATURA_LABEL,
  type Lead,
  type LeadEtapa,
} from "@plataforma/contracts";
import { useResourceList } from "@/hooks/use-resource";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { COR_ETAPA, ProximoPassoLinha } from "./lead-trabalho";
import { haQuanto, tituloLead } from "./lead-ficha";
import { EtiquetaChip } from "./lead-organizacao";

/** Cartões por coluna; o resto fica na contagem (filtre para achar). */
const POR_COLUNA = 50;

type Filtros = Record<string, string | number | boolean | undefined>;

/**
 * Kanban dos leads abertos por etapa (decisão C de 03/12/2026). Arrastar troca
 * a etapa — a API grava quem trocou e o tempo na anterior. Clicar abre a ficha.
 */
export function LeadsKanban({
  filtros,
  podeMover,
  onAbrir,
}: {
  /** Os mesmos filtros da lista, sem situação nem página. */
  filtros: Filtros;
  podeMover: boolean;
  onAbrir: (leadId: string) => void;
}) {
  const queryClient = useQueryClient();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const mover = useMutation({
    mutationFn: ({ id, etapa }: { id: string; etapa: LeadEtapa }) =>
      apiFetch(`/leads/${id}`, { method: "PATCH", body: { etapa } }),
    onSuccess: (_, { etapa }) => {
      toast.success(`Movido para ${LEAD_ETAPA_LABEL[etapa]}.`);
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível mover o lead."),
  });

  const aoSoltar = (ev: DragEndEvent) => {
    const para = ev.over?.id as LeadEtapa | undefined;
    const de = ev.active.data.current?.etapa as LeadEtapa | undefined;
    if (!para || para === de) return;
    mover.mutate({ id: String(ev.active.id), etapa: para });
  };

  return (
    <DndContext sensors={sensors} onDragEnd={podeMover ? aoSoltar : undefined}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {LEAD_ETAPAS.map((etapa) => (
          <Coluna
            key={etapa}
            etapa={etapa}
            filtros={filtros}
            podeMover={podeMover}
            onAbrir={onAbrir}
          />
        ))}
      </div>
    </DndContext>
  );
}

function Coluna({
  etapa,
  filtros,
  podeMover,
  onAbrir,
}: {
  etapa: LeadEtapa;
  filtros: Filtros;
  podeMover: boolean;
  onAbrir: (leadId: string) => void;
}) {
  const { data, isLoading } = useResourceList<Lead>("leads", {
    ...filtros,
    etapa,
    page: 1,
    pageSize: POR_COLUNA,
  });
  const { setNodeRef, isOver } = useDroppable({ id: etapa });
  const leads = data?.data ?? [];
  const total = data?.total ?? 0;
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-h-40 flex-col gap-2 rounded-lg border bg-muted/30 p-2",
        isOver && "ring-2 ring-primary",
      )}
    >
      <div className="flex items-center justify-between px-1">
        <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", COR_ETAPA[etapa])}>
          {LEAD_ETAPA_LABEL[etapa]}
        </span>
        <span className="text-xs text-muted-foreground">{total}</span>
      </div>
      {isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        leads.map((l) => <Cartao key={l.id} lead={l} podeMover={podeMover} onAbrir={onAbrir} />)
      )}
      {total > leads.length && (
        <p className="px-1 text-xs text-muted-foreground">
          Mais {total - leads.length} — use os filtros ou a lista.
        </p>
      )}
    </div>
  );
}

function Cartao({
  lead,
  podeMover,
  onAbrir,
}: {
  lead: Lead;
  podeMover: boolean;
  onAbrir: (leadId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
    data: { etapa: lead.etapa },
    disabled: !podeMover,
  });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={() => onAbrir(lead.id)}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cn(
        "space-y-1.5 rounded-md border bg-card p-2.5 text-left text-sm shadow-xs transition-shadow hover:shadow-md",
        isDragging && "z-10 opacity-80 shadow-lg",
      )}
    >
      <p className="leading-tight font-medium">{tituloLead(lead)}</p>
      <p className="text-xs text-muted-foreground">
        {LEAD_TEMPERATURA_LABEL[lead.temperatura]}
        {" · "}
        {lead.vendedorNome ?? "na fila"}
        {" · "}
        {haQuanto(lead.etapaEm)} na etapa
        {lead.tentativas > 0 && ` · ${lead.tentativas} tent.`}
      </p>
      {lead.municipio && (
        <p className="text-xs text-muted-foreground">
          {lead.municipio}
          {lead.uf ? ` - ${lead.uf}` : ""}
        </p>
      )}
      {lead.etiquetas.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {lead.etiquetas.map((e) => (
            <EtiquetaChip key={e.id} etiqueta={e} />
          ))}
        </div>
      )}
      <ProximoPassoLinha lead={lead} />
    </button>
  );
}
