"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ListOrdered, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Lead, LeadCadencia, LeadCadenciaPasso, TipoAtividade } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { TIPOS_PASSO } from "./lead-trabalho";
import { confirmar } from "@/components/ui/confirmar";

/**
 * Cadências de lead (Fase 3 de docs/planos/2026-12-03-trabalhar-o-lead.md): a
 * supervisão monta a sequência (dia e o quê); aplicada a um lead, cada
 * contato registrado marca o passo seguinte, e falar com o responsável
 * encerra.
 */

const erro = (padrao: string) => (e: unknown) =>
  toast.error(e instanceof ApiError ? e.message : padrao);

const rotuloTipo = (t: TipoAtividade) => TIPOS_PASSO.find((p) => p.valor === t)?.rotulo ?? t;

export function useCadencias() {
  return useQuery({
    queryKey: ["leads", "cadencias"],
    queryFn: () => apiFetch<LeadCadencia[]>("/leads/cadencias"),
  });
}

/** "Dia 0 WhatsApp → dia 2 Ligar → dia 5 Visita". */
export function resumoPassos(passos: LeadCadenciaPasso[]) {
  return passos.map((p) => `dia ${p.dia} ${rotuloTipo(p.tipo)}`).join(" → ");
}

/** Bloco da ficha: a cadência em andamento, ou o seletor para aplicar. */
export function CadenciaDoLead({ lead, podeEditar }: { lead: Lead; podeEditar: boolean }) {
  const queryClient = useQueryClient();
  const cadencias = useCadencias();
  const aplicar = useMutation({
    mutationFn: (cadenciaId: string | null) =>
      apiFetch(`/leads/${lead.id}/cadencia`, { method: "PUT", body: { cadenciaId } }),
    onSuccess: (_, cadenciaId) => {
      toast.success(cadenciaId ? "Cadência aplicada." : "Cadência retirada.");
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: erro("Não foi possível alterar a cadência."),
  });
  const aberto = lead.situacao === "novo" || lead.situacao === "em_atendimento";
  const atual = cadencias.data?.find((c) => c.id === lead.cadenciaId);
  const ativas = (cadencias.data ?? []).filter((c) => c.ativo);
  // Pergunta antes: aplicar já marca o próximo passo no lead.
  const pedirParaAplicar = async (id: string) => {
    const c = ativas.find((x) => x.id === id);
    if (!c) return;
    const ok = await confirmar({
      titulo: `Aplicar a cadência "${c.nome}"?`,
      descricao: `Marca o próximo passo do lead${lead.proximoPassoEm ? ", no lugar do atual" : ""}. Sequência: ${resumoPassos(c.passos)}.`,
      acao: "Aplicar",
    });
    if (ok) aplicar.mutate(id);
  };
  if (!atual && (!podeEditar || !aberto || !ativas.length)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <ListOrdered className="size-4 text-muted-foreground" />
      {atual ? (
        <>
          <span>
            Cadência <strong>{atual.nome}</strong> · passo {(lead.cadenciaPasso ?? 0) + 1} de{" "}
            {atual.passos.length}
          </span>
          {podeEditar && (
            <Button
              size="xs"
              variant="ghost"
              disabled={aplicar.isPending}
              onClick={() => aplicar.mutate(null)}
            >
              <X className="size-3.5" />
              Retirar
            </Button>
          )}
        </>
      ) : (
        <Select value="" disabled={aplicar.isPending} onValueChange={(v) => void pedirParaAplicar(v)}>
          <SelectTrigger className="h-8 w-64">
            <SelectValue placeholder="Aplicar uma cadência…" />
          </SelectTrigger>
          <SelectContent>
            {ativas.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nome} ({c.passos.length} passo{c.passos.length > 1 ? "s" : ""})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

/** Cadastro das cadências (só a supervisão; a API confere). */
export function GerenciarCadenciasDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (a: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const cadencias = useCadencias();
  const [editando, setEditando] = useState<LeadCadencia | "nova" | null>(null);
  const atualizar = (lista: LeadCadencia[]) => {
    queryClient.setQueryData(["leads", "cadencias"], lista);
    void queryClient.invalidateQueries({ queryKey: ["leads"] });
  };
  const alternar = useMutation({
    mutationFn: (c: LeadCadencia) =>
      apiFetch<LeadCadencia[]>(`/leads/cadencias/${c.id}`, {
        method: "PATCH",
        body: { nome: c.nome, descricao: c.descricao, passos: c.passos, ativo: !c.ativo },
      }),
    onSuccess: atualizar,
    onError: erro("Não foi possível alterar a cadência."),
  });
  const excluir = useMutation({
    mutationFn: (id: string) =>
      apiFetch<LeadCadencia[]>(`/leads/cadencias/${id}`, { method: "DELETE" }),
    onSuccess: (l) => {
      toast.success("Cadência excluída.");
      atualizar(l);
    },
    onError: erro("Não foi possível excluir a cadência."),
  });
  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogTitle>Cadências de lead</DialogTitle>
        <p className="text-sm text-muted-foreground">
          Uma cadência é uma sequência de passos. Aplicada a um lead, cada contato registrado marca
          o passo seguinte sozinho; falar com o responsável encerra a cadência.
        </p>
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {(cadencias.data ?? []).map((c) => (
            <div
              key={c.id}
              className={cn(
                "flex items-start justify-between gap-2 rounded border p-2.5",
                !c.ativo && "opacity-60",
              )}
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {c.nome}
                  {!c.ativo && (
                    <span className="font-normal text-muted-foreground"> · inativa</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">{resumoPassos(c.passos)}</p>
                <p className="text-xs text-muted-foreground">
                  {c.emAndamento} lead{c.emAndamento === 1 ? "" : "s"} em andamento
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label="Alterar"
                  onClick={() => setEditando(c)}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button size="xs" variant="ghost" onClick={() => alternar.mutate(c)}>
                  {c.ativo ? "Inativar" : "Ativar"}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label="Excluir"
                  onClick={async () => {
                    if (
                      (await confirmar({ titulo: `Excluir "${c.nome}"? ${c.emAndamento} lead(s) em andamento ficam sem cadência (o próximo passo marcado continua).`, acao: "Excluir", destrutiva: true }))
                    )
                      excluir.mutate(c.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
          {!cadencias.data?.length && (
            <p className="text-sm text-muted-foreground">Nenhuma cadência ainda.</p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => setEditando("nova")}>
            <Plus className="size-4" />
            Nova cadência
          </Button>
        </DialogFooter>
        {editando && (
          <CadenciaForm
            cadencia={editando === "nova" ? null : editando}
            onSalvo={atualizar}
            onClose={() => setEditando(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const PASSOS_PADRAO: LeadCadenciaPasso[] = [
  { dia: 0, tipo: "retorno_whatsapp", descricao: "Apresentação" },
  { dia: 2, tipo: "ligacao", descricao: null },
  { dia: 5, tipo: "visita", descricao: null },
];

function CadenciaForm({
  cadencia,
  onSalvo,
  onClose,
}: {
  cadencia: LeadCadencia | null;
  onSalvo: (l: LeadCadencia[]) => void;
  onClose: () => void;
}) {
  const [nome, setNome] = useState(cadencia?.nome ?? "");
  const [passos, setPassos] = useState<LeadCadenciaPasso[]>(cadencia?.passos ?? PASSOS_PADRAO);
  const muda = (i: number, p: Partial<LeadCadenciaPasso>) =>
    setPassos((ps) => ps.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const emOrdem = passos.every((p, i) => i === 0 || p.dia >= passos[i - 1].dia);
  const salvar = useMutation({
    mutationFn: () =>
      apiFetch<LeadCadencia[]>(cadencia ? `/leads/cadencias/${cadencia.id}` : "/leads/cadencias", {
        method: cadencia ? "PATCH" : "POST",
        body: {
          nome: nome.trim(),
          descricao: cadencia?.descricao ?? null,
          passos: passos.map((p) => ({ ...p, descricao: p.descricao?.trim() || null })),
        },
      }),
    onSuccess: (l) => {
      toast.success("Cadência salva.");
      onSalvo(l);
      onClose();
    },
    onError: erro("Não foi possível salvar a cadência."),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogTitle>{cadencia ? "Alterar cadência" : "Nova cadência"}</DialogTitle>
        <div className="space-y-3">
          <div className="space-y-1">
            <FieldLabel>Nome</FieldLabel>
            <Input
              value={nome}
              maxLength={60}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Prospecção Receita, Lead do WhatsApp"
            />
          </div>
          <div className="space-y-2">
            <FieldLabel>Passos</FieldLabel>
            {passos.map((p, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="w-6 text-right text-xs text-muted-foreground">{i + 1}.</span>
                <span className="text-xs text-muted-foreground">dia</span>
                <Input
                  type="number"
                  min={0}
                  max={365}
                  value={p.dia}
                  onChange={(e) => muda(i, { dia: Math.max(0, Number(e.target.value) || 0) })}
                  className="h-8 w-20"
                />
                <Select value={p.tipo} onValueChange={(v) => muda(i, { tipo: v as TipoAtividade })}>
                  <SelectTrigger className="h-8 w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_PASSO.map((t) => (
                      <SelectItem key={t.valor} value={t.valor}>
                        {t.rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={p.descricao ?? ""}
                  maxLength={300}
                  onChange={(e) => muda(i, { descricao: e.target.value })}
                  placeholder="O que fazer (opcional)"
                  className="h-8 min-w-40 flex-1"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label="Tirar passo"
                  disabled={passos.length === 1}
                  onClick={() => setPassos((ps) => ps.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
            {passos.length < 15 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setPassos((ps) => [
                    ...ps,
                    { dia: (ps.at(-1)?.dia ?? 0) + 2, tipo: "ligacao", descricao: null },
                  ])
                }
              >
                <Plus className="size-4" />
                Passo
              </Button>
            )}
            {!emOrdem && (
              <p className="text-xs text-red-600">Os dias dos passos devem estar em ordem.</p>
            )}
            <p className="text-xs text-muted-foreground">
              O dia conta a partir de quando a cadência é aplicada; o passo fica marcado para as 9h
              daquele dia.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={!nome.trim() || !emOrdem || salvar.isPending}
            onClick={() => salvar.mutate()}
          >
            {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
