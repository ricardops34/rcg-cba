"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { resolverZod } from "@/lib/resolver-zod";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  atividadeCreateSchema,
  atividadeUpdateSchema,
  type Atividade,
  type AtividadeCreate,
  type AtividadeUpdate,
  type Oportunidade,
  type TipoAtividade,
} from "@plataforma/contracts";
import { useResourceMutations } from "@/hooks/use-resource";
import { apiFetch, ApiError } from "@/lib/api-client";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Flag } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { ClienteCombobox } from "@/components/crud/cliente-combobox";
import { ArrowLeft } from "lucide-react";
import { confirmar } from "@/components/ui/confirmar";

const LIST_ROUTE = "/crm/atividades";

const TIPOS: { value: TipoAtividade; label: string }[] = [
  { value: "ligacao", label: "Ligação" },
  { value: "reuniao", label: "Reunião" },
  { value: "email", label: "E-mail" },
  { value: "visita", label: "Visita" },
  { value: "tarefa", label: "Tarefa" },
  { value: "retorno_whatsapp", label: "Retorno WhatsApp" },
];

const dateToInput = (v: unknown) => {
  if (!v) return "";
  const d = new Date(v as string);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};
const inputToDate = (v: unknown) => (v === "" || v == null ? null : new Date(`${v}T00:00:00`));

export function AtividadeForm({
  atividade,
  dataVencimentoInicial,
}: {
  atividade?: Atividade;
  dataVencimentoInicial?: Date;
}) {
  const router = useRouter();
  const { create, update } = useResourceMutations<AtividadeCreate, AtividadeUpdate>("atividades");

  const vendedoresEscopoQuery = useVendedoresEscopo();
  const opcoesVendedor = vendedoresEscopoQuery.data?.data ?? [];

  const schema = atividade ? atividadeUpdateSchema : atividadeCreateSchema;
  const empty: AtividadeCreate = {
    clienteId: null,
    oportunidadeId: null,
    vendedorId: "",
    tipo: "tarefa",
    titulo: "",
    descricao: "",
    dataVencimento: dataVencimentoInicial ?? null,
    concluida: false,
    dataConclusao: null,
    ativo: true,
    importante: false,
  };
  const form = useForm<AtividadeCreate>({
    resolver: resolverZod(schema as typeof atividadeCreateSchema),
    defaultValues: atividade
      ? {
          clienteId: atividade.clienteId,
          oportunidadeId: atividade.oportunidadeId,
          vendedorId: atividade.vendedorId,
          tipo: atividade.tipo,
          titulo: atividade.titulo,
          descricao: atividade.descricao ?? "",
          dataVencimento: atividade.dataVencimento ? new Date(atividade.dataVencimento) : null,
          concluida: atividade.concluida,
          dataConclusao: atividade.dataConclusao ? new Date(atividade.dataConclusao) : null,
          ativo: atividade.ativo,
          importante: atividade.importante ?? false,
        }
      : empty,
  });

  const vendedorId = form.watch("vendedorId");
  const concluida = form.watch("concluida");

  // Ao criar (não editar), pré-seleciona o próprio vendedor do usuário
  // logado, se houver vínculo — só na primeira carga.
  const [vendedorPadraoAplicado, setVendedorPadraoAplicado] = useState(false);
  const meuVendedorId = vendedoresEscopoQuery.data?.meuVendedorId;
  useEffect(() => {
    if (!atividade && !vendedorPadraoAplicado && meuVendedorId) {
      form.setValue("vendedorId", meuVendedorId);
      setVendedorPadraoAplicado(true);
    }
  }, [atividade, vendedorPadraoAplicado, meuVendedorId, form]);

  // Oportunidades do vendedor escolhido — só as ativas, pra não linkar numa
  // oportunidade já ganha/perdida por engano.
  const oportunidadesQuery = useQuery({
    queryKey: ["oportunidades", "select", vendedorId],
    queryFn: () =>
      apiFetch<{ data: Oportunidade[] }>("/oportunidades", {
        query: { vendedorId, pageSize: 100, ativo: true },
      }),
    enabled: !!vendedorId,
  });
  const opcoesOportunidade = oportunidadesQuery.data?.data ?? [];

  const onSubmit = async (values: AtividadeCreate) => {
    try {
      if (values.dataVencimento && !values.concluida) {
        const feriados = await apiFetch<{ data: string; descricao: string }[]>("/atividades/feriados");
        const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Campo_Grande", year: "numeric", month: "2-digit", day: "2-digit" }).format(values.dataVencimento);
        const feriado = feriados.find((f) => f.data.slice(0, 10) === dia);
        const semana = new Date(`${dia}T00:00:00Z`).getUTCDay();
        if (feriado || semana === 0 || semana === 6) {
          if (!(await confirmar({ titulo: `${feriado ? `Feriado: ${feriado.descricao}` : "Fim de semana"}. Deseja manter o compromisso nesta data?` }))) return;
          values = { ...values, manterDiaNaoUtil: true };
        }
      }
      if (atividade) {
        await update.mutateAsync({ id: atividade.id, input: values });
        toast.success("Atividade atualizada");
      } else {
        await create.mutateAsync(values);
        toast.success("Atividade cadastrada");
      }
      router.push(LIST_ROUTE);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao salvar atividade");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button aria-label="Voltar" variant="ghost" size="icon" onClick={() => router.push(LIST_ROUTE)}>
          <ArrowLeft className="size-4" />
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">
          {atividade ? "Editar atividade" : "Nova atividade"}
        </h1>
      </div>

      <Card>
        <form data-tour="atividade-form" id="atividade-form" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <CardContent>
            <FieldGroup>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field className="sm:col-span-2" data-invalid={!!form.formState.errors.titulo}>
                  <FieldLabel htmlFor="titulo">Título</FieldLabel>
                  <Input id="titulo" {...form.register("titulo")} />
                  <FieldError errors={[form.formState.errors.titulo]} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="tipo">Tipo</FieldLabel>
                  <Select
                    value={form.watch("tipo")}
                    onValueChange={(v) => form.setValue("tipo", v as TipoAtividade)}
                  >
                    <SelectTrigger id="tipo" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIPOS.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field data-invalid={!!form.formState.errors.vendedorId}>
                  <FieldLabel htmlFor="vendedorId">Vendedor</FieldLabel>
                  <Select
                    value={vendedorId || undefined}
                    onValueChange={(v) => {
                      form.setValue("vendedorId", v);
                      form.setValue("oportunidadeId", null);
                    }}
                  >
                    <SelectTrigger id="vendedorId" className="w-full">
                      <SelectValue placeholder="Selecione o vendedor" />
                    </SelectTrigger>
                    <SelectContent>
                      {opcoesVendedor.map((v) => (
                        <SelectItem key={v.id} value={v.id}>
                          {v.nomeReduzido || v.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError errors={[form.formState.errors.vendedorId]} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="clienteId">Cliente</FieldLabel>
                  <ClienteCombobox
                    value={form.watch("clienteId") ?? null}
                    onChange={(id) => form.setValue("clienteId", id)}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="oportunidadeId">Oportunidade</FieldLabel>
                <Select
                  value={form.watch("oportunidadeId") ?? "none"}
                  onValueChange={(v) => form.setValue("oportunidadeId", v === "none" ? null : v)}
                  disabled={!vendedorId}
                >
                  <SelectTrigger id="oportunidadeId" className="w-full">
                    <SelectValue placeholder={vendedorId ? "Sem oportunidade" : "Escolha um vendedor primeiro"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem oportunidade</SelectItem>
                    {opcoesOportunidade.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.titulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="descricao">Descrição</FieldLabel>
                <Textarea id="descricao" rows={3} {...form.register("descricao")} />
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="dataVencimento">Vencimento</FieldLabel>
                  <Input
                    id="dataVencimento"
                    type="date"
                    defaultValue={dateToInput(form.getValues("dataVencimento"))}
                    onChange={(e) => form.setValue("dataVencimento", inputToDate(e.target.value))}
                  />
                </Field>
                {atividade && concluida && (
                  <Field>
                    <FieldLabel htmlFor="dataConclusao">Concluída em</FieldLabel>
                    <Input
                      id="dataConclusao"
                      type="date"
                      defaultValue={dateToInput(form.getValues("dataConclusao"))}
                      onChange={(e) => form.setValue("dataConclusao", inputToDate(e.target.value))}
                    />
                  </Field>
                )}
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={concluida}
                    onCheckedChange={(v) => form.setValue("concluida", v === true)}
                  />
                  Concluída
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.watch("ativo")}
                    onCheckedChange={(v) => form.setValue("ativo", v === true)}
                  />
                  Ativa
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={form.watch("importante") ?? false}
                    onCheckedChange={(v) => form.setValue("importante", v === true)}
                  />
                  <Flag className="size-3.5 fill-red-500 text-red-500" />
                  Importante
                </label>
              </div>
            </FieldGroup>
          </CardContent>

          <CardFooter data-tour="form-acoes" className="flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => router.push(LIST_ROUTE)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {atividade ? "Salvar alterações" : "Cadastrar"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
