"use client";

import { useState } from "react";
import type { ConsultaVendasLinha, ConsultaVendasResultado } from "@plataforma/contracts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useEstadoDaTela } from "@/hooks/use-estado-da-tela";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";

/**
 * A separação por vendedor das Consultas de venda (2026-12-15): com mais de um
 * vendedor no resultado, cada linha diz de quem é, e o Excel sai com uma
 * planilha por vendedor.
 */

/** Colunas ordenáveis das consultas. */
export type OrdenarPor = "descricao" | "vendedor" | "total" | "media";

/**
 * A coluna Vendedor aparece quando o resultado tem mais de um vendedor, ou
 * quando mais de um foi escolhido (e só um vendeu: sem o nome não dá para saber
 * qual). Na consulta por vendedor a linha já é ele, e não há o que separar.
 */
export function mostraVendedor(
  resultado: Pick<ConsultaVendasResultado, "vendedores"> & { linhas: ConsultaVendasLinha[] },
): boolean {
  const comVendedor = resultado.linhas.filter((l) => l.vendedor);
  if (comVendedor.length === 0) return false;
  return (
    resultado.vendedores.length > 1 ||
    new Set(comVendedor.map((l) => l.vendedor?.id ?? null)).size > 1
  );
}

/**
 * A opção "Separar por vendedor", ligada por padrão e a mesma nas quatro
 * consultas. Desligada, volta o consolidado: uma linha por cliente, produto,
 * categoria ou CNAE, e o Excel com uma planilha só.
 *
 * `opcao` só existe quando há o que separar: não para quem tem só a própria
 * carteira, nem com um único vendedor escolhido.
 */
export function useSepararPorVendedor(vendedorIds: string[], disponivel = true) {
  const [ligado, setLigado] = useEstadoDaTela("consultas:separar-por-vendedor", true);
  const puro = useVendedoresEscopo().data?.ehVendedorPuro ?? false;
  return {
    separar: disponivel && ligado,
    opcao:
      disponivel && !puro && vendedorIds.length !== 1 ? (
        <div className="flex items-center gap-2 px-1">
          <Switch id="separar-por-vendedor" checked={ligado} onCheckedChange={setLigado} />
          <Label htmlFor="separar-por-vendedor" className="text-sm font-normal">
            Separar por vendedor
          </Label>
        </div>
      ) : null,
  };
}

/** Chave da linha na tabela: o mesmo cliente repete, um por vendedor. */
export const chaveDaLinha = (l: ConsultaVendasLinha) =>
  l.vendedor ? `${l.vendedor.id ?? ""}|${l.id}` : l.id;

/** Ordena sem alterar a lista. Por vendedor, desempata pelo maior total. */
export function ordenarLinhas<T extends ConsultaVendasLinha>(
  linhas: T[],
  por: OrdenarPor,
  ordem: "asc" | "desc",
): T[] {
  const sinal = ordem === "asc" ? 1 : -1;
  return [...linhas].sort((a, b) => {
    switch (por) {
      case "vendedor":
        return (
          sinal * (a.vendedor?.nome ?? "").localeCompare(b.vendedor?.nome ?? "", "pt-BR") ||
          b.total - a.total
        );
      case "descricao":
        return sinal * a.descricao.localeCompare(b.descricao, "pt-BR");
      default:
        return sinal * (a[por] - b[por]);
    }
  });
}

const LINHAS_POR_VEZ = 300;

/**
 * Separado por vendedor o resultado passa fácil de duas mil linhas com 12
 * colunas de mês, e desenhar tudo trava a tela. Mostra aos poucos; busca,
 * totais e exportação continuam sobre o resultado inteiro.
 */
export function useLinhasAosPoucos<T>(linhas: T[]) {
  const [limite, setLimite] = useState(LINHAS_POR_VEZ);
  const restantes = linhas.length - limite;
  return {
    visiveis: restantes > 0 ? linhas.slice(0, limite) : linhas,
    botao:
      restantes > 0 ? (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={() => setLimite((n) => n + LINHAS_POR_VEZ)}>
            Mostrar mais linhas ({restantes.toLocaleString("pt-BR")} restantes)
          </Button>
        </div>
      ) : null,
  };
}
