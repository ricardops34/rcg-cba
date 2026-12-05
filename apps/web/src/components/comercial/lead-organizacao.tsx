"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, Pencil, Plus, Star, Tag, Trash2, Users } from "lucide-react";
import {
  LEAD_ETIQUETA_CORES,
  LEAD_SITUACAO_LABEL,
  LEAD_TEMPERATURA_LABEL,
  type LeadDuplicados,
  type LeadEtiqueta,
  type LeadEtiquetaCor,
  type LeadEtiquetaResumo,
  type LeadPessoa,
  type LeadTemperatura,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { confirmar } from "@/components/ui/confirmar";

/**
 * Organização dos leads (Fase 2 de docs/planos/2026-12-03-trabalhar-o-lead.md):
 * etiquetas, pessoas de contato, duplicados e cadastro à mão. Quem pode o quê
 * é a API que decide.
 */

const erro = (padrao: string) => (e: unknown) =>
  toast.error(e instanceof ApiError ? e.message : padrao);

function useInvalidarLeads() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["leads"] });
    void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
  };
}

// ------------------------------------------------------------------ etiquetas

export const COR_ETIQUETA: Record<LeadEtiquetaCor, string> = {
  slate: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  red: "bg-red-500/15 text-red-700 dark:text-red-400",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-400",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  sky: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  pink: "bg-pink-500/15 text-pink-700 dark:text-pink-400",
};
const NOME_COR: Record<LeadEtiquetaCor, string> = {
  slate: "Cinza",
  red: "Vermelho",
  amber: "Amarelo",
  emerald: "Verde",
  sky: "Azul",
  violet: "Roxo",
  pink: "Rosa",
};

export function EtiquetaChip({ etiqueta }: { etiqueta: LeadEtiquetaResumo }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        COR_ETIQUETA[etiqueta.cor as LeadEtiquetaCor] ?? COR_ETIQUETA.slate,
      )}
    >
      {etiqueta.nome}
    </span>
  );
}

export function useEtiquetas() {
  return useQuery({
    queryKey: ["leads", "etiquetas"],
    queryFn: () => apiFetch<LeadEtiqueta[]>("/leads/etiquetas"),
  });
}

/** Etiquetas do lead, com o seletor para pôr e tirar. */
export function EtiquetasDoLead({
  leadId,
  etiquetas,
  podeEditar,
}: {
  leadId: string;
  etiquetas: LeadEtiquetaResumo[];
  podeEditar: boolean;
}) {
  const invalidar = useInvalidarLeads();
  const todas = useEtiquetas();
  const salvar = useMutation({
    mutationFn: (etiquetaIds: string[]) =>
      apiFetch(`/leads/${leadId}/etiquetas`, { method: "PUT", body: { etiquetaIds } }),
    onSuccess: invalidar,
    onError: erro("Não foi possível trocar as etiquetas."),
  });
  const marcadas = new Set(etiquetas.map((e) => e.id));
  const ativas = (todas.data ?? []).filter((e) => e.ativo || marcadas.has(e.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {etiquetas.map((e) => (
        <EtiquetaChip key={e.id} etiqueta={e} />
      ))}
      {podeEditar && (
        <Popover>
          <PopoverTrigger asChild>
            <Button size="xs" variant="ghost">
              <Tag className="size-3.5" />
              {etiquetas.length ? "Etiquetas" : "Pôr etiqueta"}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-2" align="start">
            {!ativas.length ? (
              <p className="p-2 text-xs text-muted-foreground">
                Nenhuma etiqueta cadastrada. A supervisão cria em Leads &gt; Etiquetas.
              </p>
            ) : (
              <div className="max-h-64 space-y-0.5 overflow-y-auto">
                {ativas.map((e) => (
                  <label
                    key={e.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-muted"
                  >
                    <Checkbox
                      checked={marcadas.has(e.id)}
                      disabled={salvar.isPending}
                      onCheckedChange={(v) => {
                        const n = new Set(marcadas);
                        if (v === true) n.add(e.id);
                        else n.delete(e.id);
                        salvar.mutate([...n]);
                      }}
                    />
                    <EtiquetaChip etiqueta={e} />
                  </label>
                ))}
              </div>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

/** Cadastro das etiquetas (só a supervisão; a API confere). */
export function GerenciarEtiquetasDialog({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (a: boolean) => void;
}) {
  const invalidar = useInvalidarLeads();
  const todas = useEtiquetas();
  const [editando, setEditando] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [cor, setCor] = useState<LeadEtiquetaCor>("sky");
  const limpar = () => {
    setEditando(null);
    setNome("");
    setCor("sky");
  };
  const salvar = useMutation({
    mutationFn: () =>
      apiFetch(editando ? `/leads/etiquetas/${editando}` : "/leads/etiquetas", {
        method: editando ? "PATCH" : "POST",
        body: { nome: nome.trim(), cor },
      }),
    onSuccess: () => {
      toast.success(editando ? "Etiqueta alterada." : "Etiqueta criada.");
      limpar();
      invalidar();
    },
    onError: erro("Não foi possível salvar a etiqueta."),
  });
  const alternar = useMutation({
    mutationFn: (e: LeadEtiqueta) =>
      apiFetch(`/leads/etiquetas/${e.id}`, {
        method: "PATCH",
        body: { nome: e.nome, cor: e.cor, ativo: !e.ativo },
      }),
    onSuccess: invalidar,
    onError: erro("Não foi possível alterar a etiqueta."),
  });
  const excluir = useMutation({
    mutationFn: (id: string) => apiFetch(`/leads/etiquetas/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Etiqueta excluída.");
      invalidar();
    },
    onError: erro("Não foi possível excluir a etiqueta."),
  });
  return (
    <Dialog
      open={aberto}
      onOpenChange={(a) => {
        if (!a) limpar();
        onOpenChange(a);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>Etiquetas de lead</DialogTitle>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (nome.trim()) salvar.mutate();
          }}
        >
          <div className="min-w-40 flex-1 space-y-1">
            <FieldLabel>{editando ? "Alterar etiqueta" : "Nova etiqueta"}</FieldLabel>
            <Input
              value={nome}
              maxLength={40}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Indicação, Rede, Grande porte"
            />
          </div>
          <Select value={cor} onValueChange={(v) => setCor(v as LeadEtiquetaCor)}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEAD_ETIQUETA_CORES.map((c) => (
                <SelectItem key={c} value={c}>
                  <span className={cn("rounded px-1.5", COR_ETIQUETA[c])}>{NOME_COR[c]}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {editando && (
            <Button type="button" variant="outline" onClick={limpar}>
              Cancelar
            </Button>
          )}
          <Button type="submit" disabled={!nome.trim() || salvar.isPending}>
            {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
            {editando ? "Salvar" : "Criar"}
          </Button>
        </form>
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {(todas.data ?? []).map((e) => (
            <div
              key={e.id}
              className={cn(
                "flex items-center justify-between gap-2 rounded border px-2 py-1.5",
                !e.ativo && "opacity-60",
              )}
            >
              <div className="flex items-center gap-2">
                <EtiquetaChip etiqueta={e} />
                <span className="text-xs text-muted-foreground">
                  {e.total} lead{e.total === 1 ? "" : "s"}
                  {!e.ativo && " · inativa"}
                </span>
              </div>
              <div className="flex gap-1">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label="Alterar"
                  onClick={() => {
                    setEditando(e.id);
                    setNome(e.nome);
                    setCor(e.cor as LeadEtiquetaCor);
                  }}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button size="xs" variant="ghost" onClick={() => alternar.mutate(e)}>
                  {e.ativo ? "Inativar" : "Ativar"}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label="Excluir"
                  onClick={async () => {
                    if (
                      (await confirmar({ titulo: `Excluir "${e.nome}"? Ela sai de ${e.total} lead${e.total === 1 ? "" : "s"}.`, acao: "Excluir", destrutiva: true }))
                    )
                      excluir.mutate(e.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
          {!todas.data?.length && (
            <p className="text-sm text-muted-foreground">Nenhuma etiqueta ainda.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// -------------------------------------------------------------------- pessoas

/** Pessoas da empresa do lead; viram contatos do cliente na conversão. */
export function PessoasDoLead({ leadId, podeEditar }: { leadId: string; podeEditar: boolean }) {
  const queryClient = useQueryClient();
  const chave = ["leads", leadId, "pessoas"];
  const pessoas = useQuery({
    queryKey: chave,
    queryFn: () => apiFetch<LeadPessoa[]>(`/leads/${leadId}/pessoas`),
  });
  const [editando, setEditando] = useState<LeadPessoa | "nova" | null>(null);
  const excluir = useMutation({
    mutationFn: (id: string) => apiFetch(`/leads/${leadId}/pessoas/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["leads", leadId] });
    },
    onError: erro("Não foi possível retirar a pessoa."),
  });
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <Users className="size-4" />
          Pessoas de contato
        </p>
        {podeEditar && (
          <Button size="xs" variant="ghost" onClick={() => setEditando("nova")}>
            <Plus className="size-3.5" />
            Incluir
          </Button>
        )}
      </div>
      {!pessoas.data?.length ? (
        <p className="text-xs text-muted-foreground">
          Ninguém cadastrado. Quem decide a compra? Quem atende?
        </p>
      ) : (
        <ul className="space-y-1.5">
          {pessoas.data.map((p) => (
            <li
              key={p.id}
              className="flex items-start justify-between gap-2 rounded border px-2.5 py-1.5"
            >
              <div className="min-w-0 text-sm">
                <p className="flex items-center gap-1 font-medium">
                  {p.principal && <Star className="size-3.5 fill-amber-400 text-amber-500" />}
                  {p.nome}
                  {p.cargo && (
                    <span className="font-normal text-muted-foreground">· {p.cargo}</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[p.telefone && `${p.telefone}${p.whatsapp ? " (WhatsApp)" : ""}`, p.email]
                    .filter(Boolean)
                    .join(" · ") || "Sem telefone nem e-mail"}
                </p>
              </div>
              {podeEditar && (
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label="Alterar"
                    onClick={() => setEditando(p)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label="Retirar"
                    onClick={async () => {
                      if ((await confirmar({ titulo: `Retirar ${p.nome} do lead?`, acao: "Retirar", destrutiva: true }))) excluir.mutate(p.id);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editando && (
        <PessoaDialog
          leadId={leadId}
          pessoa={editando === "nova" ? null : editando}
          onClose={() => setEditando(null)}
        />
      )}
    </section>
  );
}

function PessoaDialog({
  leadId,
  pessoa,
  onClose,
}: {
  leadId: string;
  pessoa: LeadPessoa | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [nome, setNome] = useState(pessoa?.nome ?? "");
  const [cargo, setCargo] = useState(pessoa?.cargo ?? "");
  const [telefone, setTelefone] = useState(pessoa?.telefone ?? "");
  const [whatsapp, setWhatsapp] = useState(pessoa?.whatsapp ?? true);
  const [email, setEmail] = useState(pessoa?.email ?? "");
  const [principal, setPrincipal] = useState(pessoa?.principal ?? false);
  const salvar = useMutation({
    mutationFn: () =>
      apiFetch(pessoa ? `/leads/${leadId}/pessoas/${pessoa.id}` : `/leads/${leadId}/pessoas`, {
        method: pessoa ? "PATCH" : "POST",
        body: {
          nome: nome.trim(),
          cargo: cargo.trim() || null,
          telefone: telefone.trim() || null,
          whatsapp,
          email: email.trim(),
          principal,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["leads", leadId] });
      onClose();
    },
    onError: erro("Não foi possível salvar a pessoa."),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle>{pessoa ? "Alterar pessoa" : "Incluir pessoa de contato"}</DialogTitle>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (nome.trim()) salvar.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <FieldLabel>Nome</FieldLabel>
              <Input value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} />
            </div>
            <div className="space-y-1">
              <FieldLabel>Cargo</FieldLabel>
              <Input
                value={cargo}
                maxLength={80}
                onChange={(e) => setCargo(e.target.value)}
                placeholder="Dono, comprador…"
              />
            </div>
            <div className="space-y-1">
              <FieldLabel>Telefone</FieldLabel>
              <Input
                value={telefone}
                maxLength={30}
                onChange={(e) => setTelefone(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <FieldLabel>E-mail</FieldLabel>
              <Input
                type="email"
                value={email}
                maxLength={160}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={whatsapp} onCheckedChange={(v) => setWhatsapp(v === true)} />O
            telefone é WhatsApp
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={principal} onCheckedChange={(v) => setPrincipal(v === true)} />
            Contato principal
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!nome.trim() || salvar.isPending}>
              {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ----------------------------------------------------------------- duplicados

/**
 * Aviso de possíveis duplicados (mesmo telefone ou CNPJ). Lead aberto pode ser
 * mesclado neste; cliente é só aviso (o lead deve virar aquele cliente).
 */
export function DuplicadosAviso({
  leadId,
  podeEditar,
  onAbrirLead,
}: {
  leadId: string;
  podeEditar: boolean;
  onAbrirLead: (id: string) => void;
}) {
  const invalidar = useInvalidarLeads();
  // O cliente já existente abre a posição em cortina, não o cadastro para
  // edição (regra de 04/12/2026, docs/padrao-telas.md).
  const [posicaoId, setPosicaoId] = useState<string | null>(null);
  const dup = useQuery({
    queryKey: ["leads", leadId, "duplicados"],
    queryFn: () => apiFetch<LeadDuplicados>(`/leads/${leadId}/duplicados`),
  });
  const mesclar = useMutation({
    mutationFn: (origemId: string) =>
      apiFetch(`/leads/${leadId}/mesclar`, { method: "POST", body: { origemId } }),
    onSuccess: () => {
      toast.success("Leads mesclados. O histórico do outro está nesta ficha.");
      invalidar();
    },
    onError: erro("Não foi possível mesclar."),
  });
  const d = dup.data;
  const leads = (d?.leads ?? []).filter((l) => l.situacao !== "descartado");
  if (!d || (!leads.length && !d.clientes.length && !d.outros)) return null;
  return (
    <section className="space-y-2 rounded-lg border border-red-500/30 bg-red-500/5 p-3">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <Copy className="size-4" />
        Possível duplicado
      </p>
      {d.clientes.map((c) => (
        <p key={c.id} className="text-sm">
          Já é cliente:{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => setPosicaoId(c.id)}
          >
            {c.nome}
          </button>
          {c.codigoErp && <span className="text-muted-foreground"> · {c.codigoErp}</span>}
          <span className="text-muted-foreground">
            {" "}
            (mesmo {c.motivo === "cnpj" ? "CNPJ" : "telefone"})
          </span>
        </p>
      ))}
      {leads.map((l) => (
        <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            Outro lead:{" "}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => onAbrirLead(l.id)}
            >
              {l.titulo}
            </button>
            <span className="text-muted-foreground">
              {" "}
              · {LEAD_SITUACAO_LABEL[l.situacao]}
              {l.vendedorNome ? ` · com ${l.vendedorNome}` : " · na fila"}
            </span>
          </span>
          {podeEditar && l.situacao !== "convertido" && (
            <Button
              size="xs"
              variant="outline"
              disabled={mesclar.isPending}
              onClick={async () => {
                if (
                  (await confirmar({ titulo: `Mesclar "${l.titulo}" neste lead? O histórico vem para cá e o outro é encerrado como duplicado.`, acao: "Mesclar" }))
                )
                  mesclar.mutate(l.id);
              }}
            >
              Mesclar aqui
            </Button>
          )}
        </div>
      ))}
      {d.outros > 0 && (
        <p className="text-xs text-muted-foreground">
          E mais {d.outros} cadastro{d.outros > 1 ? "s" : ""} com o mesmo telefone ou CNPJ em outra
          carteira. Fale com a supervisão.
        </p>
      )}
      <PosicaoClienteSheet clienteId={posicaoId} onOpenChange={(aberto) => !aberto && setPosicaoId(null)} />
    </section>
  );
}

// ------------------------------------------------------------- cadastro à mão

/** Lead cadastrado à mão (origem "manual"). */
export function NovoLeadDialog({
  aberto,
  onOpenChange,
  vendedores,
  onCriado,
}: {
  aberto: boolean;
  onOpenChange: (a: boolean) => void;
  /** Só para quem distribui: escolher o vendedor (vazio = fila). */
  vendedores: { id: string; nome: string; nomeReduzido: string | null }[] | null;
  onCriado: (id: string) => void;
}) {
  const invalidar = useInvalidarLeads();
  const vazio = {
    nome: "",
    empresaInformada: "",
    telefone: "",
    email: "",
    cnpj: "",
    municipio: "",
    uf: "",
    interesse: "",
  };
  const [f, setF] = useState(vazio);
  const [temperatura, setTemperatura] = useState<LeadTemperatura>("morno");
  const [vendedorId, setVendedorId] = useState("fila");
  const campo = (k: keyof typeof vazio) => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setF((v) => ({ ...v, [k]: e.target.value })),
  });
  const salvar = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string }>("/leads", {
        method: "POST",
        body: {
          ...Object.fromEntries(
            Object.entries(f)
              .map(([k, v]) => [k, v.trim()])
              .filter(([, v]) => v),
          ),
          temperatura,
          ...(vendedores ? { vendedorId: vendedorId === "fila" ? null : vendedorId } : {}),
        },
      }),
    onSuccess: (lead) => {
      toast.success("Lead cadastrado.");
      invalidar();
      setF(vazio);
      setVendedorId("fila");
      onOpenChange(false);
      onCriado(lead.id);
    },
    onError: erro("Não foi possível cadastrar o lead."),
  });
  const valido = !!(f.nome.trim() || f.empresaInformada.trim() || f.cnpj.trim());
  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>Novo lead</DialogTitle>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valido) salvar.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <FieldLabel>Empresa</FieldLabel>
              <Input maxLength={160} {...campo("empresaInformada")} />
            </div>
            <div className="space-y-1">
              <FieldLabel>Pessoa</FieldLabel>
              <Input maxLength={120} {...campo("nome")} />
            </div>
            <div className="space-y-1">
              <FieldLabel>CNPJ</FieldLabel>
              <Input maxLength={18} {...campo("cnpj")} placeholder="Busca os dados na Receita" />
            </div>
            <div className="space-y-1">
              <FieldLabel>Telefone</FieldLabel>
              <Input maxLength={30} {...campo("telefone")} />
            </div>
            <div className="space-y-1">
              <FieldLabel>E-mail</FieldLabel>
              <Input type="email" maxLength={160} {...campo("email")} />
            </div>
            <div className="grid grid-cols-[1fr_4rem] gap-2">
              <div className="space-y-1">
                <FieldLabel>Município</FieldLabel>
                <Input maxLength={100} {...campo("municipio")} />
              </div>
              <div className="space-y-1">
                <FieldLabel>UF</FieldLabel>
                <Input maxLength={2} {...campo("uf")} />
              </div>
            </div>
          </div>
          <div className="space-y-1">
            <FieldLabel>O que procura</FieldLabel>
            <Textarea maxLength={500} {...campo("interesse")} />
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="space-y-1">
              <FieldLabel>Temperatura</FieldLabel>
              <Select
                value={temperatura}
                onValueChange={(v) => setTemperatura(v as LeadTemperatura)}
              >
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(LEAD_TEMPERATURA_LABEL) as LeadTemperatura[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {LEAD_TEMPERATURA_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {vendedores && (
              <div className="space-y-1">
                <FieldLabel>Entregar a</FieldLabel>
                <Select value={vendedorId} onValueChange={setVendedorId}>
                  <SelectTrigger className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fila">Sem vendedor (na fila)</SelectItem>
                    {vendedores.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.nomeReduzido || v.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {!vendedores && <p className="text-xs text-muted-foreground">O lead fica com você.</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!valido || salvar.isPending}>
              {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
              Cadastrar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
