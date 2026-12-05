"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Confirmação no visual da plataforma, no lugar de `window.confirm`.
 *
 * Padrão das telas (docs/padrao-telas.md): toda ação que exclui, descarta ou
 * refaz algo pergunta por aqui. Uso:
 *
 *   if (!(await confirmar({ titulo: "Excluir a foto?", acao: "Excluir", destrutiva: true }))) return;
 *
 * `<ConfirmarHost />` é montado uma vez no layout raiz (app/layout.tsx).
 */
export interface OpcoesConfirmar {
  titulo: string;
  /** Explica a consequência em uma ou duas frases. */
  descricao?: React.ReactNode;
  /** Texto do botão que confirma — o verbo da ação ("Excluir", "Descartar"). */
  acao?: string;
  /** Ação que apaga ou perde dados: botão vermelho. */
  destrutiva?: boolean;
}

type Pedido = OpcoesConfirmar & { responder: (ok: boolean) => void };

let mostrar: ((pedido: Pedido) => void) | null = null;

export function confirmar(opcoes: OpcoesConfirmar): Promise<boolean> {
  return new Promise((responder) => {
    // Sem o host montado (fora do shell), cai na caixa do navegador para não
    // executar uma ação destrutiva sem pergunta.
    if (!mostrar) {
      responder(window.confirm(opcoes.titulo));
      return;
    }
    mostrar({ ...opcoes, responder });
  });
}

export function ConfirmarHost() {
  const [pedido, setPedido] = useState<Pedido | null>(null);

  useEffect(() => {
    mostrar = (novo) =>
      setPedido((atual) => {
        // Um pedido por vez: o anterior conta como cancelado.
        atual?.responder(false);
        return novo;
      });
    return () => {
      mostrar = null;
    };
  }, []);

  // Pergunta e explicação numa frase só ("Excluir X? Os dados ficam."): o
  // título vai até a primeira interrogação e o resto vira a descrição.
  let titulo = pedido?.titulo ?? "";
  let descricao = pedido?.descricao;
  if (!descricao) {
    const corte = titulo.search(/\?\s/);
    if (corte >= 0 && titulo.slice(corte + 1).trim()) {
      descricao = titulo.slice(corte + 1).trim();
      titulo = titulo.slice(0, corte + 1).trim();
    } else if (titulo.includes("\n")) {
      const [primeira, ...resto] = titulo.split(/\n+/);
      titulo = primeira.trim();
      descricao = resto.join(" ").trim() || undefined;
    }
  }

  const responder = (ok: boolean) => {
    pedido?.responder(ok);
    setPedido(null);
  };

  return (
    <Dialog open={pedido !== null} onOpenChange={(aberto) => !aberto && responder(false)}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descricao ? <DialogDescription>{descricao}</DialogDescription> : null}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => responder(false)}>
            Cancelar
          </Button>
          <Button
            variant={pedido?.destrutiva ? "destructive" : "default"}
            onClick={() => responder(true)}
            autoFocus
          >
            {pedido?.acao ?? "Confirmar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
