"use client";

import { useQuery } from "@tanstack/react-query";
import { LEAD_EVENTO_LABEL, type LeadEvento } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Linha do tempo do lead (decisão de 21/11/2026): quem distribuiu, quando o
 * vendedor pegou, quando atendeu, que dados completou...
 */
export function LeadHistoricoDialog({
  lead,
  onOpenChange,
}: {
  lead: { id: string; titulo: string } | null;
  onOpenChange: (aberto: boolean) => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ["leads", lead?.id, "eventos"],
    queryFn: () => apiFetch<LeadEvento[]>(`/leads/${lead!.id}/eventos`),
    enabled: !!lead,
  });
  return (
    <Dialog open={!!lead} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>Histórico · {lead?.titulo}</DialogTitle>
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !data?.length ? (
          <p className="text-sm text-muted-foreground">Nada registrado ainda.</p>
        ) : (
          <ol className="max-h-[60vh] space-y-3 overflow-y-auto border-l pl-4">
            {data.map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-primary" />
                <p className="text-sm font-medium">{LEAD_EVENTO_LABEL[e.tipo]}</p>
                {e.descricao && <p className="text-sm text-muted-foreground">{e.descricao}</p>}
                <p className="text-xs text-muted-foreground">
                  {new Date(e.createdAt).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
