"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  WHATSAPP_ACEITE_TEXTO,
  WHATSAPP_AVISO_NAO_OFICIAL,
  WHATSAPP_AVISO_NUMERO_PARTICULAR,
  type WhatsappPareamento,
  type WhatsappSessao,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { useImagemQr } from "./use-imagem-qr";

/**
 * Conexão do WhatsApp do vendedor — um painel dentro do Atendimento, não uma
 * tela própria: é o vendedor que conecta o aparelho dele, e ele já está aqui.
 */
export function ConexaoSheet({
  aberto,
  onOpenChange,
  sessao,
}: {
  aberto: boolean;
  onOpenChange: (v: boolean) => void;
  sessao: WhatsappSessao | null;
}) {
  const queryClient = useQueryClient();
  const pareando = sessao?.status === "pareando";
  // Sem sessão gravada ainda, o transporte é o padrão do módulo (`zapo`).
  const naoOficial = (sessao?.transporte ?? "zapo") !== "cloud_api";

  // Só consulta o QR enquanto está pareando: o código expira em segundos e é
  // renovado pelo provedor, então a tela repinta em vez de guardar o primeiro.
  const { data: pareamento, error: erroPareamento } = useQuery({
    queryKey: ["whatsapp-pareamento"],
    queryFn: () => apiFetch<WhatsappPareamento>("/whatsapp/sessao/pareamento"),
    enabled: aberto && pareando,
    refetchInterval: 3000,
  });

  // O QR expira em segundos e o provedor renova; redesenhar a cada conteúdo
  // novo é o que mantém o código válido na tela.
  const qrImagem = useImagemQr(pareamento?.qr);

  const conectar = useMutation({
    mutationFn: () =>
      apiFetch<WhatsappSessao>("/whatsapp/sessao/conectar", {
        method: "POST",
        body: { aceite: true },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["whatsapp-sessao"] });
      toast.success("Leia o QR no seu celular");
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Falha ao conectar"),
  });

  const desconectar = useMutation({
    mutationFn: () => apiFetch("/whatsapp/sessao", { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["whatsapp-sessao"] });
      toast.success("WhatsApp desconectado");
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Falha ao desconectar"),
  });

  const conectada = sessao?.status === "conectada";

  return (
    <Sheet open={aberto} onOpenChange={onOpenChange}>
      <ResizableSheetContent
        defaultWidth={520}
        storageKey="plataforma-cortina-largura-conexao-whatsapp"
      >
        <SheetHeader>
          <SheetTitle>Conexão do WhatsApp</SheetTitle>
          <SheetDescription>
            Um número por vendedor. Para trocar de aparelho, desconecte antes.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-6">
          {/* O primeiro bloco da tela, de propósito: é a decisão que não tem
              volta (pareou o número pessoal, toda a conversa dele passa a ser
              gravada) e precisa pesar antes do QR ser escaneado — não
              dividir atenção com o aviso de API não oficial logo abaixo.
              Continua visível com o número já conectado, para quem conectou
              antes deste aviso existir. */}
          <div className="flex gap-2 rounded-md border-2 border-destructive/50 bg-destructive/10 p-3">
            <ShieldAlert className="size-5 shrink-0 text-destructive" />
            <div className="space-y-1 text-xs">
              <p className="text-sm font-bold text-destructive">
                Nunca conecte seu número pessoal
              </p>
              <p className="font-medium text-foreground">
                {WHATSAPP_AVISO_NUMERO_PARTICULAR}
              </p>
            </div>
          </div>

          {/* Fica no topo, e não junto do botão: é a informação que muda a
              decisão de conectar o próprio número, e quem já está conectado
              precisa continuar vendo. Só some no transporte oficial da Meta —
              sem sessão ainda, trata como não oficial, que é o padrão do
              módulo (`zapo`). */}
          {naoOficial ? (
            <div className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1 text-xs">
                <p className="font-medium text-amber-700 dark:text-amber-400">
                  API não oficial
                </p>
                <p className="text-muted-foreground">
                  {WHATSAPP_AVISO_NAO_OFICIAL}
                </p>
              </div>
            </div>
          ) : null}

          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Situação:</span>
            <Badge variant={conectada ? "default" : "secondary"}>
              {conectada
                ? `Conectado${sessao?.numero ? ` — ${sessao.numero}` : ""}`
                : pareando
                  ? "Aguardando leitura do QR"
                  : sessao?.status === "banida"
                    ? "Número bloqueado pelo WhatsApp"
                    : "Desconectado"}
            </Badge>
          </div>

          {sessao?.ultimoErro ? (
            <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {sessao.ultimoErro}
            </p>
          ) : null}

          {pareando ? (
            <div className="space-y-3">
              {qrImagem ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border p-4">
                  {/* O provedor devolve o *conteúdo* do QR, não a imagem — o
                      desenho é feito aqui. Fundo branco fixo de propósito: no
                      tema escuro um QR invertido não é lido pela câmera. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrImagem}
                    alt="QR code para conectar o WhatsApp"
                    className="size-64 rounded bg-white p-2"
                  />
                  <p className="text-center text-xs text-muted-foreground">
                    No celular: WhatsApp → Aparelhos conectados → Conectar
                    aparelho.
                  </p>
                </div>
              ) : (
                <>
                  <Skeleton className="h-64 w-full" />
                  {/* Sem isto, QR que não vem e QR que ainda vai chegar eram
                      o mesmo quadro cinza — o motivo existia, só não aparecia. */}
                  {pareamento?.erro || erroPareamento ? (
                    <p className="rounded-md bg-destructive/10 p-3 text-xs text-destructive">
                      {pareamento?.erro ??
                        (erroPareamento instanceof ApiError
                          ? erroPareamento.message
                          : "Falha ao buscar o QR Code.")}
                    </p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {!conectada && !pareando ? (
            <div className="space-y-3">
              <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
                {WHATSAPP_ACEITE_TEXTO}
              </p>
              <Button
                className="w-full"
                onClick={() => conectar.mutate()}
                disabled={conectar.isPending}
              >
                Li e concordo — conectar meu WhatsApp
              </Button>
            </div>
          ) : null}

          {/* Quem conectou antes do texto atual nunca o leu: o aviso fica
              visível também com o número conectado. */}
          {conectada || pareando ? (
            <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
              {WHATSAPP_ACEITE_TEXTO}
            </p>
          ) : null}

          {conectada || pareando ? (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => desconectar.mutate()}
              disabled={desconectar.isPending}
            >
              Desconectar
            </Button>
          ) : null}
        </div>
      </ResizableSheetContent>
    </Sheet>
  );
}
