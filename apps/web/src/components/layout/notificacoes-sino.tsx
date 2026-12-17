"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClockOff,
  CalendarClock,
  Bell,
  CheckCheck,
  CircleCheck,
  CircleX,
  ListChecks,
  MailX,
  MessageCircle,
  Receipt,
  ShieldAlert,
  UserPlus,
  Building2,
  Lightbulb,
  TriangleAlert,
} from "lucide-react";
import type {
  NotificacaoItem,
  NotificacaoTipo,
  NotificacoesFeed,
} from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const JANELA_ABRIR_MS = 10 * 60_000;
const CHAVE_ABERTOS = "sino-atendimentos-abertos";

const ICONE: Record<NotificacaoTipo, typeof Bell> = {
  whatsapp_mensagem: MessageCircle,
  whatsapp_agendamento_erro: AlarmClockOff,
  atividade_vencimento: ListChecks,
  orcamento_aprovado: CircleCheck,
  orcamento_recusado: CircleX,
  cliente_atribuido: UserPlus,
  titulo_vencido: Receipt,
  // Faltavam desde que os dois tipos entraram no enum: o Record exige todas as
  // chaves, e o TypeScript vinha acusando sem ninguem ver.
  whatsapp_aguardando: MessageCircle,
  lead_novo: UserPlus,
  desconto_pendente: TriangleAlert,
  desconto_liberado: CircleCheck,
  desconto_recusado: CircleX,
  recado_interno: Bell,
  sugestao_compra_calculada: Lightbulb,
  clientes_receita_atualizados: Building2,
  atendimento_agendado: CalendarClock,
  atendimento_nao_realizado: AlarmClockOff,
  roteiro_confirmar: CalendarClock,
  roteiro_iniciado: MessageCircle,
  roteiro_cancelado: CircleX,
  roteiro_atraso: AlarmClockOff,
  lead_passo_vencido: CalendarClock,
  lead_nao_assumido: UserPlus,
  lead_parado: AlarmClockOff,
  lead_resumo_semanal: ListChecks,
  email_devolvido: MailX,
  certificado_vencendo: ShieldAlert,
  orcamento_recusado_erp: TriangleAlert,
  documento_cancelado_erp: TriangleAlert,
};

/** O que aparece em vermelho: prazo estourado ou algo que falhou. */
const URGENTE: Record<NotificacaoTipo, boolean> = {
  whatsapp_mensagem: false,
  whatsapp_agendamento_erro: true,
  atividade_vencimento: true,
  orcamento_aprovado: false,
  orcamento_recusado: true,
  cliente_atribuido: false,
  // Cliente esperando e lead novo sao oportunidade, nao falha: aparecem sem
  // vermelho, que fica reservado para prazo estourado.
  whatsapp_aguardando: false,
  // Esperando decisão do superior: chama atenção, mas não é falha.
  desconto_pendente: true,
  desconto_liberado: false,
  desconto_recusado: true,
  lead_novo: false,
  recado_interno: false,
  sugestao_compra_calculada: false,
  clientes_receita_atualizados: false,
  atendimento_agendado: false,
  atendimento_nao_realizado: true,
  roteiro_confirmar: false,
  roteiro_iniciado: false,
  roteiro_cancelado: true,
  roteiro_atraso: true,
  titulo_vencido: true,
  lead_passo_vencido: true,
  lead_nao_assumido: true,
  lead_parado: false,
  lead_resumo_semanal: false,
  email_devolvido: true,
  // Certificado vencido para a coleta da SEFAZ sem erro visível.
  certificado_vencendo: true,
  // Parado até alguém reabrir e corrigir.
  orcamento_recusado_erp: true,
  documento_cancelado_erp: true,
};

/**
 * Sino da topbar.
 *
 * Lê `GET /notificacoes`, que devolve as **não lidas** do usuário — a tabela
 * `notificacoes` é a fonte única, gravada por quem provoca o fato. Abrir a
 * origem também limpa o aviso (a conversa marcada como lida marca as
 * notificações dela), então clicar aqui é só o atalho.
 */
export function NotificacoesSino() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [aberto, setAberto] = useState(false);

  const { data } = useQuery({
    queryKey: ["notificacoes"],
    queryFn: () => apiFetch<NotificacoesFeed>("/notificacoes"),
    // O sino fica em todas as telas: 60 s avisa sem transformar a topbar num
    // segundo polling caro. A tela de atendimento, que precisa ser viva, tem
    // o dela em 15 s.
    refetchInterval: 60_000,
  });

  const marcarTodas = useMutation({
    mutationFn: () => apiFetch("/notificacoes/lidas", { method: "POST" }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["notificacoes"] }),
  });

  const total = data?.total ?? 0;

  // Quantas vezes o número subiu com a tela aberta; a primeira carga não conta.
  const [visto, setVisto] = useState<number | null>(null);
  const [chegadas, setChegadas] = useState(0);
  if (data && visto !== total) {
    setVisto(total);
    if (visto !== null && total > visto) setChegadas(chegadas + 1);
  }

  // Hora de um atendimento agendado: abre a conversa na tela, sem esperar o
  // clique. Só o que venceu há pouco — o aviso antigo que sobrou de ontem não
  // pode tirar a pessoa do que está fazendo — e uma vez por aviso por aba.
  useEffect(() => {
    const item = data?.itens.find(
      (i) =>
        i.tipo === "atendimento_agendado" &&
        i.rota &&
        Date.now() - new Date(i.data).getTime() < JANELA_ABRIR_MS,
    );
    if (!item?.rota) return;
    try {
      const ja = new Set<string>(
        JSON.parse(sessionStorage.getItem(CHAVE_ABERTOS) ?? "[]"),
      );
      if (ja.has(item.id)) return;
      ja.add(item.id);
      sessionStorage.setItem(CHAVE_ABERTOS, JSON.stringify([...ja].slice(-50)));
    } catch {
      // Sem sessionStorage não há como lembrar: melhor não abrir do que abrir a cada 60 s.
      return;
    }
    void apiFetch(`/notificacoes/${item.id}/lida`, { method: "POST" })
      .then(() => queryClient.invalidateQueries({ queryKey: ["notificacoes"] }))
      .catch(() => undefined);
    router.push(item.rota);
  }, [data, router, queryClient]);

  const abrir = (item: NotificacaoItem) => {
    setAberto(false);
    // Marca e navega sem esperar: a leitura não pode atrasar a abertura da
    // tela, e se a marcação falhar o item continua lá — que é o certo.
    void apiFetch(`/notificacoes/${item.id}/lida`, { method: "POST" })
      .then(() => queryClient.invalidateQueries({ queryKey: ["notificacoes"] }))
      .catch(() => undefined);
    if (item.rota) router.push(item.rota);
  };

  return (
    <DropdownMenu open={aberto} onOpenChange={setAberto}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={total ? `Notificações (${total})` : "Notificações"}
        >
          {/* A chave nova refaz o elemento, e a animação toca a cada aviso que chega. */}
          <Bell key={`sino-${chegadas}`} className={cn("size-4.5", chegadas > 0 && "sino-toca")} />
          {total > 0 && (
            <span key={total} className="selo-aparece absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.6rem] font-semibold text-white">
              {total > 99 ? "99+" : total}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>Notificações</span>
          {total > 0 && (
            <button
              onClick={() => marcarTodas.mutate()}
              disabled={marcarTodas.isPending}
              className="flex items-center gap-1 text-xs font-normal text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
            >
              <CheckCheck className="size-3.5" />
              Marcar todas
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!data?.itens.length ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            Nenhuma notificação por enquanto.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            {data.itens.map((item) => (
              <Linha key={item.id} item={item} onAbrir={abrir} />
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A descrição da mensagem de WhatsApp é montada aqui, e não gravada no banco:
 * a linha acumula as mensagens seguintes da mesma conversa, e um texto gravado
 * ficaria em "1 mensagem nova" para sempre.
 */
function descricaoDe(item: NotificacaoItem) {
  if (item.tipo !== "whatsapp_mensagem") return item.descricao;
  return item.contador === 1 ? "1 mensagem nova" : `${item.contador} mensagens novas`;
}

function Linha({
  item,
  onAbrir,
}: {
  item: NotificacaoItem;
  onAbrir: (item: NotificacaoItem) => void;
}) {
  const Icone = ICONE[item.tipo];
  const urgente = URGENTE[item.tipo];
  const descricao = descricaoDe(item);
  return (
    // Um <button> em vez de DropdownMenuItem: a linha tem duas alturas de
    // texto e o item do menu força uma só, cortando a descrição.
    <button
      onClick={() => onAbrir(item)}
      className="flex w-full items-start gap-2 rounded-sm px-2 py-2 text-left transition-colors hover:bg-accent"
    >
      <Icone
        className={cn(
          "mt-0.5 size-4 shrink-0",
          urgente ? "text-destructive" : "text-muted-foreground",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.titulo}</p>
        {descricao && (
          <p className="truncate text-xs text-muted-foreground">{descricao}</p>
        )}
      </div>
      <span
        className={cn(
          "shrink-0 pt-0.5 text-[0.65rem]",
          urgente ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {new Date(item.data).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })}
      </span>
    </button>
  );
}
