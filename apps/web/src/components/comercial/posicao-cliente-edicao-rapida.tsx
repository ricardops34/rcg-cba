"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { contatoVazioNoCadastro } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConcorrenciaCampos, type ConcorrenciaValor } from "./concorrencia-campos";

/**
 * Edição rápida na Posição de Cliente (2026-12-09): concorrência e contatos
 * vazios. Os dois gravam sem aprovação, pelo PATCH /clientes/:id/complemento,
 * que aceita só esses campos e recusa contato já preenchido. Liberado para
 * quem vê a Posição (`posicao-cliente.visualizar`) ou edita o cliente —
 * decisão do usuário, 2026-12-10: o vendedor faz isso sem editar o cliente.
 */

type ClienteCampos = Record<string, unknown> & { id: string };

function useSalvarCliente(clienteId: string, aoSalvar: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      apiFetch(`/clientes/${clienteId}/complemento`, { method: "PATCH", body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["clientes"] });
      void queryClient.invalidateQueries({ queryKey: ["posicao-cliente"] });
      aoSalvar();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Erro ao salvar"),
  });
}

export function ConcorrenciaDialog({
  cliente,
  concorrenteAtual,
  aberto,
  onAbertoChange,
}: {
  cliente: ClienteCampos;
  concorrenteAtual: { id: string; nome: string } | null | undefined;
  aberto: boolean;
  onAbertoChange: (v: boolean) => void;
}) {
  const inicial: ConcorrenciaValor = {
    atendidoConcorrente: cliente.atendidoConcorrente === true,
    concorrenteId: (cliente.concorrenteId as string | null) ?? null,
  };
  const [valor, setValor] = useState<ConcorrenciaValor>(inicial);
  const salvar = useSalvarCliente(cliente.id, () => {
    toast.success("Concorrência atualizada");
    onAbertoChange(false);
  });

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (v) setValor(inicial);
        onAbertoChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Concorrência</DialogTitle>
          <DialogDescription>Gravado na hora, sem aprovação. Não vai ao ERP.</DialogDescription>
        </DialogHeader>
        <ConcorrenciaCampos valor={valor} onChange={setValor} atual={concorrenteAtual} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onAbertoChange(false)}>
            Cancelar
          </Button>
          <Button disabled={salvar.isPending} onClick={() => salvar.mutate({ ...valor })}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TIPOS = [
  { valor: "cliente", rotulo: "Cliente" },
  { valor: "comprador", rotulo: "Comprador" },
  { valor: "financeiro", rotulo: "Financeiro" },
  { valor: "geral", rotulo: "Geral" },
] as const;

const SEM_TIPO = "__nenhum__";

interface CampoTexto {
  campo: string;
  rotulo: string;
  max: number;
  tipo?: "email" | "tel";
}

/** Campos de texto vazios: principais e, por contato, nome/telefone/e-mail. */
function camposVazios(cliente: ClienteCampos) {
  const principais: CampoTexto[] = (
    [
      { campo: "telefone", rotulo: "Telefone", max: 20, tipo: "tel" },
      { campo: "email", rotulo: "E-mail", max: 120, tipo: "email" },
    ] satisfies CampoTexto[]
  ).filter((c) => contatoVazioNoCadastro(cliente, c.campo));
  const contatos = [1, 2, 3, 4].map((p) => ({
    posicao: p,
    nome: (cliente[`contato${p}Nome`] as string | null) || null,
    // Contato inteiro vazio: também se escolhem tipo e "é WhatsApp".
    novo: contatoVazioNoCadastro(cliente, `contato${p}Tipo`),
    campos: (
      [
        { campo: `contato${p}Nome`, rotulo: "Nome", max: 50 },
        { campo: `contato${p}Telefone`, rotulo: "Telefone", max: 15, tipo: "tel" },
        { campo: `contato${p}Email`, rotulo: "E-mail", max: 100, tipo: "email" },
      ] satisfies CampoTexto[]
    ).filter((c) => contatoVazioNoCadastro(cliente, c.campo)),
  }));
  return { principais, contatos: contatos.filter((c) => c.campos.length > 0) };
}

export function temContatoVazio(cliente: ClienteCampos) {
  const { principais, contatos } = camposVazios(cliente);
  return principais.length > 0 || contatos.length > 0;
}

export function CompletarContatosDialog({
  cliente,
  aberto,
  onAbertoChange,
}: {
  cliente: ClienteCampos;
  aberto: boolean;
  onAbertoChange: (v: boolean) => void;
}) {
  const [valores, setValores] = useState<Record<string, string | boolean | null>>({});
  const { principais, contatos } = camposVazios(cliente);
  const salvar = useSalvarCliente(cliente.id, () => {
    toast.success("Contatos gravados");
    onAbertoChange(false);
  });

  const set = (campo: string, v: string | boolean | null) => setValores((atual) => ({ ...atual, [campo]: v }));
  const texto = (c: CampoTexto) => (
    <div key={c.campo} className="space-y-1">
      <FieldLabel htmlFor={`completar-${c.campo}`}>{c.rotulo}</FieldLabel>
      <Input
        id={`completar-${c.campo}`}
        type={c.tipo ?? "text"}
        maxLength={c.max}
        value={(valores[c.campo] as string | undefined) ?? ""}
        onChange={(e) => set(c.campo, e.target.value)}
      />
    </div>
  );

  const enviar = () => {
    // Só o que foi preenchido: campo deixado em branco não vai.
    const input = Object.fromEntries(
      Object.entries(valores).filter(([, v]) => (typeof v === "string" ? v.trim() !== "" : v != null && v !== false)),
    );
    if (Object.keys(input).length === 0) {
      toast.error("Preencha pelo menos um campo");
      return;
    }
    salvar.mutate(input);
  };

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (v) setValores({});
        onAbertoChange(v);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Completar contatos</DialogTitle>
          <DialogDescription>
            Só aparecem os campos vazios do cadastro. O que você preencher é gravado na hora, sem aprovação, e vai ao ERP.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            enviar();
          }}
        >
          {principais.length > 0 && (
            <section className="space-y-2">
              <p className="text-sm font-semibold">Contato principal</p>
              <div className="grid gap-3 sm:grid-cols-2">{principais.map(texto)}</div>
            </section>
          )}
          {contatos.map((c) => (
            <section key={c.posicao} className="space-y-2">
              <p className="text-sm font-semibold">
                Contato {c.posicao}
                {c.nome ? <span className="font-normal text-muted-foreground"> — {c.nome}</span> : null}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">{c.campos.map(texto)}</div>
              {c.novo && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <FieldLabel>Tipo</FieldLabel>
                    <Select
                      value={(valores[`contato${c.posicao}Tipo`] as string | undefined) ?? SEM_TIPO}
                      onValueChange={(v) => set(`contato${c.posicao}Tipo`, v === SEM_TIPO ? null : v)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={SEM_TIPO}>Não informado</SelectItem>
                        {TIPOS.map((t) => (
                          <SelectItem key={t.valor} value={t.valor}>
                            {t.rotulo}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-sm">
                    <Checkbox
                      checked={valores[`contato${c.posicao}Whatsapp`] === true}
                      onCheckedChange={(v) => set(`contato${c.posicao}Whatsapp`, v === true)}
                    />
                    O telefone é WhatsApp
                  </label>
                </div>
              )}
            </section>
          ))}
          {principais.length === 0 && contatos.length === 0 && (
            <p className="text-sm text-muted-foreground">Todos os contatos do cadastro estão preenchidos.</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onAbertoChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvar.isPending || (principais.length === 0 && contatos.length === 0)}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
