"use client";

import { create } from "zustand";
import { confirmar } from "@/components/ui/confirmar";

/** O que a janela do orçamento mostra: um novo, ou um existente. */
export type OrcamentoJanelaAlvo =
  | { modo: "novo"; clienteId?: string | null; leadId?: string | null }
  | { modo: "editar" | "copiar"; id: string; aba?: string | null };

interface OrcamentoJanelaState {
  /**
   * O orçamento em andamento. Um por vez (decisão de 2026-12-04): abrir outro
   * pede para descartar o atual quando há alteração não salva.
   *
   * Mora num store porque a janela é montada no shell do app e sobrevive à
   * navegação — o vendedor minimiza no carrinho, consulta outra tela e volta
   * ao orçamento do jeito que deixou.
   */
  alvo: OrcamentoJanelaAlvo | null;
  /** Muda a cada abertura: remonta o formulário mesmo para o mesmo alvo. */
  sequencia: number;
  /** Recolhida no ícone (carrinho na topbar e botão redondo no canto). */
  minimizada: boolean;
  /** Quantos itens o formulário tem agora — o número do carrinho. */
  itens: number;
  /** Há alteração não salva — decide o aviso ao fechar, trocar ou sair. */
  alterado: boolean;
  /** Abre na janela. Devolve false quando o vendedor preferiu manter o atual. */
  abrir: (alvo: OrcamentoJanelaAlvo) => Promise<boolean>;
  setMinimizada: (minimizada: boolean) => void;
  setEstado: (estado: { itens: number; alterado: boolean }) => void;
  /** Fecha sem perguntar — quem chama já decidiu (salvou ou confirmou). */
  fechar: () => void;
}

function mesmoAlvo(a: OrcamentoJanelaAlvo | null, b: OrcamentoJanelaAlvo) {
  if (!a || a.modo !== b.modo) return false;
  if (a.modo === "novo" && b.modo === "novo") {
    return (a.clienteId ?? null) === (b.clienteId ?? null) && (a.leadId ?? null) === (b.leadId ?? null);
  }
  return a.modo !== "novo" && b.modo !== "novo" && a.id === b.id;
}

/** Só do momento: nada é persistido — o F5 com alteração pendente é avisado. */
export const useOrcamentoJanelaStore = create<OrcamentoJanelaState>()(
  (set, get) => ({
    alvo: null,
    sequencia: 0,
    minimizada: false,
    itens: 0,
    alterado: false,
    abrir: async (alvo) => {
      const atual = get();
      // O mesmo orçamento já aberto: só traz a janela de volta — o link do
      // sino ou da listagem não pode apagar o que está sendo digitado.
      if (mesmoAlvo(atual.alvo, alvo)) {
        set({ minimizada: false });
        return true;
      }
      if (
        atual.alvo &&
        atual.alterado &&
        !(await confirmar({
          titulo: "Descartar o orçamento aberto?",
          descricao: "Há um orçamento aberto com alterações não salvas. Descartá-las para abrir o outro?",
          acao: "Descartar",
          destrutiva: true,
        }))
      ) {
        set({ minimizada: false });
        return false;
      }
      set({
        alvo,
        sequencia: atual.sequencia + 1,
        minimizada: false,
        itens: 0,
        alterado: false,
      });
      return true;
    },
    setMinimizada: (minimizada) => set({ minimizada }),
    setEstado: ({ itens, alterado }) => {
      const atual = get();
      if (atual.itens !== itens || atual.alterado !== alterado) set({ itens, alterado });
    },
    fechar: () => set({ alvo: null, minimizada: false, itens: 0, alterado: false }),
  }),
);
