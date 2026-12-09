"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, PhoneCall, Pin, StickyNote } from "lucide-react";
import {
  LEAD_ETAPA_LABEL,
  LEAD_ETAPAS,
  LEAD_EVENTO_LABEL,
  LEAD_ORIGEM_LABEL,
  LEAD_SITUACAO_LABEL,
  LEAD_TEMPERATURA_LABEL,
  leadTemperaturaSchema,
  type Lead,
  type LeadEtapa,
  type LeadTemperatura,
  type LeadEvento,
  type LeadEventoTipo,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { LeadAcoes } from "./lead-acoes";
import { LeadSugestaoSecao } from "./lead-sugestao";
import { CadenciaDoLead } from "./lead-cadencias";
import { DuplicadosAviso, EtiquetasDoLead, PessoasDoLead } from "./lead-organizacao";
import {
  EtapaBadge,
  ProximoPassoDialog,
  ProximoPassoLinha,
  RegistrarContatoDialog,
} from "./lead-trabalho";

/** Nome do lead para títulos. */
export function tituloLead(l: {
  empresaInformada: string | null;
  nomeFantasia: string | null;
  razaoSocial: string | null;
  nome: string | null;
}) {
  return l.empresaInformada || l.nomeFantasia || l.razaoSocial || l.nome || "Lead";
}

/** "3 dias", "5 h", "12 min" desde um instante. */
export function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} dias`;
}

const FILTROS: { rotulo: string; tipos: LeadEventoTipo[] | null }[] = [
  { rotulo: "Tudo", tipos: null },
  { rotulo: "Contatos", tipos: ["contato", "atividade", "whatsapp", "primeiro_atendimento"] },
  { rotulo: "Anotações", tipos: ["anotacao"] },
  { rotulo: "Etapas e passos", tipos: ["etapa", "proximo_passo"] },
  {
    rotulo: "Cadastro",
    tipos: ["criado", "dados_completados", "cnpj_vinculado", "etiquetas", "pessoa", "mesclado"],
  },
  {
    rotulo: "Distribuição",
    tipos: ["coletado", "distribuido", "devolvido", "assumido"],
  },
];

const COR_EVENTO: Partial<Record<LeadEventoTipo, string>> = {
  contato: "bg-amber-500",
  anotacao: "bg-violet-500",
  etapa: "bg-sky-500",
  proximo_passo: "bg-slate-400",
  convertido: "bg-emerald-500",
  descartado: "bg-red-500",
};

/**
 * Ficha do lead (Fase 1 de docs/planos/2026-12-03-trabalhar-o-lead.md): o
 * lugar a que se volta para trabalhar o lead — etapa, próximo passo, registrar
 * contato, anotar e a linha do tempo. A lista, o Kanban e o Mapa de Leads
 * abrem a mesma.
 */
export function LeadFicha({
  leadId,
  onOpenChange,
  meuVendedorId,
}: {
  leadId: string | null;
  onOpenChange: (aberto: boolean) => void;
  meuVendedorId: string | null;
}) {
  // Ir a outro lead de dentro da ficha (duplicado, "mesclado em"): vale só
  // enquanto o lead pedido de fora for o mesmo — sem efeito para "limpar".
  const [navegado, setNavegado] = useState<{ de: string; para: string } | null>(null);
  const id = leadId && navegado?.de === leadId ? navegado.para : leadId;
  const abrir = (para: string) => leadId && setNavegado({ de: leadId, para });
  return (
    <Sheet open={!!leadId} onOpenChange={onOpenChange}>
      <ResizableSheetContent defaultWidth={720}>
        {/* `key`: trocar de lead recomeça filtros e rascunhos. */}
        {id && (
          <FichaCorpo key={id} leadId={id} meuVendedorId={meuVendedorId} onAbrirLead={abrir} />
        )}
      </ResizableSheetContent>
    </Sheet>
  );
}

function FichaCorpo({
  leadId,
  meuVendedorId,
  onAbrirLead,
}: {
  leadId: string;
  meuVendedorId: string | null;
  onAbrirLead: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const pode = useAuthStore((s) => s.hasPermission);
  const podeEditar = pode("leads", "editar");
  const leadQuery = useQuery({
    queryKey: ["leads", leadId],
    queryFn: () => apiFetch<Lead>(`/leads/${leadId}`),
  });
  const eventosQuery = useQuery({
    queryKey: ["leads", leadId, "eventos"],
    queryFn: () => apiFetch<LeadEvento[]>(`/leads/${leadId}/eventos`),
  });
  const lead = leadQuery.data;
  const aberto = lead?.situacao === "novo" || lead?.situacao === "em_atendimento";

  const [filtro, setFiltro] = useState(0);
  const [anotacao, setAnotacao] = useState("");
  const [fixada, setFixada] = useState("");
  const [editandoFixada, setEditandoFixada] = useState(false);
  const [contatoAberto, setContatoAberto] = useState(false);
  const [passoAberto, setPassoAberto] = useState(false);

  const invalidar = () => {
    void queryClient.invalidateQueries({ queryKey: ["leads"] });
    void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
  };
  const erro = (padrao: string) => (e: unknown) =>
    toast.error(e instanceof ApiError ? e.message : padrao);

  const mudarEtapa = useMutation({
    mutationFn: (etapa: LeadEtapa) =>
      apiFetch(`/leads/${leadId}`, { method: "PATCH", body: { etapa } }),
    onSuccess: (_, etapa) => {
      toast.success(`Etapa: ${LEAD_ETAPA_LABEL[etapa]}.`);
      invalidar();
    },
    onError: erro("Não foi possível trocar a etapa."),
  });
  // Temperatura à vista na ficha, ao lado da etapa (09/12/2026): antes só
  // dentro de "Dados".
  const mudarTemperatura = useMutation({
    mutationFn: (temperatura: LeadTemperatura) =>
      apiFetch(`/leads/${leadId}`, { method: "PATCH", body: { temperatura } }),
    onSuccess: (_, t) => {
      toast.success(`Temperatura: ${LEAD_TEMPERATURA_LABEL[t]}.`);
      invalidar();
      void queryClient.invalidateQueries({ queryKey: ["leads", leadId, "eventos"] });
    },
    onError: erro("Não foi possível trocar a temperatura."),
  });
  const anotar = useMutation({
    mutationFn: () =>
      apiFetch(`/leads/${leadId}/anotacoes`, {
        method: "POST",
        body: { texto: anotacao.trim() },
      }),
    onSuccess: () => {
      setAnotacao("");
      void queryClient.invalidateQueries({ queryKey: ["leads", leadId, "eventos"] });
    },
    onError: erro("Não foi possível anotar."),
  });
  const salvarFixada = useMutation({
    mutationFn: () =>
      apiFetch(`/leads/${leadId}`, {
        method: "PATCH",
        body: { observacao: fixada.trim() || null },
      }),
    onSuccess: () => {
      setEditandoFixada(false);
      invalidar();
    },
    onError: erro("Não foi possível salvar a anotação fixada."),
  });

  const eventos = (eventosQuery.data ?? []).filter(
    (e) => !FILTROS[filtro].tipos || FILTROS[filtro].tipos!.includes(e.tipo),
  );
  const titulo = lead ? tituloLead(lead) : "Lead";

  return (
    <>
      <SheetHeader className="pr-10">
        <SheetTitle className="break-words">{titulo}</SheetTitle>
        {lead && (
          <SheetDescription asChild>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <EtapaBadge etapa={lead.etapa} />
              <span>há {haQuanto(lead.etapaEm)} na etapa</span>
              <Badge variant="outline">{LEAD_SITUACAO_LABEL[lead.situacao]}</Badge>
              <Badge variant="secondary">{LEAD_ORIGEM_LABEL[lead.origem]}</Badge>
              <span>{LEAD_TEMPERATURA_LABEL[lead.temperatura]}</span>
              <span>
                {lead.vendedorNome ? `com ${lead.vendedorNome}` : "sem vendedor (na fila)"}
              </span>
            </div>
          </SheetDescription>
        )}
      </SheetHeader>

      {!lead ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-6">
          {lead.mescladoEmId && (
            <p className="rounded-lg border bg-muted/40 p-3 text-sm">
              Este lead era duplicado e foi mesclado em outro.{" "}
              <button
                type="button"
                className="font-medium underline"
                onClick={() => onAbrirLead(lead.mescladoEmId!)}
              >
                Abrir o lead que ficou
              </button>
            </p>
          )}
          <EtiquetasDoLead leadId={lead.id} etiquetas={lead.etiquetas} podeEditar={podeEditar} />
          <DuplicadosAviso
            leadId={lead.id}
            podeEditar={podeEditar && !lead.mescladoEmId}
            onAbrirLead={onAbrirLead}
          />
          {/* Trabalho: etapa, próximo passo, contato. */}
          <section className="space-y-3 rounded-lg border p-3">
            <div className="flex flex-wrap items-center gap-3">
              {podeEditar && aberto ? (
                <Select
                  value={lead.etapa}
                  disabled={mudarEtapa.isPending}
                  onValueChange={(v) => mudarEtapa.mutate(v as LeadEtapa)}
                >
                  <SelectTrigger className="h-8 w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAD_ETAPAS.map((e) => (
                      <SelectItem key={e} value={e}>
                        {LEAD_ETAPA_LABEL[e]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <EtapaBadge etapa={lead.etapa} />
              )}
              {podeEditar && aberto && (
                <Select
                  value={lead.temperatura}
                  disabled={mudarTemperatura.isPending}
                  onValueChange={(v) => mudarTemperatura.mutate(v as LeadTemperatura)}
                >
                  <SelectTrigger className="h-8 w-32" aria-label="Temperatura">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {leadTemperaturaSchema.options.map((t) => (
                      <SelectItem key={t} value={t}>
                        {LEAD_TEMPERATURA_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <span className="text-xs text-muted-foreground">
                {lead.tentativas === 0
                  ? "Nenhuma tentativa de contato"
                  : `${lead.tentativas} tentativa${lead.tentativas > 1 ? "s" : ""}`}
                {lead.ultimoContatoEm && ` · último contato há ${haQuanto(lead.ultimoContatoEm)}`}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ProximoPassoLinha lead={lead} className="text-sm" />
              {podeEditar && aberto && (
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setPassoAberto(true)}>
                    {lead.proximoPassoEm ? "Trocar passo" : "Marcar passo"}
                  </Button>
                  <Button size="sm" onClick={() => setContatoAberto(true)}>
                    <PhoneCall className="size-4" />
                    Registrar contato
                  </Button>
                </div>
              )}
            </div>
          </section>

          <CadenciaDoLead lead={lead} podeEditar={podeEditar} />

          <LeadAcoes
            naFicha
            comDados
            lead={{
              id: lead.id,
              titulo,
              telefone: lead.telefone,
              vendedorId: lead.vendedorId,
              assumidoEm: lead.assumidoEm,
              situacao: lead.situacao,
            }}
            meuVendedorId={meuVendedorId}
          />

          {lead.interesse && <p className="text-sm">{lead.interesse}</p>}

          {aberto && <LeadSugestaoSecao leadId={lead.id} />}

          {/* Anotação fixada: o que todo mundo precisa ler antes de falar
                com o lead (o "pinned note" do Pipedrive). */}
          <section className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Pin className="size-4" />
                Anotação fixada
              </p>
              {podeEditar && !editandoFixada && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setFixada(lead.observacao ?? "");
                    setEditandoFixada(true);
                  }}
                >
                  {lead.observacao ? "Editar" : "Escrever"}
                </Button>
              )}
            </div>
            {editandoFixada ? (
              <div className="space-y-2">
                <Textarea
                  value={fixada}
                  maxLength={2000}
                  onChange={(e) => setFixada(e.target.value)}
                  placeholder="Ex.: falar com a Maria (compras), só atende à tarde."
                />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditandoFixada(false)}>
                    Cancelar
                  </Button>
                  <Button
                    size="sm"
                    disabled={salvarFixada.isPending}
                    onClick={() => salvarFixada.mutate()}
                  >
                    {salvarFixada.isPending && <Loader2 className="size-4 animate-spin" />}
                    Salvar
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                {lead.observacao || "Nada fixado."}
              </p>
            )}
          </section>

          <PessoasDoLead leadId={lead.id} podeEditar={podeEditar} />

          {/* Anotar e linha do tempo. */}
          <section className="space-y-3">
            {podeEditar && (
              <div className="space-y-2">
                <Textarea
                  value={anotacao}
                  maxLength={2000}
                  onChange={(e) => setAnotacao(e.target.value)}
                  placeholder="Anotar no lead…"
                />
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!anotacao.trim() || anotar.isPending}
                    onClick={() => anotar.mutate()}
                  >
                    {anotar.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <StickyNote className="size-4" />
                    )}
                    Anotar
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {FILTROS.map((f, i) => (
                <Button
                  key={f.rotulo}
                  size="xs"
                  variant={filtro === i ? "default" : "outline"}
                  onClick={() => setFiltro(i)}
                >
                  {f.rotulo}
                </Button>
              ))}
            </div>
            {eventosQuery.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : !eventos.length ? (
              <p className="text-sm text-muted-foreground">Nada registrado aqui ainda.</p>
            ) : (
              <ol className="space-y-3 border-l pl-4">
                {eventos.map((e) => (
                  <li key={e.id} className="relative">
                    <span
                      className={cn(
                        "absolute top-1.5 -left-[1.3rem] size-2 rounded-full",
                        COR_EVENTO[e.tipo] ?? "bg-primary",
                      )}
                    />
                    <p className="text-sm font-medium">{LEAD_EVENTO_LABEL[e.tipo]}</p>
                    {e.descricao && (
                      <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                        {e.descricao}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {new Date(e.createdAt).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {e.usuarioNome && e.tipo === "anotacao" && ` · ${e.usuarioNome}`}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <RegistrarContatoDialog
            lead={{ id: lead.id, titulo, telefone: lead.telefone }}
            aberto={contatoAberto}
            onOpenChange={setContatoAberto}
          />
          {passoAberto && (
            <ProximoPassoDialog
              lead={{ ...lead, titulo }}
              aberto={passoAberto}
              onOpenChange={setPassoAberto}
            />
          )}
        </div>
      )}
    </>
  );
}
