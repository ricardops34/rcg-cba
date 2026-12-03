"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import {
  LEAD_CONTATO_CANAL_LABEL,
  LEAD_CONTATO_RESULTADO_LABEL,
  LEAD_ETAPA_LABEL,
  type LeadContatoCanal,
  type LeadContatoResultado,
  type LeadEtapa,
  type TipoAtividade,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * Trabalho do lead (docs/planos/2026-12-03-trabalhar-o-lead.md, Fase 1):
 * registrar contato, próximo passo e etapa. Quem pode fazer o quê é a API que
 * decide — aqui só se mostra.
 */

export const COR_ETAPA: Record<LeadEtapa, string> = {
  novo: "bg-slate-500/10 text-slate-700 dark:text-slate-300",
  tentando_contato: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  em_conversa: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  qualificado: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
};

export function EtapaBadge({ etapa, className }: { etapa: LeadEtapa; className?: string }) {
  return (
    <span
      className={cn(
        "rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        COR_ETAPA[etapa],
        className,
      )}
    >
      {LEAD_ETAPA_LABEL[etapa]}
    </span>
  );
}

export const TIPOS_PASSO: { valor: TipoAtividade; rotulo: string }[] = [
  { valor: "ligacao", rotulo: "Ligar" },
  { valor: "retorno_whatsapp", rotulo: "WhatsApp" },
  { valor: "visita", rotulo: "Visita" },
  { valor: "reuniao", rotulo: "Reunião" },
  { valor: "email", rotulo: "E-mail" },
  { valor: "tarefa", rotulo: "Tarefa" },
];
const rotuloPasso = (t: TipoAtividade | null) =>
  TIPOS_PASSO.find((p) => p.valor === t)?.rotulo ?? "Próximo passo";

/** "hoje 10:00", "amanhã 09:00", "seg 14:00", "12/12 09:00". */
export function quandoPasso(iso: string) {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const hoje = new Date();
  const dias = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
      new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime()) /
      86_400_000,
  );
  if (dias === 0) return `hoje ${hora}`;
  if (dias === 1) return `amanhã ${hora}`;
  if (dias === -1) return `ontem ${hora}`;
  if (dias > 1 && dias < 7)
    return `${d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")} ${hora}`;
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${hora}`;
}

/** Passou da hora marcada? (Fora do componente: a regra de pureza do React.) */
export function passoVencido(iso: string) {
  return new Date(iso).getTime() < Date.now();
}

/** Linha do próximo passo no cartão: vermelha quando vencido. */
export function ProximoPassoLinha({
  lead,
  className,
}: {
  lead: {
    proximoPassoEm: string | null;
    proximoPassoTipo: TipoAtividade | null;
    proximoPassoDescricao?: string | null;
  };
  className?: string;
}) {
  if (!lead.proximoPassoEm)
    return (
      <span className={cn("flex items-center gap-1 text-xs text-muted-foreground", className)}>
        <CalendarClock className="size-3.5 shrink-0" />
        Sem próximo passo
      </span>
    );
  const vencido = passoVencido(lead.proximoPassoEm);
  return (
    <span
      className={cn(
        "flex items-center gap-1 text-xs",
        vencido ? "font-medium text-red-600 dark:text-red-400" : "text-foreground",
        className,
      )}
    >
      <CalendarClock className="size-3.5 shrink-0" />
      {vencido ? "Atrasado: " : "Próximo: "}
      {rotuloPasso(lead.proximoPassoTipo)} — {quandoPasso(lead.proximoPassoEm)}
      {lead.proximoPassoDescricao && (
        <span className="truncate text-muted-foreground"> · {lead.proximoPassoDescricao}</span>
      )}
    </span>
  );
}

/** "2026-12-04T09:00" (datetime-local) daqui a `dias`, na hora dada. */
function daqui(dias: number, hora = 9) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  d.setHours(hora, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Campos do próximo passo (tipo, quando, descrição), com atalhos de data. */
function CamposProximoPasso({
  tipo,
  setTipo,
  quando,
  setQuando,
  descricao,
  setDescricao,
}: {
  tipo: TipoAtividade;
  setTipo: (t: TipoAtividade) => void;
  quando: string;
  setQuando: (v: string) => void;
  descricao: string;
  setDescricao: (v: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <FieldLabel>O quê</FieldLabel>
          <Select value={tipo} onValueChange={(v) => setTipo(v as TipoAtividade)}>
            <SelectTrigger className="w-full">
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
        </div>
        <div className="space-y-1">
          <FieldLabel>Quando</FieldLabel>
          <Input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[
          { r: "Amanhã 9h", v: daqui(1) },
          { r: "Em 3 dias", v: daqui(3) },
          { r: "Próxima semana", v: daqui(7) },
        ].map((a) => (
          <Button
            key={a.r}
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setQuando(a.v)}
          >
            {a.r}
          </Button>
        ))}
      </div>
      <Input
        value={descricao}
        maxLength={300}
        onChange={(e) => setDescricao(e.target.value)}
        placeholder="Detalhe (opcional): falar com o comprador, levar catálogo…"
      />
    </div>
  );
}

function useInvalidarLead(leadId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["leads"] });
    void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
    void queryClient.invalidateQueries({ queryKey: ["leads", leadId] });
  };
}

const CANAIS = Object.keys(LEAD_CONTATO_CANAL_LABEL) as LeadContatoCanal[];
const RESULTADOS = Object.keys(LEAD_CONTATO_RESULTADO_LABEL) as LeadContatoResultado[];

/**
 * "Registrar contato": canal + resultado em um clique. Vira evidência no
 * histórico, conta a tentativa, avança a etapa e encerra o próximo passo
 * atual; o seguinte é opcional (decisão B de 03/12/2026).
 */
export function RegistrarContatoDialog({
  lead,
  aberto,
  onOpenChange,
}: {
  lead: { id: string; titulo: string; telefone: string | null };
  aberto: boolean;
  onOpenChange: (a: boolean) => void;
}) {
  const invalidar = useInvalidarLead(lead.id);
  const [canal, setCanal] = useState<LeadContatoCanal>("ligacao");
  const [resultado, setResultado] = useState<LeadContatoResultado | null>(null);
  const [observacao, setObservacao] = useState("");
  const [apagarTelefone, setApagarTelefone] = useState(false);
  const [comPasso, setComPasso] = useState(false);
  const [tipo, setTipo] = useState<TipoAtividade>("ligacao");
  const [quando, setQuando] = useState("");
  const [descricao, setDescricao] = useState("");

  const limpar = () => {
    setResultado(null);
    setObservacao("");
    setApagarTelefone(false);
    setComPasso(false);
    setQuando("");
    setDescricao("");
  };
  const salvar = useMutation({
    mutationFn: () =>
      apiFetch(`/leads/${lead.id}/contatos`, {
        method: "POST",
        body: {
          canal,
          resultado,
          ...(observacao.trim() ? { observacao: observacao.trim() } : {}),
          ...(apagarTelefone ? { apagarTelefone: true } : {}),
          proximoPasso:
            comPasso && quando
              ? {
                  em: new Date(quando).toISOString(),
                  tipo,
                  descricao: descricao.trim() || null,
                }
              : null,
        },
      }),
    onSuccess: () => {
      toast.success("Contato registrado.");
      invalidar();
      limpar();
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível registrar o contato."),
  });

  const escolher = (r: LeadContatoResultado) => {
    setResultado(r);
    // "Pediu retorno": o próximo passo é a consequência óbvia.
    if (r === "pediu_retorno") {
      setComPasso(true);
      setTipo(canal === "whatsapp" ? "retorno_whatsapp" : "ligacao");
    }
  };

  return (
    <Dialog
      open={aberto}
      onOpenChange={(a) => {
        if (!a) limpar();
        onOpenChange(a);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>Registrar contato · {lead.titulo}</DialogTitle>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <FieldLabel>Por onde</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {CANAIS.map((c) => (
                <Button
                  key={c}
                  type="button"
                  size="sm"
                  variant={canal === c ? "default" : "outline"}
                  onClick={() => setCanal(c)}
                >
                  {LEAD_CONTATO_CANAL_LABEL[c]}
                </Button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <FieldLabel>No que deu</FieldLabel>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {RESULTADOS.map((r) => (
                <Button
                  key={r}
                  type="button"
                  size="sm"
                  variant={resultado === r ? "default" : "outline"}
                  className="justify-start"
                  onClick={() => escolher(r)}
                >
                  {LEAD_CONTATO_RESULTADO_LABEL[r]}
                </Button>
              ))}
            </div>
          </div>
          {resultado === "numero_errado" && lead.telefone && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={apagarTelefone}
                onChange={(e) => setApagarTelefone(e.target.checked)}
              />
              Apagar o telefone {lead.telefone} do lead
            </label>
          )}
          <Textarea
            value={observacao}
            maxLength={1000}
            onChange={(e) => setObservacao(e.target.value)}
            placeholder="O que foi dito (opcional)"
          />
          <div className="space-y-3 rounded-lg border p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={comPasso}
                onChange={(e) => setComPasso(e.target.checked)}
              />
              Marcar o próximo passo
            </label>
            {comPasso && (
              <CamposProximoPasso
                tipo={tipo}
                setTipo={setTipo}
                quando={quando}
                setQuando={setQuando}
                descricao={descricao}
                setDescricao={setDescricao}
              />
            )}
            {!comPasso && (
              <p className="text-xs text-muted-foreground">
                Registrar o contato encerra o próximo passo atual, se houver.
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={!resultado || (comPasso && !quando) || salvar.isPending}
            onClick={() => salvar.mutate()}
          >
            {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Marca, troca ou tira o próximo passo. */
export function ProximoPassoDialog({
  lead,
  aberto,
  onOpenChange,
}: {
  lead: {
    id: string;
    titulo: string;
    proximoPassoEm: string | null;
    proximoPassoTipo: TipoAtividade | null;
    proximoPassoDescricao: string | null;
  };
  aberto: boolean;
  onOpenChange: (a: boolean) => void;
}) {
  const invalidar = useInvalidarLead(lead.id);
  const [tipo, setTipo] = useState<TipoAtividade>(lead.proximoPassoTipo ?? "ligacao");
  const [quando, setQuando] = useState("");
  const [descricao, setDescricao] = useState(lead.proximoPassoDescricao ?? "");

  const salvar = useMutation({
    mutationFn: (limpar: boolean) =>
      apiFetch(`/leads/${lead.id}/proximo-passo`, {
        method: "PUT",
        body: {
          proximoPasso: limpar
            ? null
            : { em: new Date(quando).toISOString(), tipo, descricao: descricao.trim() || null },
        },
      }),
    onSuccess: (_, limpar) => {
      toast.success(limpar ? "Próximo passo retirado." : "Próximo passo marcado.");
      invalidar();
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível salvar o próximo passo."),
  });

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle>Próximo passo · {lead.titulo}</DialogTitle>
        <CamposProximoPasso
          tipo={tipo}
          setTipo={setTipo}
          quando={quando}
          setQuando={setQuando}
          descricao={descricao}
          setDescricao={setDescricao}
        />
        <DialogFooter className="gap-2 sm:justify-between">
          {lead.proximoPassoEm ? (
            <Button
              type="button"
              variant="ghost"
              disabled={salvar.isPending}
              onClick={() => salvar.mutate(true)}
            >
              Tirar o próximo passo
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button disabled={!quando || salvar.isPending} onClick={() => salvar.mutate(false)}>
              {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
              Salvar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
