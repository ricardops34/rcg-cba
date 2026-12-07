"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LEAD_TEMPERATURA_LABEL, type Lead, type LeadTemperatura } from "@plataforma/contracts";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuthStore } from "@/stores/auth-store";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LeadFichaReceita } from "./lead-ficha-receita";

type Form = {
  nome: string;
  empresaInformada: string;
  telefone: string;
  telefone2: string;
  email: string;
  interesse: string;
  temperatura: LeadTemperatura;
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

const soDigitos = (v: string) => v.replace(/\D/g, "");

/**
 * Dados do lead: identificação e contato (07/12/2026), CNPJ e endereço. O
 * endereço (decisão de 16/11/2026) é o que põe o lead no mapa da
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
  const podeEditar = useAuthStore((s) => s.hasPermission("leads", "editar"));
  return (
    <Dialog open={!!lead} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {lead && (
          <Tabs defaultValue={podeEditar ? "dados" : "empresa"} key={lead.id}>
            <TabsList>
              {podeEditar && <TabsTrigger value="dados">Dados do lead</TabsTrigger>}
              <TabsTrigger value="empresa">Empresa (Receita)</TabsTrigger>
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
    nome: lead.nome ?? "",
    empresaInformada: lead.empresaInformada ?? "",
    telefone: lead.telefone ?? "",
    telefone2: lead.telefone2 ?? "",
    email: lead.email ?? "",
    interesse: lead.interesse ?? "",
    temperatura: lead.temperatura,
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
        nome: form.nome.trim() || null,
        empresaInformada: form.empresaInformada.trim() || null,
        email: form.email.trim().toLowerCase() || null,
        interesse: form.interesse.trim() || null,
        temperatura: form.temperatura,
        endereco: form.endereco.trim() || null,
        bairro: form.bairro.trim() || null,
        municipio: form.municipio.trim() || null,
        uf: form.uf.trim().toUpperCase() || null,
        cep: form.cep.trim() || null,
      };
      const body: Record<string, unknown> = Object.fromEntries(
        Object.entries(novo).filter(([k, v]) => (lead[k as keyof typeof novo] ?? null) !== v),
      );
      // Só a pontuação diferente não é telefone novo.
      for (const c of ["telefone", "telefone2"] as const)
        if (soDigitos(form[c]) !== soDigitos(lead[c] ?? "")) body[c] = form[c].trim() || null;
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

  const campo = (
    id: keyof Form,
    rotulo: string,
    extra?: { className?: string; maxLength?: number; type?: string },
  ) => (
    <div className={`space-y-1 ${extra?.className ?? ""}`}>
      <FieldLabel htmlFor={`lead-${id}`}>{rotulo}</FieldLabel>
      <Input
        id={`lead-${id}`}
        type={extra?.type}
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
        {campo("empresaInformada", "Empresa", { className: "sm:col-span-3", maxLength: 160 })}
        {campo("nome", "Nome do contato", { className: "sm:col-span-3", maxLength: 120 })}
        {campo("telefone", "Telefone", { className: "sm:col-span-3", maxLength: 30, type: "tel" })}
        {campo("telefone2", "Telefone 2", { className: "sm:col-span-3", maxLength: 30, type: "tel" })}
        {campo("email", "E-mail", { className: "sm:col-span-4", maxLength: 160, type: "email" })}
        <div className="space-y-1 sm:col-span-2">
          <FieldLabel htmlFor="lead-temperatura">Temperatura</FieldLabel>
          <Select value={form.temperatura} onValueChange={(v) => muda("temperatura", v)}>
            <SelectTrigger id="lead-temperatura" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(LEAD_TEMPERATURA_LABEL).map(([valor, rotulo]) => (
                <SelectItem key={valor} value={valor}>
                  {rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1 sm:col-span-6">
          <FieldLabel htmlFor="lead-interesse">Interesse</FieldLabel>
          <Textarea
            id="lead-interesse"
            value={form.interesse}
            rows={2}
            maxLength={2000}
            onChange={(e) => muda("interesse", e.target.value)}
          />
        </div>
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
