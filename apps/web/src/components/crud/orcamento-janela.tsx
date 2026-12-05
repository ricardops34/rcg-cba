"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { numeroOrcamento, type Orcamento } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { OrcamentoFormContent } from "@/components/crud/orcamento-form";
import { JanelaFlutuante } from "@/components/ui/janela-flutuante";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useOrcamentoJanelaStore } from "@/stores/orcamento-janela-store";
import { useAuthStore } from "@/stores/auth-store";
import { confirmar } from "@/components/ui/confirmar";

const LISTA = "/crm/orcamentos";
/** /crm/orcamentos/novo e /crm/orcamentos/<id> — as rotas que só abrem a janela. */
const ROTA_DA_JANELA = /^\/crm\/orcamentos\/[^/]+$/;

/**
 * O orçamento numa janela flutuante, montada uma vez no shell do app.
 *
 * Pedido de 2026-12-04: montar um orçamento e, no meio, consultar outra tela
 * (estoque, posição do cliente, títulos) sem perder o que já foi digitado. A
 * página cheia morria na navegação; aqui o formulário fica montado enquanto
 * o orçamento estiver aberto — minimizar é só esconder.
 *
 * Mesma moldura e mesmo jeito do atendimento de WhatsApp: minimiza num botão
 * redondo no canto (o carrinho, com o número de itens) e tem o seu ícone na
 * topbar (`OrcamentoCarrinhoTopbar`), que só aparece com orçamento aberto.
 *
 * Um orçamento por vez; fechar (X) com alteração não salva pergunta antes, e
 * sair do sistema (F5, fechar a aba) também — nada é guardado no navegador.
 */
export function OrcamentoJanela() {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const alvo = useOrcamentoJanelaStore((s) => s.alvo);
  const sequencia = useOrcamentoJanelaStore((s) => s.sequencia);
  const minimizada = useOrcamentoJanelaStore((s) => s.minimizada);
  const itens = useOrcamentoJanelaStore((s) => s.itens);
  const alterado = useOrcamentoJanelaStore((s) => s.alterado);
  const setMinimizada = useOrcamentoJanelaStore((s) => s.setMinimizada);
  const setEstado = useOrcamentoJanelaStore((s) => s.setEstado);
  const fechar = useOrcamentoJanelaStore((s) => s.fechar);

  const id = alvo && alvo.modo !== "novo" ? alvo.id : null;
  const orcamentoQuery = useQuery({
    queryKey: ["orcamentos", id],
    queryFn: () => apiFetch<Orcamento>(`/orcamentos/${id}`),
    enabled: !!id,
    // Carregado uma vez por abertura: refazer a busca no meio da edição não
    // muda o formulário (os valores iniciais já foram lidos) e só gastaria.
    staleTime: Infinity,
  });
  const orcamento = id ? orcamentoQuery.data : undefined;

  // Sair do sistema com alteração não salva: o navegador pergunta.
  useEffect(() => {
    if (!alvo || !alterado) return;
    const avisar = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [alvo, alterado]);

  if (!alvo) return null;

  const encerrar = () => {
    fechar();
    void queryClient.invalidateQueries({ queryKey: ["orcamentos"] });
    // Aberto pelo endereço do orçamento: fechar volta para a listagem, senão
    // o endereço continuaria apontando para uma janela que não existe mais.
    if (ROTA_DA_JANELA.test(pathname)) router.replace(LISTA);
  };
  const fecharPeloX = async () => {
    if (
      alterado &&
      !(await confirmar({ titulo: "Fechar o orçamento e descartar as alterações não salvas?", acao: "Fechar", destrutiva: true }))
    ) {
      return;
    }
    encerrar();
  };

  const somenteLeitura =
    orcamento?.status === "aprovado" || orcamento?.status === "expirado";
  const titulo =
    alvo.modo === "novo"
      ? "Novo orçamento"
      : !orcamento
        ? "Orçamento"
        : alvo.modo === "copiar"
          ? `Novo orçamento — cópia do Nº ${numeroOrcamento(orcamento)}`
          : somenteLeitura
            ? `Orçamento Nº ${numeroOrcamento(orcamento)}`
            : `Editar orçamento Nº ${numeroOrcamento(orcamento)}`;
  const cliente = orcamento?.cliente?.razaoSocial ?? orcamento?.prospectNome;

  return (
    <JanelaFlutuante
      aberto
      rotulo="Orçamento"
      icone={<ShoppingCart className="size-4 shrink-0" />}
      titulo={cliente ? `${titulo} · ${cliente}` : titulo}
      onFechar={fecharPeloX}
      tituloFechar={alterado ? "Fechar (descarta o que não foi salvo)" : "Fechar orçamento"}
      larguraPadrao={1120}
      alturaPadrao={780}
      iconeMinimizada={<ShoppingCart className="size-5" />}
      seloMinimizada={itens}
      classeSelo="bg-primary"
      // O botão do assistente/WhatsApp minimizado mora no canto; o carrinho
      // fica ao lado, não em cima.
      afastamentoIcone={64}
      recolhida={minimizada}
      onRecolhidaChange={setMinimizada}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {id && orcamentoQuery.isLoading && <Skeleton className="h-96 w-full rounded-xl" />}
        {id && orcamentoQuery.isError && (
          <p className="text-sm text-muted-foreground">Orçamento não encontrado.</p>
        )}
        {alvo.modo === "novo" && (
          <OrcamentoFormContent
            key={sequencia}
            clienteIdPadrao={alvo.clienteId}
            leadIdPadrao={alvo.leadId}
            onClose={encerrar}
            onEstado={setEstado}
          />
        )}
        {alvo.modo !== "novo" && orcamento && (
          <OrcamentoFormContent
            key={sequencia}
            orcamento={orcamento}
            iniciarCopia={alvo.modo === "copiar"}
            abaInicial={alvo.aba}
            onClose={encerrar}
            onEstado={setEstado}
          />
        )}
      </div>
    </JanelaFlutuante>
  );
}

/**
 * O carrinho na topbar, ao lado do assistente e do WhatsApp.
 *
 * Fica sempre na barra para quem pode cadastrar orçamento (pedido de
 * 2026-12-04): sem orçamento aberto, o clique começa um novo, de qualquer
 * tela. Com um aberto, recolhe a janela quando ela está à vista e a traz de
 * volta quando está minimizada. Sem a permissão, só aparece com um orçamento
 * aberto (aberto pelo link de um aviso, por exemplo).
 */
export function OrcamentoCarrinhoTopbar() {
  const aberto = useOrcamentoJanelaStore((s) => s.alvo !== null);
  const minimizada = useOrcamentoJanelaStore((s) => s.minimizada);
  const itens = useOrcamentoJanelaStore((s) => s.itens);
  const alterado = useOrcamentoJanelaStore((s) => s.alterado);
  const setMinimizada = useOrcamentoJanelaStore((s) => s.setMinimizada);
  const abrir = useOrcamentoJanelaStore((s) => s.abrir);
  const podeCriar = useAuthStore((s) => s.hasPermission)("orcamentos", "cadastrar");
  if (!aberto && !podeCriar) return null;

  const rotulo = !aberto
    ? "Novo orçamento"
    : minimizada
      ? "Voltar ao orçamento"
      : "Minimizar orçamento";
  const detalhe = aberto
    ? `${itens} ${itens === 1 ? "item" : "itens"}${alterado ? " · não salvo" : ""}`
    : null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={`relative ${aberto && !minimizada ? "bg-muted" : ""}`}
          aria-pressed={aberto ? !minimizada : undefined}
          aria-label={detalhe ? `${rotulo} (${detalhe})` : rotulo}
          onClick={() =>
            aberto ? setMinimizada(!minimizada) : abrir({ modo: "novo" })
          }
        >
          <ShoppingCart className="size-4.5" />
          {itens > 0 ? (
            <span className="absolute -right-1 -bottom-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
              {itens > 99 ? "99+" : itens}
            </span>
          ) : null}
          {alterado ? (
            <span
              className="absolute top-0.5 right-0.5 size-2 rounded-full bg-amber-500"
              aria-hidden
            />
          ) : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {detalhe ? `${rotulo} — ${detalhe}` : rotulo}
      </TooltipContent>
    </Tooltip>
  );
}
