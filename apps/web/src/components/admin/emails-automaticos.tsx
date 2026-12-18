"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, Loader2, Send } from "lucide-react";
import {
  CENTRAL_EMAIL_TIPOS,
  CENTRAL_EMAIL_TIPO_LABEL,
  METAS_ITENS,
  METAS_ITENS_EQUIPE,
  METAS_ITEM_LABEL,
  type MetasItem,
  RESUMO_EMAIL_TIPOS,
  RESUMO_EMAIL_TIPO_LABEL,
  RESUMO_ITENS,
  RESUMO_ITEM_LABEL,
  RESUMO_PERIODICIDADE_LABEL,
  RESUMO_DESTINO_LABEL,
  RESUMO_PUBLICO_LABEL,
  RESUMO_PUBLICOS,
  type ResumoEmailConfig,
  type ResumoEmailEstado,
  type ResumoEmailPrevia,
  type ResumoEmailTipo,
  type ResumoItem,
  type ResumoPeriodicidade,
  type ResumoPublico,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FilterMultiSelect } from "@/components/crud/filter-multi-select";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { ResumoEmailHistorico } from "@/components/admin/resumo-email-historico";
import { useListaLocal } from "@/hooks/use-lista-local";

/**
 * Administração > E-mail, Envios automáticos (docs/planos/2026-12-03-resumo-por-email.md).
 *
 * Envio automático do resumo comercial: o vendedor recebe a carteira dele; o
 * supervisor, o gerente e a diretoria, a equipe. Aqui ficam os parâmetros
 * (públicos, periodicidade, itens), a prévia, o teste e o histórico.
 */

const DIAS_SEMANA = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta"];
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

type MetasPerfil = ResumoEmailConfig["metas"]["perfis"]["vendedor"];

/** E-mail de metas de um tipo de perfil: recebe ou não, e quais partes (17/12/2026). */
function MetasPerfilEditor({
  titulo,
  pessoas,
  equipe,
  perfil,
  podeEditar,
  onChange,
}: {
  titulo: string;
  pessoas: number;
  /** Vê a equipe: as tabelas por vendedor fazem sentido. */
  equipe: boolean;
  perfil: MetasPerfil;
  podeEditar: boolean;
  onChange: (p: MetasPerfil) => void;
}) {
  const itens = METAS_ITENS.filter((i) => equipe || !METAS_ITENS_EQUIPE.includes(i));
  const alternar = (i: MetasItem, sim: boolean) =>
    onChange({
      ...perfil,
      itens: METAS_ITENS.filter((x) => (x === i ? sim : perfil.itens.includes(x))),
    });
  return (
    <Card>
      <CardHeader className="pb-2">
        <label className="flex items-center justify-between gap-4">
          <span>
            <CardTitle className="text-base">{titulo}</CardTitle>
            <span className="text-sm text-muted-foreground">
              {pessoas} {pessoas === 1 ? "pessoa" : "pessoas"}
            </span>
          </span>
          <Switch
            checked={perfil.ativo}
            disabled={!podeEditar}
            onCheckedChange={(v) => onChange({ ...perfil, ativo: v })}
          />
        </label>
      </CardHeader>
      <CardContent className="space-y-2">
        <FieldLabel>Itens do e-mail</FieldLabel>
        <div className="grid gap-2 sm:grid-cols-2">
          {itens.map((i) => (
            <label key={i} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={perfil.itens.includes(i)}
                disabled={!podeEditar || !perfil.ativo}
                onCheckedChange={(v) => alternar(i, v === true)}
              />
              {METAS_ITEM_LABEL[i]}
            </label>
          ))}
        </div>
        {perfil.ativo && !itens.some((i) => perfil.itens.includes(i)) && (
          <p className="text-xs text-destructive">Marque ao menos um item, senão o e-mail sai vazio.</p>
        )}
      </CardContent>
    </Card>
  );
}

function EnvioEditor({
  titulo,
  descricao,
  publicos,
  envio,
  onChange,
}: {
  titulo: string;
  descricao: string;
  /** Quem recebe este resumo: uma caixa por público. */
  publicos: React.ReactNode;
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
        {publicos}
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
            ? "Cobre do último dia útil até ontem (na segunda, de sexta a domingo); metas do mês."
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

/** A escolha dos usuários que recebem um e-mail, com o endereço de cada um. */
function QuemRecebe({
  rotulo = "Quem recebe",
  usuarios,
  ids,
  onChange,
  podeEditar,
  ligado,
}: {
  rotulo?: string;
  usuarios: ResumoEmailEstado["usuarios"];
  ids: string[];
  onChange: (ids: string[]) => void;
  podeEditar: boolean;
  /** Ligado e sem ninguém escolhido: o aviso vira alerta. */
  ligado: boolean;
}) {
  const escolhidos = usuarios.filter((u) => ids.includes(u.usuarioId));
  return (
    <div className="space-y-1">
      <FieldLabel>{rotulo}</FieldLabel>
      {podeEditar && (
        <FilterMultiSelect
          value={escolhidos.map((u) => u.usuarioId)}
          onChange={onChange}
          options={usuarios.map((u) => ({
            value: u.usuarioId,
            label: u.nome,
            searchText: u.email ?? "",
          }))}
          placeholder="Nenhum usuário"
          searchPlaceholder="Buscar usuário..."
          emptyMessage="Nenhum usuário encontrado."
        />
      )}
      {escolhidos.length ? (
        <ul className="space-y-0.5 pt-1 text-sm">
          {escolhidos.map((u) => (
            <li key={u.usuarioId}>
              {u.nome}{" "}
              {u.email ? (
                <span className="text-muted-foreground">· {u.email}</span>
              ) : (
                <span className="text-destructive">· sem e-mail</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <FieldDescription className={ligado ? "text-destructive" : undefined}>
          Escolha ao menos um usuário: sem isso, nada é enviado.
        </FieldDescription>
      )}
    </div>
  );
}

/** Uma aba por e-mail; o ponto mostra, sem abrir, quais estão ligados. */
const ABAS_CONFIG: { valor: string; rotulo: string; ligado: (c: ResumoEmailConfig) => boolean }[] = [
  { valor: "resumo", rotulo: "Resumo comercial", ligado: (c) => c.ativo },
  { valor: "aniversario", rotulo: "Aniversário", ligado: (c) => c.aniversario.ativo },
  { valor: "metas", rotulo: "Metas", ligado: (c) => c.metas.ativo },
  { valor: "central", rotulo: "Central de Notas", ligado: (c) => c.central.ativo || c.central.mensal || c.central.canceladas.ativo },
  { valor: "fretes", rotulo: "Fretes", ligado: (c) => c.fretes.ativo },
];

export function EmailsAutomaticos() {
  const queryClient = useQueryClient();
  const podeEditar = useAuthStore((s) => s.hasPermission("resumo-email", "editar"));
  const estado = useQuery({
    queryKey: ["resumo-email"],
    queryFn: () => apiFetch<ResumoEmailEstado>("/resumo-email"),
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
  const [tipo, setTipo] = useState<ResumoEmailTipo>("resumo");
  const [escolhido, setEscolhido] = useState("");
  const [aba, setAba] = useState("resumo");
  const [previa, setPrevia] = useState<ResumoEmailPrevia | null>(null);
  // Central de Notas e fretes: os escolhidos, entre os usuários ativos da empresa.
  const escolhidosDe = (ids?: string[]) =>
    (estado.data?.usuarios ?? []).filter((u) => ids?.includes(u.usuarioId));
  // Aniversário: todo usuário ativo com a data; resumo e metas: quem recebe o resumo.
  const pessoasDoTipo = (t: ResumoEmailTipo): ResumoEmailEstado["usuarios"] => {
    const doc = CENTRAL_EMAIL_TIPOS.find((d) => t === `central_${d}`);
    if (doc) return escolhidosDe(cfg?.central.porTipo[doc]);
    if (t === "central_mensal") return escolhidosDe(cfg?.central.usuarioIds);
    if (t === "central_cancelada") return escolhidosDe(cfg?.central.canceladas.usuarioIds);
    if (t === "fretes") return escolhidosDe(cfg?.fretes.usuarioIds);
    if (t === "aniversario") return estado.data?.aniversario ?? [];
    return (estado.data?.destinatarios ?? []).filter(
      (d) => t === "resumo" || (cfg?.metas.perfis[d.publico].ativo ?? false),
    );
  };
  const pessoa = pessoasDoTipo(tipo).find((d) => `${d.publico}:${d.usuarioId}` === escolhido);
  const verPrevia = useMutation({
    mutationFn: () =>
      apiFetch<ResumoEmailPrevia>("/resumo-email/previa", {
        query: { usuarioId: pessoa!.usuarioId, publico: pessoa!.publico, tipo },
      }),
    onSuccess: setPrevia,
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível montar a prévia."),
  });
  const teste = useMutation({
    mutationFn: () =>
      apiFetch<{ enviadoPara: string }>("/resumo-email/teste", {
        method: "POST",
        body: { usuarioId: pessoa!.usuarioId, publico: pessoa!.publico, tipo },
      }),
    onSuccess: (r) => {
      toast.success(`Teste enviado para ${r.enviadoPara}.`);
      void queryClient.invalidateQueries({ queryKey: ["resumo-email", "envios"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "O teste não foi enviado."),
  });

  const destinatarios = useListaLocal(estado.data?.destinatarios, {
    tela: "resumo-email-destinatarios",
    ordenacao: {
      nome: (d) => d.nome,
      publico: (d) => RESUMO_PUBLICO_LABEL[d.publico],
      email: (d) => d.email,
    },
    ordemInicial: { sortBy: "nome", sortOrder: "asc" },
  });
  const colunasDestinatarios: ColumnDef<ResumoEmailEstado["destinatarios"][number]>[] = [
    { header: "Nome", sortKey: "nome", className: "font-medium", cell: (d) => d.nome },
    {
      header: "Recebe como",
      sortKey: "publico",
      cell: (d) => (
        <>
          {RESUMO_PUBLICO_LABEL[d.publico]}
          {cfg && !cfg.publicos[d.publico] && (
            <span className="text-xs text-muted-foreground"> (desligado)</span>
          )}
        </>
      ),
    },
    {
      header: "E-mail",
      sortKey: "email",
      cell: (d) => d.email ?? <span className="text-destructive">sem e-mail</span>,
    },
  ];

  if (estado.isLoading || !cfg)
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  const e = estado.data!;
  const caixasDePublico = (publicos: ResumoPublico[]) => (
    <div className="space-y-2">
      <FieldLabel>Quem recebe</FieldLabel>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {publicos.map((p) => {
          const n = e.destinatarios.filter((d) => d.publico === p).length;
          return (
            <label key={p} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={cfg.publicos[p]}
                disabled={!podeEditar}
                onCheckedChange={(v) => muda({ publicos: { ...cfg.publicos, [p]: v === true } })}
              />
              {RESUMO_PUBLICO_LABEL[p]}
              <span className="text-muted-foreground">
                ({n} {n === 1 ? "pessoa" : "pessoas"})
              </span>
            </label>
          );
        })}
      </div>
      {!publicos.some((p) => cfg.publicos[p]) && (
        <FieldDescription className={cfg.ativo ? "text-destructive" : undefined}>
          Ninguém marcado: este resumo não é enviado.
        </FieldDescription>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {!e.smtpConfigurado && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="p-4 text-sm">
            O envio de e-mails da empresa está desligado ou sem SMTP: nada será enviado. Ligue e
            configure na aba{" "}
            <Link className="font-medium underline" href="/admin/email?aba=configuracao">
              Configuração
            </Link>
            .
          </CardContent>
        </Card>
      )}

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          {ABAS_CONFIG.map((a) => (
            <TabsTrigger key={a.valor} value={a.valor}>
              {a.rotulo}
              {a.ligado(cfg) && (
                <span className="size-1.5 rounded-full bg-success" title="Ligado">
                  <span className="sr-only">(ligado)</span>
                </span>
              )}
            </TabsTrigger>
          ))}
          <TabsTrigger value="previa">Destinatários e prévia</TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
        </TabsList>

        <TabsContent value="resumo" className="space-y-4">
          <Card>
            <CardContent className="space-y-4 p-4">
              <label className="flex items-center justify-between gap-4">
                <span>
                  <span className="font-medium">Envio automático do resumo comercial</span>
                  <FieldDescription>
                    Desligado, ninguém recebe o resumo. Aniversário, metas, Central de Notas e
                    fretes ligam à parte, cada um na sua aba.
                  </FieldDescription>
                </span>
                <Switch
                  checked={cfg.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ ativo: v })}
                />
              </label>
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
              </div>
              <p className="text-xs text-muted-foreground">
                Só sai em dia útil e no horário de atendimento da empresa (Administração &gt;
                Empresas); hora marcada fora dele é ajustada. O semanal e o mensal que caem em fim
                de semana ou feriado vão no dia útil seguinte. Nada é enviado retroativo: ligado ou
                alterado depois da hora do dia, vale a partir do próximo envio.
              </p>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <EnvioEditor
              titulo="Vendedor"
              descricao={`A carteira de cada vendedor. Próximo envio: ${quando(e.proximos.vendedor)}.`}
              publicos={caixasDePublico(["vendedor"])}
              envio={cfg.vendedor}
              onChange={(v) => muda({ vendedor: v })}
            />
            {(["supervisor", "gerente", "diretoria"] as const).map((p) => (
              <EnvioEditor
                key={p}
                titulo={RESUMO_PUBLICO_LABEL[p]}
                descricao={`${
                  p === "diretoria" ? "A empresa inteira" : "A equipe"
                }: uma linha por vendedor e o total. Próximo envio: ${quando(e.proximos[p])}.`}
                publicos={caixasDePublico([p])}
                envio={cfg[p]}
                onChange={(v) => muda({ [p]: v })}
              />
            ))}
          </div>
        </TabsContent>

        <TabsContent value="aniversario">
          <Card>
            <CardHeader className="pb-2">
              <label className="flex items-center justify-between gap-4">
                <span>
                  <CardTitle className="text-base">Aniversário</CardTitle>
                  <span className="text-sm text-muted-foreground">
                    Feliz aniversário a todo usuário ativo com a data de nascimento, na manhã do
                    dia. A data vem do cadastro de Vendedores; sem ela, a do usuário.
                  </span>
                </span>
                <Switch
                  checked={cfg.aniversario.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ aniversario: { ...cfg.aniversario, ativo: v } })}
                />
              </label>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <FieldLabel>Hora do envio</FieldLabel>
                <Input
                  type="time"
                  value={cfg.aniversario.hora}
                  disabled={!podeEditar}
                  onChange={(ev) =>
                    muda({ aniversario: { ...cfg.aniversario, hora: ev.target.value } })
                  }
                  className="w-32"
                />
              </div>
              <div className="space-y-1">
                <FieldLabel>Mensagem</FieldLabel>
                <Textarea
                  rows={4}
                  maxLength={1000}
                  value={cfg.aniversario.mensagem}
                  disabled={!podeEditar}
                  placeholder="Vazio usa a mensagem padrão, em nome da empresa."
                  onChange={(ev) =>
                    muda({ aniversario: { ...cfg.aniversario, mensagem: ev.target.value } })
                  }
                />
                <FieldDescription>
                  {"{nome}"} vira o primeiro nome de quem recebe. Linha em branco separa
                  parágrafos.
                </FieldDescription>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold">Próximos aniversários</p>
                {e.aniversariantes.length ? (
                  <ul className="space-y-0.5 text-sm">
                    {e.aniversariantes.map((a) => (
                      <li key={a.usuarioId} className="flex gap-3">
                        <span className="w-12 tabular-nums text-muted-foreground">{a.dia}</span>
                        {a.nome}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nenhum usuário ativo tem a data de nascimento informada.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="metas">
          <Card>
            <CardHeader className="pb-2">
              <label className="flex items-center justify-between gap-4">
                <span>
                  <CardTitle className="text-base">Acompanhamento de metas</CardTitle>
                  <span className="text-sm text-muted-foreground">
                    O vendedor recebe a meta dele; supervisor e gerente, a equipe (total e cada
                    vendedor); a diretoria, a empresa. Cada perfil escolhe se recebe e o quê, abaixo.
                    Próximo envio: {cfg.metas.ativo ? quando(e.proximos.metas) : "desligado"}.
                  </span>
                </span>
                <Switch
                  checked={cfg.metas.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ metas: { ...cfg.metas, ativo: v } })}
                />
              </label>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-4">
                <div className="space-y-1">
                  <FieldLabel>Hora do envio</FieldLabel>
                  <Input
                    type="time"
                    value={cfg.metas.hora}
                    disabled={!podeEditar}
                    onChange={(ev) => muda({ metas: { ...cfg.metas, hora: ev.target.value } })}
                    className="w-32"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel>Dia do meio do mês</FieldLabel>
                  <Input
                    type="number"
                    min={1}
                    max={28}
                    value={cfg.metas.diaMeio}
                    disabled={!podeEditar}
                    onChange={(ev) =>
                      muda({
                        metas: {
                          ...cfg.metas,
                          diaMeio: Math.min(28, Math.max(1, Number(ev.target.value) || 15)),
                        },
                      })
                    }
                    className="w-24"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel>Últimos dias úteis</FieldLabel>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={cfg.metas.diasFinais}
                    disabled={!podeEditar}
                    onChange={(ev) =>
                      muda({
                        metas: {
                          ...cfg.metas,
                          diasFinais: Math.min(10, Math.max(1, Number(ev.target.value) || 5)),
                        },
                      })
                    }
                    className="w-24"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Vai toda semana, no primeiro dia útil (a partir da segunda semana do mês), no dia{" "}
                {cfg.metas.diaMeio} (ou no dia útil seguinte, se cair em fim de semana
                ou feriado) e todo dia nos {cfg.metas.diasFinais} últimos dias úteis do mês:
                realizado × meta, quanto falta e quanto vender por dia útil para fechar.
                Só sai no horário de atendimento da empresa.
              </p>
            </CardContent>
          </Card>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {RESUMO_PUBLICOS.map((p) => (
              <MetasPerfilEditor
                key={p}
                titulo={RESUMO_PUBLICO_LABEL[p]}
                pessoas={e.destinatarios.filter((d) => d.publico === p).length}
                equipe={p !== "vendedor"}
                perfil={cfg.metas.perfis[p]}
                podeEditar={podeEditar}
                onChange={(v) =>
                  muda({ metas: { ...cfg.metas, perfis: { ...cfg.metas.perfis, [p]: v } } })
                }
              />
            ))}
          </div>
        </TabsContent>

        <TabsContent value="central">
          <Card>
            <CardHeader className="pb-2">
              <label className="flex items-center justify-between gap-4">
                <span>
                  <CardTitle className="text-base">Documentos recebidos</CardTitle>
                  <span className="text-sm text-muted-foreground">
                    Um e-mail para cada tipo (NF-e, CT-e e NFS-e) com o que foi recebido desde o
                    último dia útil: número, série, valor e chave, com o impresso e o XML anexados.
                    Próximo envio:{" "}
                    {cfg.central.ativo ? quando(e.proximos.central) : "desligado"}.
                  </span>
                </span>
                <Switch
                  checked={cfg.central.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ central: { ...cfg.central, ativo: v } })}
                />
              </label>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <FieldLabel>Hora do envio</FieldLabel>
                <Input
                  type="time"
                  value={cfg.central.hora}
                  disabled={!podeEditar}
                  onChange={(ev) => muda({ central: { ...cfg.central, hora: ev.target.value } })}
                  className="w-32"
                />
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                {CENTRAL_EMAIL_TIPOS.map((t) => (
                  <QuemRecebe
                    key={t}
                    rotulo={`Quem recebe ${CENTRAL_EMAIL_TIPO_LABEL[t]}`}
                    usuarios={e.usuarios}
                    ids={cfg.central.porTipo[t]}
                    onChange={(ids) =>
                      muda({
                        central: {
                          ...cfg.central,
                          porTipo: { ...cfg.central.porTipo, [t]: ids },
                        },
                      })
                    }
                    podeEditar={podeEditar}
                    ligado={cfg.central.ativo}
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Vai só em dia útil, no horário de atendimento da empresa. O primeiro dia útil depois
                do fim de semana ou de um feriado traz o recebido desde o último dia útil. Tipo sem
                documento não gera e-mail. Os anexos trazem os dados completos das notas: escolha só
                quem pode vê-los.
              </p>
              <label className="flex items-center justify-between gap-4 border-t pt-4">
                <span>
                  <span className="text-sm font-medium">Mês anterior sem lançamento</span>
                  <span className="block text-sm text-muted-foreground">
                    No primeiro dia útil do mês, a lista dos documentos emitidos no mês anterior que
                    ainda não foram lançados no ERP e quantos restam de meses anteriores. Próximo envio:{" "}
                    {cfg.central.mensal ? quando(e.proximos.centralMensal) : "desligado"}.
                  </span>
                </span>
                <Switch
                  checked={cfg.central.mensal}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ central: { ...cfg.central, mensal: v } })}
                />
              </label>
              <QuemRecebe
                rotulo="Quem recebe o mensal"
                usuarios={e.usuarios}
                ids={cfg.central.usuarioIds}
                onChange={(ids) => muda({ central: { ...cfg.central, usuarioIds: ids } })}
                podeEditar={podeEditar}
                ligado={cfg.central.mensal}
              />
              <label className="flex items-center justify-between gap-4 border-t pt-4">
                <span>
                  <span className="text-sm font-medium">Canceladas já enviadas ao ERP</span>
                  <span className="block text-sm text-muted-foreground">
                    Quando a SEFAZ cancela um documento que já foi ao ERP, avisa no sino e por e-mail.
                    Enquanto ele estiver classificado, o e-mail se repete a cada dia útil, até o
                    estorno ou a exclusão no ERP. Próximo lembrete:{" "}
                    {cfg.central.canceladas.ativo ? quando(e.proximos.centralCanceladas) : "desligado"}.
                  </span>
                </span>
                <Switch
                  checked={cfg.central.canceladas.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) =>
                    muda({
                      central: {
                        ...cfg.central,
                        canceladas: { ...cfg.central.canceladas, ativo: v },
                      },
                    })
                  }
                />
              </label>
              <QuemRecebe
                rotulo="Quem é avisado das canceladas"
                usuarios={e.usuarios}
                ids={cfg.central.canceladas.usuarioIds}
                onChange={(ids) =>
                  muda({
                    central: {
                      ...cfg.central,
                      canceladas: { ...cfg.central.canceladas, usuarioIds: ids },
                    },
                  })
                }
                podeEditar={podeEditar}
                ligado={cfg.central.canceladas.ativo}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="fretes">
          <Card>
            <CardHeader className="pb-2">
              <label className="flex items-center justify-between gap-4">
                <span>
                  <CardTitle className="text-base">Fretes em atraso e com ocorrência</CardTitle>
                  <span className="text-sm text-muted-foreground">
                    Por transportadora: cliente, coleta, CT-e e as NF-e transportadas que passaram do
                    prazo ou tiveram ocorrência. Próximo envio:{" "}
                    {cfg.fretes.ativo ? quando(e.proximos.fretes) : "desligado"}.
                  </span>
                </span>
                <Switch
                  checked={cfg.fretes.ativo}
                  disabled={!podeEditar}
                  onCheckedChange={(v) => muda({ fretes: { ...cfg.fretes, ativo: v } })}
                />
              </label>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <FieldLabel>Hora do envio</FieldLabel>
                <Input
                  type="time"
                  value={cfg.fretes.hora}
                  disabled={!podeEditar}
                  onChange={(ev) => muda({ fretes: { ...cfg.fretes, hora: ev.target.value } })}
                  className="w-32"
                />
              </div>
              <QuemRecebe
                usuarios={e.usuarios}
                ids={cfg.fretes.usuarioIds}
                onChange={(ids) => muda({ fretes: { ...cfg.fretes, usuarioIds: ids } })}
                podeEditar={podeEditar}
                ligado={cfg.fretes.ativo}
              />
              <p className="text-xs text-muted-foreground">
                Vai em dia útil, no horário de atendimento da empresa, e a nota volta a cada dia até
                ser entregue. Dia sem pendência não gera e-mail. Precisa do rastreio de entregas
                ligado e do prazo da transportadora (do cadastro ou do histórico). Traz os clientes
                de todas as carteiras, sem o nome quando é pessoa física: escolha só quem pode
                vê-los.
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="previa" className="space-y-4">
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <FieldLabel>E-mail</FieldLabel>
                  <Select
                    value={tipo}
                    onValueChange={(v) => {
                      setTipo(v as ResumoEmailTipo);
                      setPrevia(null);
                      // Cada e-mail tem a sua lista: quem não está nela sai da escolha.
                      if (
                        !pessoasDoTipo(v as ResumoEmailTipo).some(
                          (d) => `${d.publico}:${d.usuarioId}` === escolhido,
                        )
                      )
                        setEscolhido("");
                    }}
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RESUMO_EMAIL_TIPOS.filter((t) => t !== "central").map((t) => (
                        <SelectItem key={t} value={t}>
                          {RESUMO_EMAIL_TIPO_LABEL[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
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
                      {pessoasDoTipo(tipo).map((d) => (
                        <SelectItem
                          key={`${d.publico}:${d.usuarioId}`}
                          value={`${d.publico}:${d.usuarioId}`}
                        >
                          {d.nome} · {RESUMO_DESTINO_LABEL[d.publico]}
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
                O teste vai para o seu e-mail, com o e-mail da pessoa escolhida. O destino de cada
                pessoa é o e-mail do cadastro de vendedor; vazio, o e-mail do usuário. Os da
                Central de Notas e de fretes vão para o e-mail do usuário.
              </p>
              {previa && (
                <div className="space-y-2">
                  <p className="text-sm">
                    <span className="text-muted-foreground">Assunto:</span> {previa.assunto}
                    <span className="text-muted-foreground"> · Para: </span>
                    {previa.destino ?? <span className="text-destructive">sem e-mail</span>}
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

          <section className="space-y-2">
            <p className="text-sm font-semibold">Quem recebe</p>
            <EntityTable
              columns={colunasDestinatarios}
              rows={destinatarios.rows}
              rowKey={(d) => `${d.publico}:${d.usuarioId}`}
              emptyMessage="Ninguém recebe o resumo com a configuração atual."
              storageKey="resumo-email-destinatarios"
              {...destinatarios.tabela}
            />
          </section>
        </TabsContent>

        <TabsContent value="historico">
          <ResumoEmailHistorico podeExcluir={podeEditar} />
        </TabsContent>

        {/* A configuração é uma só: a alteração de uma aba espera nas outras até salvar. */}
        {podeEditar && (rascunho || ABAS_CONFIG.some((a) => a.valor === aba)) && (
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
      </Tabs>
    </div>
  );
}
