"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarPlus,
  FileText,
  Hand,
  History,
  Loader2,
  MessageCircle,
  UserPlus,
} from "lucide-react";
import type { TipoAtividade, WhatsappConversa } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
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
import { LeadHistoricoDialog } from "./lead-historico-dialog";

/** O mínimo do lead que as ações precisam (serve à lista e ao mapa). */
export interface LeadParaAcoes {
  id: string;
  titulo: string;
  telefone: string | null;
  vendedorId: string | null;
  assumidoEm: string | null;
}

const TIPOS: { valor: TipoAtividade; rotulo: string }[] = [
  { valor: "ligacao", rotulo: "Ligação" },
  { valor: "visita", rotulo: "Visita" },
  { valor: "reuniao", rotulo: "Reunião" },
  { valor: "email", rotulo: "E-mail" },
  { valor: "tarefa", rotulo: "Tarefa" },
];

/**
 * Ações de CRM sobre o lead (decisão de 21/11/2026): assumir, atividade,
 * WhatsApp, orçamento e histórico. Cada uma entra no histórico do lead, e a
 * primeira depois de ter dono marca o primeiro atendimento — tudo na API.
 *
 * Os botões seguem as permissões, mas quem barra é a API: o vendedor só age
 * nos leads dele, e o lead da fila é da supervisão.
 */
export function LeadAcoes({
  lead,
  meuVendedorId,
  compacto = false,
}: {
  lead: LeadParaAcoes;
  /** Vendedor do usuário (GET /leads/contexto), para "Assumir". */
  meuVendedorId: string | null;
  /** No balão do mapa: botões menores, sem texto longo. */
  compacto?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pode = useAuthStore((s) => s.hasPermission);
  const [atividadeAberta, setAtividadeAberta] = useState(false);
  const [historico, setHistorico] = useState(false);
  const tamanho = compacto ? "xs" : "sm";

  const assumir = useMutation({
    mutationFn: () => apiFetch(`/leads/${lead.id}/assumir`, { method: "POST" }),
    onSuccess: () => {
      toast.success("Lead assumido.");
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Não foi possível assumir."),
  });

  const whatsapp = useMutation({
    mutationFn: () =>
      apiFetch<WhatsappConversa>("/whatsapp/conversas", {
        method: "POST",
        body: { telefone: lead.telefone, nome: lead.titulo, leadId: lead.id },
      }),
    onSuccess: (conversa) => router.push(`/comercial/atendimento?conversa=${conversa.id}`),
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível abrir a conversa."),
  });

  const meu = !!lead.vendedorId && lead.vendedorId === meuVendedorId;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {meu && !lead.assumidoEm && pode("leads", "editar") && (
        <Button size={tamanho} disabled={assumir.isPending} onClick={() => assumir.mutate()}>
          <Hand className="size-4" />
          Assumir
        </Button>
      )}
      {pode("atividades", "cadastrar") && lead.vendedorId && (
        <Button variant="outline" size={tamanho} onClick={() => setAtividadeAberta(true)}>
          <CalendarPlus className="size-4" />
          Atividade
        </Button>
      )}
      {pode("whatsapp-conversas", "cadastrar") && lead.telefone && (
        <Button
          variant="outline"
          size={tamanho}
          disabled={whatsapp.isPending}
          onClick={() => whatsapp.mutate()}
        >
          {whatsapp.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <MessageCircle className="size-4" />
          )}
          WhatsApp
        </Button>
      )}
      {pode("orcamentos", "cadastrar") && lead.vendedorId && (
        <Button variant="outline" size={tamanho} asChild>
          <a href={`/crm/orcamentos/novo?lead=${lead.id}`}>
            <FileText className="size-4" />
            Orçamento
          </a>
        </Button>
      )}
      {pode("clientes", "cadastrar") && (
        <Button variant="outline" size={tamanho} asChild>
          <a href={`/cadastros/clientes/novo?lead=${lead.id}`}>
            <UserPlus className="size-4" />
            Virar cliente
          </a>
        </Button>
      )}
      <Button variant="ghost" size={tamanho} onClick={() => setHistorico(true)}>
        <History className="size-4" />
        Histórico
      </Button>

      <AtividadeDoLeadDialog
        lead={lead}
        aberto={atividadeAberta}
        onOpenChange={setAtividadeAberta}
      />
      <LeadHistoricoDialog
        lead={historico ? { id: lead.id, titulo: lead.titulo } : null}
        onOpenChange={(a) => !a && setHistorico(false)}
      />
    </div>
  );
}

/** Atividade rápida no lead: vai para a agenda do dono do lead. */
function AtividadeDoLeadDialog({
  lead,
  aberto,
  onOpenChange,
}: {
  lead: LeadParaAcoes;
  aberto: boolean;
  onOpenChange: (a: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [tipo, setTipo] = useState<TipoAtividade>("ligacao");
  const [titulo, setTitulo] = useState("");
  const [quando, setQuando] = useState("");
  const [descricao, setDescricao] = useState("");
  const [concluida, setConcluida] = useState(false);

  const salvar = useMutation({
    mutationFn: () =>
      apiFetch("/atividades", {
        method: "POST",
        body: {
          leadId: lead.id,
          vendedorId: lead.vendedorId,
          tipo,
          titulo: titulo.trim() || `${TIPOS.find((t) => t.valor === tipo)?.rotulo} — ${lead.titulo}`,
          descricao: descricao.trim(),
          dataVencimento: quando ? new Date(quando).toISOString() : null,
          concluida,
        },
      }),
    onSuccess: () => {
      toast.success("Atividade lançada.");
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
      void queryClient.invalidateQueries({ queryKey: ["atividades"] });
      setTitulo("");
      setDescricao("");
      setQuando("");
      setConcluida(false);
      onOpenChange(false);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível lançar a atividade."),
  });

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle>Atividade · {lead.titulo}</DialogTitle>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <FieldLabel>Tipo</FieldLabel>
              <Select value={tipo} onValueChange={(v) => setTipo(v as TipoAtividade)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS.map((t) => (
                    <SelectItem key={t.valor} value={t.valor}>
                      {t.rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <FieldLabel>Quando</FieldLabel>
              <Input
                type="datetime-local"
                value={quando}
                onChange={(e) => setQuando(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <FieldLabel>Título</FieldLabel>
            <Input
              value={titulo}
              maxLength={150}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Em branco: tipo e nome do lead"
            />
          </div>
          <div className="space-y-1">
            <FieldLabel>Descrição</FieldLabel>
            <Textarea
              value={descricao}
              maxLength={1000}
              onChange={(e) => setDescricao(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={concluida}
              onChange={(e) => setConcluida(e.target.checked)}
            />
            Já feita (registro do que aconteceu)
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvar.isPending}>
              {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
              Lançar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
