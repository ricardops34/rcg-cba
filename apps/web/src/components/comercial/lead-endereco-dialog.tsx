"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Lead } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Loader2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LeadFichaReceita } from "./lead-ficha-receita";

type Form = {
  cnpj: string;
  endereco: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  latitude: string;
  longitude: string;
};

const numeroOuNull = (v: string) => {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isNaN(n) ? null : n;
};

/**
 * Endereço do lead (decisão de 16/11/2026): é o que põe o lead no mapa da
 * Posição de Cliente. Com a geolocalização habilitada, as coordenadas vêm do
 * Google ao salvar; digitadas aqui, valem as digitadas.
 */
export function LeadEnderecoDialog({
  lead,
  onOpenChange,
}: {
  lead: Lead | null;
  onOpenChange: (aberto: boolean) => void;
}) {
  return (
    <Dialog open={!!lead} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {lead && (
          <Tabs defaultValue={lead.cnpj ? "empresa" : "dados"} key={lead.id}>
            <TabsList>
              <TabsTrigger value="empresa">Empresa (Receita)</TabsTrigger>
              <TabsTrigger value="dados">CNPJ e endereço</TabsTrigger>
            </TabsList>
            <TabsContent value="empresa" className="space-y-3">
              <DialogTitle>
                {lead.nomeFantasia || lead.razaoSocial || lead.empresaInformada || lead.nome || "Lead"}
              </DialogTitle>
              <LeadFichaReceita leadId={lead.id} />
            </TabsContent>
            <TabsContent value="dados">
              <Formulario lead={lead} fechar={() => onOpenChange(false)} />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ lead, fechar }: { lead: Lead; fechar: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => ({
    cnpj: lead.cnpj ?? "",
    endereco: lead.endereco ?? "",
    bairro: lead.bairro ?? "",
    municipio: lead.municipio ?? "",
    uf: lead.uf ?? "",
    cep: lead.cep ?? "",
    latitude: lead.latitude != null ? String(lead.latitude) : "",
    longitude: lead.longitude != null ? String(lead.longitude) : "",
  }));
  const muda = (campo: keyof Form, valor: string) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  const salvar = useMutation({
    mutationFn: () => {
      // Só o que mudou: o histórico registra o que a pessoa completou, e
      // reenviar as coordenadas tiraria a marca de "aproximada" sem motivo.
      const novo = {
        endereco: form.endereco.trim() || null,
        bairro: form.bairro.trim() || null,
        municipio: form.municipio.trim() || null,
        uf: form.uf.trim().toUpperCase() || null,
        cep: form.cep.trim() || null,
      };
      const body: Record<string, unknown> = Object.fromEntries(
        Object.entries(novo).filter(([k, v]) => (lead[k as keyof typeof novo] ?? null) !== v),
      );
      const lat = numeroOuNull(form.latitude);
      const lng = numeroOuNull(form.longitude);
      if (lat !== lead.latitude || lng !== lead.longitude) {
        body.latitude = lat;
        body.longitude = lng;
      }
      const cnpj = form.cnpj.replace(/\D/g, "") || null;
      if (cnpj !== (lead.cnpj ?? null)) body.cnpj = cnpj;
      return apiFetch<Lead>(`/leads/${lead.id}`, { method: "PATCH", body });
    },
    onSuccess: (salvo) => {
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      toast.success(
        salvo.latitude != null
          ? "Dados salvos, com coordenadas"
          : "Dados salvos (sem coordenadas)",
      );
      fechar();
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Não foi possível salvar"),
  });

  const campo = (id: keyof Form, rotulo: string, extra?: { className?: string; maxLength?: number }) => (
    <div className={`space-y-1 ${extra?.className ?? ""}`}>
      <FieldLabel htmlFor={`lead-${id}`}>{rotulo}</FieldLabel>
      <Input
        id={`lead-${id}`}
        value={form[id]}
        maxLength={extra?.maxLength}
        onChange={(e) => muda(id, e.target.value)}
      />
    </div>
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      <DialogTitle>
        Dados de {lead.empresaInformada || lead.nomeFantasia || lead.razaoSocial || lead.nome || "lead sem nome"}
      </DialogTitle>
      <div className="grid gap-3 sm:grid-cols-6">
        {campo("cnpj", "CNPJ", { className: "sm:col-span-6", maxLength: 18 })}
        {campo("endereco", "Endereço (rua e número)", { className: "sm:col-span-6", maxLength: 200 })}
        {campo("bairro", "Bairro", { className: "sm:col-span-3", maxLength: 100 })}
        {campo("cep", "CEP", { className: "sm:col-span-3", maxLength: 9 })}
        {campo("municipio", "Município", { className: "sm:col-span-4", maxLength: 100 })}
        {campo("uf", "UF", { className: "sm:col-span-2", maxLength: 2 })}
        {campo("latitude", "Latitude", { className: "sm:col-span-3" })}
        {campo("longitude", "Longitude", { className: "sm:col-span-3" })}
      </div>
      <FieldDescription>
        Com o CNPJ, a empresa é buscada na base da Receita e os dados dela são preenchidos (o
        endereço, se este estiver vazio). Deixe latitude e longitude vazias para o Google preencher ao salvar (quando a
        geolocalização está habilitada). Ao mudar o endereço, elas são buscadas de novo.
      </FieldDescription>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={fechar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={salvar.isPending}>
          {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
          Salvar
        </Button>
      </DialogFooter>
    </form>
  );
}
