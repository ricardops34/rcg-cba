"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, Loader2, Pencil, RefreshCw, RotateCcw } from "lucide-react";
import { enderecoPermitido, type ServicoExternoLinha, type ServicosExternos } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { useListaLocal } from "@/hooks/use-lista-local";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmar } from "@/components/ui/confirmar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PlataformaGuard } from "../plataforma-guard";

const CHAVE = ["plataforma", "servicos-externos"];
const BASE = "/plataforma/servicos-externos";
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

function Situacao({ s }: { s: ServicoExternoLinha }) {
  const c = s.conferencia;
  if (!c) return <span className="text-xs text-muted-foreground">Ainda não conferido</span>;
  const selo = {
    igual: <Badge variant="success">Em dia</Badge>,
    atualizado: <Badge variant="success">Atualizado sozinho</Badge>,
    diferente: <Badge variant="destructive">Mudou na página oficial</Badge>,
    falha: <Badge variant="secondary">Não conferido</Badge>,
  }[c.situacao];
  return (
    <div className="max-w-64 space-y-1 whitespace-normal">
      {selo}
      <p className="text-xs text-muted-foreground">
        {c.mensagem ? `${c.mensagem} ` : ""}
        Em {quando(c.em)}.
      </p>
      {c.situacao === "diferente" && c.encontrado && (
        <p className="text-xs break-all">Novo: {c.encontrado}</p>
      )}
    </div>
  );
}

function EditarDialog({
  servico,
  salvando,
  onSalvar,
  onFechar,
}: {
  servico: ServicoExternoLinha;
  salvando: boolean;
  onSalvar: (url: string) => void;
  onFechar: () => void;
}) {
  // Mudou na página oficial: já abre com o endereço novo.
  const novo = servico.conferencia?.situacao === "diferente" ? servico.conferencia.encontrado : null;
  const [url, setUrl] = useState(novo ?? servico.url);
  const valido = enderecoPermitido(servico.chave, url.trim());
  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {servico.grupo}: {servico.nome}
          </DialogTitle>
          <DialogDescription>
            Vale para todas as empresas. Gravado à mão, o endereço deixa de ser trocado sozinho até você voltar ao
            padrão.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <FieldLabel htmlFor="endereco">Endereço</FieldLabel>
          <Input id="endereco" value={url} maxLength={500} onChange={(e) => setUrl(e.target.value)} />
          <FieldDescription className={valido ? undefined : "text-destructive"}>
            Precisa começar com https:// e ser de {servico.dominio}.
          </FieldDescription>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button
            disabled={!valido || salvando || url.trim() === servico.url}
            onClick={() => onSalvar(url.trim())}
          >
            {salvando && <Loader2 className="size-4 animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Enderecos() {
  const queryClient = useQueryClient();
  const [editando, setEditando] = useState<ServicoExternoLinha | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: CHAVE,
    queryFn: () => apiFetch<ServicosExternos>(BASE),
  });
  const lista = useListaLocal(data?.servicos, { tela: "servicos-externos" });
  const gravou = (r: ServicosExternos, mensagem: string) => {
    queryClient.setQueryData(CHAVE, r);
    toast.success(mensagem);
  };
  const onError = (e: Error) => toast.error(e.message);

  const alterar = useMutation({
    mutationFn: ({ chave, url }: { chave: string; url: string | null }) =>
      apiFetch<ServicosExternos>(`${BASE}/${chave}`, { method: "PATCH", body: { url } }),
    onSuccess: (r) => {
      gravou(r, "Endereço salvo.");
      setEditando(null);
    },
    onError,
  });
  const configurar = useMutation({
    mutationFn: (automatico: boolean) =>
      apiFetch<ServicosExternos>(`${BASE}/config`, { method: "PATCH", body: { automatico } }),
    onSuccess: (r) => gravou(r, r.automatico ? "Atualização automática ligada." : "Atualização automática desligada."),
    onError,
  });
  const conferir = useMutation({
    mutationFn: () => apiFetch<ServicosExternos>(`${BASE}/conferir`, { method: "POST" }),
    onSuccess: (r) => gravou(r, "Conferência concluída."),
    onError,
  });

  const voltarAoPadrao = async (s: ServicoExternoLinha) => {
    const ok = await confirmar({
      titulo: "Voltar ao endereço padrão?",
      descricao: `${s.grupo}: ${s.nome}. O endereço volta a ser ${s.padrao} e a ser conferido sozinho.`,
      acao: "Voltar ao padrão",
    });
    if (ok) alterar.mutate({ chave: s.chave, url: null });
  };

  const colunas: ColumnDef<ServicoExternoLinha>[] = [
    { header: "Documento", cell: (s) => s.grupo },
    {
      header: "Serviço",
      cell: (s) => (
        <div className="max-w-md whitespace-normal">
          <p>{s.nome}</p>
          <p className="text-xs break-all text-muted-foreground">{s.url}</p>
        </div>
      ),
    },
    {
      header: "Origem",
      cell: (s) => (
        <div>
          <p>{{ padrao: "Padrão", manual: "Gravado à mão", automatica: "Atualização automática" }[s.origem]}</p>
          {s.alteradoEm && (
            <p className="text-xs text-muted-foreground">
              {[s.alteradoPor, quando(s.alteradoEm)].filter(Boolean).join(", ")}
            </p>
          )}
        </div>
      ),
    },
    { header: "Página oficial", cell: (s) => <Situacao s={s} /> },
    {
      header: "",
      id: "acoes",
      className: "text-right",
      cell: (s) => (
        <div className="flex justify-end gap-1">
          <Button asChild variant="ghost" size="icon" title="Abrir a página oficial">
            <a href={s.paginaOficial} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-4" />
            </a>
          </Button>
          {s.origem !== "padrao" && (
            <Button variant="ghost" size="icon" title="Voltar ao padrão" onClick={() => void voltarAoPadrao(s)}>
              <RotateCcw className="size-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon" title="Alterar" onClick={() => setEditando(s)}>
            <Pencil className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Switch
            id="automatico"
            checked={data?.automatico ?? false}
            disabled={!data || configurar.isPending}
            onCheckedChange={(v) => configurar.mutate(v)}
          />
          <div>
            <FieldLabel htmlFor="automatico">Atualização automática</FieldLabel>
            <FieldDescription>
              Confere todo dia com a página oficial e troca o que mudou, desde que o endereço novo responda.
            </FieldDescription>
          </div>
        </div>
        <Button variant="outline" disabled={!data || conferir.isPending} onClick={() => conferir.mutate()}>
          {conferir.isPending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Conferir agora
        </Button>
      </div>
      <EntityTable
        columns={colunas}
        rows={lista.rows}
        {...lista.tabela}
        rowKey={(s) => s.chave}
        isLoading={isLoading}
        error={error}
      />
      {editando && (
        <EditarDialog
          key={editando.chave}
          servico={editando}
          salvando={alterar.isPending}
          onSalvar={(url) => alterar.mutate({ chave: editando.chave, url })}
          onFechar={() => setEditando(null)}
        />
      )}
    </div>
  );
}

export default function ServicosExternosPage() {
  return (
    <PlataformaGuard>
      <Enderecos />
    </PlataformaGuard>
  );
}
