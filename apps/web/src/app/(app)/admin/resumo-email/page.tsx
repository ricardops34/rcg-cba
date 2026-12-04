"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, Loader2, Send } from "lucide-react";
import {
  RESUMO_ITENS,
  RESUMO_ITEM_LABEL,
  RESUMO_PERIODICIDADE_LABEL,
  RESUMO_PUBLICO_LABEL,
  type ResumoEmailConfig,
  type ResumoEmailEnvio,
  type ResumoEmailEstado,
  type ResumoEmailPrevia,
  type ResumoItem,
  type ResumoPeriodicidade,
  type ResumoPublico,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

/**
 * Administração > Resumo por e-mail (docs/planos/2026-12-03-resumo-por-email.md).
 *
 * Envio automático do resumo comercial: o vendedor recebe a carteira dele; o
 * supervisor, o gerente e a diretoria, a equipe. Aqui ficam os parâmetros
 * (públicos, periodicidade, itens), a prévia, o teste e o histórico.
 */

const DIAS_SEMANA = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
const STATUS: Record<ResumoEmailEnvio["status"], string> = {
  enviando: "Enviando",
  enviado: "Enviado",
  erro: "Erro",
  sem_email: "Sem e-mail",
  sem_smtp: "Sem SMTP",
};

const quando = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        weekday: "short",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function EnvioEditor({
  titulo,
  descricao,
  envio,
  onChange,
}: {
  titulo: string;
  descricao: string;
  envio: ResumoEmailConfig["vendedor"];
  onChange: (e: ResumoEmailConfig["vendedor"]) => void;
}) {
  const alternarItem = (i: ResumoItem, sim: boolean) =>
    onChange({
      ...envio,
      // Mantém a ordem do catálogo: é a ordem das seções no e-mail.
      itens: RESUMO_ITENS.filter((x) => (x === i ? sim : envio.itens.includes(x))),
    });
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
        <p className="text-sm text-muted-foreground">{descricao}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <FieldLabel>Periodicidade</FieldLabel>
            <Select
              value={envio.periodicidade}
              onValueChange={(v) =>
                onChange({ ...envio, periodicidade: v as ResumoPeriodicidade, dia: 1 })
              }
            >
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(RESUMO_PERIODICIDADE_LABEL) as ResumoPeriodicidade[]).map((p) => (
                  <SelectItem key={p} value={p}>
                    {RESUMO_PERIODICIDADE_LABEL[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {envio.periodicidade === "semanal" && (
            <div className="space-y-1">
              <FieldLabel>Dia da semana</FieldLabel>
              <Select
                value={String(envio.dia)}
                onValueChange={(v) => onChange({ ...envio, dia: Number(v) })}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIAS_SEMANA.map((d, i) => (
                    <SelectItem key={d} value={String(i + 1)}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {envio.periodicidade === "mensal" && (
            <div className="space-y-1">
              <FieldLabel>Dia do mês</FieldLabel>
              <Input
                type="number"
                min={1}
                max={28}
                value={envio.dia}
                onChange={(e) =>
                  onChange({
                    ...envio,
                    dia: Math.min(28, Math.max(1, Number(e.target.value) || 1)),
                  })
                }
                className="w-24"
              />
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {envio.periodicidade === "diaria"
            ? "Cobre o dia anterior; metas do mês até ontem."
            : envio.periodicidade === "semanal"
              ? "Cobre os 7 dias anteriores; metas do mês corrente."
              : "Cobre o mês anterior fechado (metas do mês anterior)."}
        </p>
        <div className="space-y-2">
          <FieldLabel>Itens do e-mail</FieldLabel>
          <div className="grid gap-2 sm:grid-cols-2">
            {RESUMO_ITENS.map((i) => (
              <label key={i} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={envio.itens.includes(i)}
                  onCheckedChange={(v) => alternarItem(i, v === true)}
                />
                {RESUMO_ITEM_LABEL[i]}
              </label>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function ResumoEmailPage() {
  const queryClient = useQueryClient();
  const podeEditar = useAuthStore((s) => s.hasPermission("resumo-email", "editar"));
  const estado = useQuery({
    queryKey: ["resumo-email"],
    queryFn: () => apiFetch<ResumoEmailEstado>("/resumo-email"),
  });
  const historico = useQuery({
    queryKey: ["resumo-email", "envios"],
    queryFn: () => apiFetch<ResumoEmailEnvio[]>("/resumo-email/envios"),
  });
  // Rascunho local: só vai para a API no "Salvar".
  const [rascunho, setRascunho] = useState<ResumoEmailConfig | null>(null);
  const cfg = rascunho ?? estado.data?.config ?? null;
  const muda = (c: Partial<ResumoEmailConfig>) => cfg && setRascunho({ ...cfg, ...c });

  const salvar = useMutation({
    mutationFn: () => apiFetch<ResumoEmailEstado>("/resumo-email", { method: "PUT", body: cfg }),
    onSuccess: (e) => {
      toast.success("Configuração salva.");
      queryClient.setQueryData(["resumo-email"], e);
      setRascunho(null);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Não foi possível salvar."),
  });

  // Prévia e teste: escolhe uma pessoa da lista.
  const [escolhido, setEscolhido] = useState("");
  const [previa, setPrevia] = useState<ResumoEmailPrevia | null>(null);
  const pessoa = estado.data?.destinatarios.find(
    (d) => `${d.publico}:${d.usuarioId}` === escolhido,
  );
  const verPrevia = useMutation({
    mutationFn: () =>
      apiFetch<ResumoEmailPrevia>("/resumo-email/previa", {
        query: { usuarioId: pessoa!.usuarioId, publico: pessoa!.publico },
      }),
    onSuccess: setPrevia,
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível montar a prévia."),
  });
  const teste = useMutation({
    mutationFn: () =>
      apiFetch<{ enviadoPara: string }>("/resumo-email/teste", {
        method: "POST",
        body: { usuarioId: pessoa!.usuarioId, publico: pessoa!.publico },
      }),
    onSuccess: (r) => {
      toast.success(`Teste enviado para ${r.enviadoPara}.`);
      void queryClient.invalidateQueries({ queryKey: ["resumo-email", "envios"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "O teste não foi enviado."),
  });

  if (estado.isLoading || !cfg)
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  const e = estado.data!;
  const contagem = (p: ResumoPublico) => e.destinatarios.filter((d) => d.publico === p);

  return (
    <div className="space-y-4">
      {!e.smtpConfigurado && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="p-4 text-sm">
            O envio de e-mails da empresa está desligado ou sem SMTP: nada será enviado. Ligue e
            configure em{" "}
            <Link className="font-medium underline" href="/admin/email">
              Administração &gt; E-mail
            </Link>
            .
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="config">
        <TabsList>
          <TabsTrigger value="config">Configuração</TabsTrigger>
          <TabsTrigger value="previa">Destinatários e prévia</TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
        </TabsList>

        <TabsContent value="config" className="space-y-4">
          <Card>
            <CardContent className="space-y-4 p-4">
              <label className="flex items-center justify-between gap-4">
                <span>
                  <span className="font-medium">Envio automático do resumo</span>
                  <FieldDescription>
                    Desligado, ninguém recebe — nem nos dias e hora marcados.
                  </FieldDescription>
                </span>
                <Switch
                  checked={cfg.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ ativo: v })}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(["vendedor", "supervisor", "gerente", "diretoria"] as ResumoPublico[]).map(
                  (p) => (
                    <label
                      key={p}
                      className="flex items-center justify-between gap-2 rounded-lg border p-3"
                    >
                      <span className="text-sm">
                        <span className="font-medium">{RESUMO_PUBLICO_LABEL[p]}</span>
                        <span className="block text-xs text-muted-foreground">
                          {p === "vendedor"
                            ? "a carteira dele"
                            : p === "diretoria"
                              ? "a empresa"
                              : "a equipe"}
                          {" · "}
                          {contagem(p).length} pessoa{contagem(p).length === 1 ? "" : "s"}
                        </span>
                      </span>
                      <Switch
                        checked={cfg.publicos[p]}
                        disabled={!podeEditar}
                        onCheckedChange={(v) => muda({ publicos: { ...cfg.publicos, [p]: v } })}
                      />
                    </label>
                  ),
                )}
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <div className="space-y-1">
                  <FieldLabel>Hora do envio</FieldLabel>
                  <Input
                    type="time"
                    value={cfg.hora}
                    disabled={!podeEditar}
                    onChange={(ev) => muda({ hora: ev.target.value })}
                    className="w-32"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel>Janela da cobertura (dias)</FieldLabel>
                  <Input
                    type="number"
                    min={7}
                    max={365}
                    value={cfg.coberturaDias}
                    disabled={!podeEditar}
                    onChange={(ev) =>
                      muda({
                        coberturaDias: Math.min(365, Math.max(7, Number(ev.target.value) || 30)),
                      })
                    }
                    className="w-32"
                  />
                </div>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <Switch
                    checked={cfg.soDiasUteis}
                    disabled={!podeEditar}
                    onCheckedChange={(v) => muda({ soDiasUteis: v })}
                  />
                  Diária só em dias úteis (pula fim de semana e feriado)
                </label>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <EnvioEditor
              titulo="Vendedor"
              descricao={`A carteira de cada vendedor. Próximo envio: ${quando(e.proximos.vendedor)}.`}
              envio={cfg.vendedor}
              onChange={(v) => muda({ vendedor: v })}
            />
            <EnvioEditor
              titulo="Supervisor, gerente e diretoria"
              descricao={`Uma linha por vendedor da equipe e o total. Próximo envio: ${quando(e.proximos.equipe)}.`}
              envio={cfg.equipe}
              onChange={(v) => muda({ equipe: v })}
            />
          </div>

          {podeEditar && (
            <div className="flex justify-end gap-2">
              {rascunho && (
                <Button variant="outline" onClick={() => setRascunho(null)}>
                  Descartar alterações
                </Button>
              )}
              <Button disabled={!rascunho || salvar.isPending} onClick={() => salvar.mutate()}>
                {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
                Salvar
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="previa" className="space-y-4">
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <FieldLabel>Pessoa</FieldLabel>
                  <Select
                    value={escolhido}
                    onValueChange={(v) => {
                      setEscolhido(v);
                      setPrevia(null);
                    }}
                  >
                    <SelectTrigger className="w-80">
                      <SelectValue placeholder="Escolha quem recebe" />
                    </SelectTrigger>
                    <SelectContent>
                      {e.destinatarios.map((d) => (
                        <SelectItem
                          key={`${d.publico}:${d.usuarioId}`}
                          value={`${d.publico}:${d.usuarioId}`}
                        >
                          {d.nome} · {RESUMO_PUBLICO_LABEL[d.publico]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  variant="outline"
                  disabled={!pessoa || verPrevia.isPending}
                  onClick={() => verPrevia.mutate()}
                >
                  {verPrevia.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                  Ver prévia
                </Button>
                {podeEditar && (
                  <Button disabled={!pessoa || teste.isPending} onClick={() => teste.mutate()}>
                    {teste.isPending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Send className="size-4" />
                    )}
                    Enviar teste para mim
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                O teste vai para o seu e-mail, com o resumo da pessoa escolhida. O destino de cada
                pessoa é o e-mail do cadastro de vendedor; vazio, o e-mail do usuário.
              </p>
              {previa && (
                <div className="space-y-2">
                  <p className="text-sm">
                    <span className="text-muted-foreground">Assunto:</span> {previa.assunto}
                    <span className="text-muted-foreground"> · Para: </span>
                    {previa.destino ?? <span className="text-red-600">sem e-mail</span>}
                  </p>
                  {/* Prévia isolada da página (sem scripts). */}
                  <iframe
                    title="Prévia do resumo"
                    srcDoc={previa.html}
                    sandbox=""
                    className="h-[70vh] w-full rounded border bg-white"
                  />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Quem recebe</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome</TableHead>
                    <TableHead>Recebe como</TableHead>
                    <TableHead>E-mail</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {e.destinatarios.map((d) => (
                    <TableRow key={`${d.publico}:${d.usuarioId}`}>
                      <TableCell>{d.nome}</TableCell>
                      <TableCell>
                        {RESUMO_PUBLICO_LABEL[d.publico]}
                        {!cfg.publicos[d.publico] && (
                          <span className="text-xs text-muted-foreground"> (desligado)</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {d.email ?? <span className="text-red-600">sem e-mail</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="historico">
          <Card>
            <CardContent className="p-4">
              {!historico.data?.length ? (
                <p className="text-sm text-muted-foreground">Nenhum envio ainda.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Quando</TableHead>
                      <TableHead>Pessoa</TableHead>
                      <TableHead>Como</TableHead>
                      <TableHead>Período</TableHead>
                      <TableHead>Para</TableHead>
                      <TableHead>Situação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historico.data.map((h) => (
                      <TableRow key={h.id}>
                        <TableCell className="whitespace-nowrap">{quando(h.createdAt)}</TableCell>
                        <TableCell>{h.usuarioNome ?? "—"}</TableCell>
                        <TableCell>{RESUMO_PUBLICO_LABEL[h.publico]}</TableCell>
                        <TableCell className="text-xs">{h.teste ? "Teste" : h.periodo}</TableCell>
                        <TableCell className="text-xs">{h.destino ?? "—"}</TableCell>
                        <TableCell>
                          <Badge variant={h.status === "enviado" ? "secondary" : "outline"}>
                            {STATUS[h.status]}
                          </Badge>
                          {h.erro && <p className="text-xs text-red-600">{h.erro}</p>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
