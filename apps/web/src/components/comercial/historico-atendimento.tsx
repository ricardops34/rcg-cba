"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MessageSquareText, NotebookPen } from "lucide-react";
import {
  CLASSIFICACAO_HISTORICO_LABEL,
  SMS_MENSAGEM_MAX,
  classificacaoHistoricoSchema,
  type Atividade,
  type ClassificacaoHistorico,
} from "@plataforma/contracts";
import { Badge } from "@/components/ui/badge";
import { FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuthStore } from "@/stores/auth-store";
import { useEnvioPorSms, useSmsDisponivel } from "@/components/comercial/segunda-via";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, apiFetch } from "@/lib/api-client";
import { TIPO_COR, TIPO_LABEL } from "@/components/crud/atividade-tipo";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Quantas atividades a aba mostra; o resto fica em CRM › Atividades. */
const LIMITE = 100;

const dataHora = (v: string | null | undefined) =>
  v
    ? new Date(v).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/**
 * Aba "Histórico de atendimento" da Posição do Cliente (pedido do usuário,
 * 01/10/2026): tudo o que foi feito pelo cliente — visitas, ligações,
 * propostas, 2ª via e cobrança enviadas por WhatsApp ou e-mail — mais recente
 * primeiro.
 *
 * É a mesma consulta de CRM › Atividades filtrada pelo cliente: o histórico
 * mora num lugar só (ver `registrar-atividade-documento.ts`), e a carteira de
 * quem consulta vale aqui como lá.
 */
/**
 * SMS livre ao cliente, para o celular do cadastro (a API não aceita outro).
 * O nome da empresa vai na frente; acima de 160 caracteres vira dois SMS.
 */
function EnviarSmsCliente({ clienteId }: { clienteId: string }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const { enviar, enviando } = useEnvioPorSms();

  const confirmar = async () => {
    const ok = await enviar(`/sms/cliente/${clienteId}`, { mensagem: texto.trim() }, null);
    if (ok) {
      setAberto(false);
      setTexto("");
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setAberto(true)}>
        <MessageSquareText className="size-4" />
        Enviar SMS
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enviar SMS ao cliente</DialogTitle>
            <DialogDescription>
              Vai para o celular do cadastro do cliente, com o nome da empresa na frente. A
              resposta dele aparece neste histórico.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={texto}
            maxLength={SMS_MENSAGEM_MAX}
            rows={4}
            placeholder="Ex.: Ola! Seu pedido saiu para entrega hoje."
            onChange={(e) => setTexto(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {texto.length}/{SMS_MENSAGEM_MAX} caracteres
            {texto.length > 140 ? " · acima de ~140 (com o nome da empresa) vira dois SMS" : ""}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button type="button" disabled={!texto.trim() || enviando} onClick={() => void confirmar()}>
              {enviando && <Loader2 className="size-4 animate-spin" />}
              Enviar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const OBSERVACAO_MAX = 1000;

/**
 * "Registrar atendimento" (2026-12-09): o vendedor escolhe o tipo
 * (Reclamação, Observação, Não atendimento, Outros) e escreve a observação.
 * Vira uma atividade concluída do tipo `historico`, com data, hora e quem
 * registrou — aparece nesta lista e em CRM › Atividades.
 */
function RegistrarHistorico({ clienteId }: { clienteId: string }) {
  const queryClient = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [classificacao, setClassificacao] = useState<ClassificacaoHistorico>("observacao");
  const [observacao, setObservacao] = useState("");

  const salvar = useMutation({
    mutationFn: () =>
      apiFetch<Atividade>("/atividades/historico", {
        method: "POST",
        body: { clienteId, classificacao, observacao: observacao.trim() },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["atividades"] });
      toast.success("Atendimento registrado");
      setAberto(false);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Erro ao registrar o atendimento"),
  });

  return (
    <>
      <Button
        type="button"
        size="sm"
        className="w-full gap-1.5 sm:w-auto"
        onClick={() => {
          setClassificacao("observacao");
          setObservacao("");
          setAberto(true);
        }}
      >
        <NotebookPen className="size-4" />
        Registrar atendimento
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => !salvar.isPending && setAberto(v)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Registrar atendimento</DialogTitle>
            <DialogDescription>
              Fica no histórico do cliente com a data, a hora e o seu nome.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (observacao.trim() && !salvar.isPending) salvar.mutate();
            }}
          >
            <div className="space-y-2">
              <FieldLabel>Tipo</FieldLabel>
              <Select
                value={classificacao}
                onValueChange={(v) => setClassificacao(v as ClassificacaoHistorico)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {classificacaoHistoricoSchema.options.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CLASSIFICACAO_HISTORICO_LABEL[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="historico-observacao">Observação</FieldLabel>
              <Textarea
                id="historico-observacao"
                value={observacao}
                maxLength={OBSERVACAO_MAX}
                rows={5}
                placeholder="O que aconteceu neste atendimento"
                onChange={(e) => setObservacao(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {observacao.length}/{OBSERVACAO_MAX} caracteres
              </p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAberto(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={!observacao.trim() || salvar.isPending}>
                {salvar.isPending && <Loader2 className="size-4 animate-spin" />}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function HistoricoAtendimento({ clienteId }: { clienteId: string }) {
  const smsLivre = useSmsDisponivel()?.mensagemLivre ?? false;
  const podeRegistrar = useAuthStore((s) => s.hasPermission)("atividades", "cadastrar");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["atividades", "cliente", clienteId, "historico"],
    queryFn: () =>
      apiFetch<{ data: Atividade[]; total: number }>("/atividades", {
        query: {
          clienteId,
          page: 1,
          pageSize: LIMITE,
          sortBy: "createdAt",
          sortOrder: "desc",
        },
      }),
  });

  const atividades = data?.data ?? [];

  return (
    <Card>
      <CardContent className="space-y-3">
        {(smsLivre || podeRegistrar) && (
          <div className="flex flex-wrap justify-end gap-2">
            {smsLivre && <EnviarSmsCliente clienteId={clienteId} />}
            {podeRegistrar && <RegistrarHistorico clienteId={clienteId} />}
          </div>
        )}
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : isError ? (
          <p className="text-sm text-destructive">Não foi possível carregar o histórico.</p>
        ) : atividades.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum atendimento registrado para este cliente.
          </p>
        ) : (
          <>
            <ol className="max-h-[520px] space-y-0 overflow-y-auto rounded-lg border">
              {atividades.map((a) => {
                const quando = a.concluida
                  ? a.dataConclusao ?? a.createdAt
                  : a.dataVencimento ?? a.createdAt;
                return (
                  <li
                    key={a.id}
                    className="flex gap-3 border-t px-3 py-2.5 first:border-t-0"
                  >
                    <span
                      className={`mt-1.5 size-2.5 shrink-0 rounded-full ${TIPO_COR[a.tipo]}`}
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <Link
                          href={`/crm/atividades/${a.id}`}
                          className="text-sm font-medium hover:underline"
                        >
                          {a.titulo}
                        </Link>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {dataHora(quando)}
                        </span>
                      </div>
                      {a.tipo === "historico" ? (
                        <>
                          {a.descricao && (
                            <p className="text-sm break-words whitespace-pre-line">{a.descricao}</p>
                          )}
                          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            {a.classificacao && (
                              <Badge
                                variant={a.classificacao === "reclamacao" ? "destructive" : "secondary"}
                              >
                                {CLASSIFICACAO_HISTORICO_LABEL[a.classificacao]}
                              </Badge>
                            )}
                            {TIPO_LABEL[a.tipo]}
                            {" · por "}
                            {a.autorNome || a.vendedor.nomeReduzido || a.vendedor.nome}
                          </p>
                        </>
                      ) : (
                        <>
                          {a.descricao && (
                            <p className="text-xs break-words text-muted-foreground">{a.descricao}</p>
                          )}
                          <p className="text-xs text-muted-foreground">
                            {TIPO_LABEL[a.tipo]}
                            {" · "}
                            {a.concluida ? "Concluída" : "Pendente"}
                            {" · "}
                            {a.vendedor.nomeReduzido || a.vendedor.nome}
                          </p>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {(data?.total ?? 0) > atividades.length && (
              <p className="text-xs text-muted-foreground">
                Mostrando os {atividades.length} mais recentes de {data?.total}. O histórico
                completo está em{" "}
                <Link href="/crm/atividades" className="underline">
                  CRM › Atividades
                </Link>
                .
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
