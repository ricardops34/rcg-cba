"use client";

import type { ReactNode } from "react";
import { numero, percentual } from "@/lib/formato";
import {
  ATALHOS_PERIODO,
  COMPARACAO_LABEL,
  hojeCivil,
  periodoDoAtalho,
  type AtalhoPeriodo,
  type Comparacao,
  type Periodo,
} from "@/lib/periodo-comparativo";
import { cn } from "@/lib/utils";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { BarraAnimada } from "@/components/graficos/barra-animada";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/**
 * As peças dos dashboards do Administrativo (Fretes, Entregas e Central de
 * Notas): indicador com a variação contra o período comparado, ranking com
 * barras e a escolha do período. Uma só aparência para os três.
 */

/** "+12,5%" contra o comparado; em percentual, a diferença em pontos. */
export function Variacao({
  atual,
  antes,
  pontos,
  melhor,
}: {
  atual: number | null;
  antes: number | null | undefined;
  pontos?: boolean;
  /** Para que lado é bom. Ausente, a cor não julga: frete maior pode ser venda maior. */
  melhor?: "maior" | "menor";
}) {
  if (atual === null || antes === null || antes === undefined || (!pontos && antes === 0)) return null;
  const v = pontos ? atual - antes : ((atual - antes) / antes) * 100;
  const arredondado = Math.round(v * 10) / 10;
  const bom = melhor && arredondado !== 0 ? arredondado > 0 === (melhor === "maior") : null;
  return (
    <span className={cn("tabular-nums", bom === false && "text-destructive", bom && "text-success")}>
      {arredondado > 0 ? "+" : ""}
      {pontos ? `${numero(arredondado, 1)} p.p.` : percentual(arredondado)}
    </span>
  );
}

export function Indicador({
  titulo,
  valor,
  variacao,
  detalhe,
  alerta,
  onClick,
}: {
  titulo: string;
  valor: string;
  variacao?: ReactNode;
  detalhe?: ReactNode;
  alerta?: boolean;
  onClick?: () => void;
}) {
  const corpo = (
    <CardContent className="space-y-1 p-4 text-left">
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className={cn("text-xl font-semibold", alerta && "text-destructive")}>{valor}</p>
      <p className="min-h-4 text-xs text-muted-foreground">
        {variacao}
        {detalhe ? <span className="not-first:before:content-['_·_']">{detalhe}</span> : null}
      </p>
    </CardContent>
  );
  return (
    <Card className={cn("py-0", onClick && "transition-colors hover:bg-muted/50")}>
      {onClick ? (
        <button type="button" onClick={onClick} className="w-full cursor-pointer">
          {corpo}
        </button>
      ) : (
        corpo
      )}
    </Card>
  );
}

/** Um gráfico ou lista do painel, com o título. */
export function Quadro({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <Card className="py-0">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{titulo}</h2>
          {acao}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

/** Botões de escolha única: a medida dos gráficos, o tipo de documento. */
export function Escolha<T extends string>({
  opcoes,
  valor,
  onChange,
}: {
  opcoes: Record<T, string>;
  valor: T;
  onChange: (v: T) => void;
}) {
  return (
    <QuickFilterGroup>
      {(Object.keys(opcoes) as T[]).map((o) => (
        <QuickFilterButton key={o} active={valor === o} onClick={() => onChange(o)}>
          {opcoes[o]}
        </QuickFilterButton>
      ))}
    </QuickFilterGroup>
  );
}

export interface ItemRanking {
  chave: string;
  nome: string;
  detalhe?: string;
  valor: number | null;
  /**
   * O que escolhe quem entra na lista, quando a medida é uma razão: quem tem um
   * documento só não pode tomar o lugar de quem pesa na conta.
   */
  peso: number;
}

const MAX_LINHAS = 8;

export function Ranking({
  titulo,
  itens,
  antes,
  formatar,
  pontos,
  melhor,
  vazio,
  onAbrir,
  onVerTodos,
}: {
  titulo: string;
  itens: ItemRanking[];
  /** Ausente = sem comparação. */
  antes?: ItemRanking[];
  formatar: (v: number | null) => string;
  pontos?: boolean;
  melhor?: "maior" | "menor";
  vazio: string;
  onAbrir?: (chave: string) => void;
  onVerTodos?: () => void;
}) {
  const maiores = [...itens].sort((a, b) => b.peso - a.peso).slice(0, MAX_LINHAS);
  const ordenadas = maiores.sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1));
  const maximo = Math.max(0, ...ordenadas.map((l) => l.valor ?? 0));
  const deAntes = new Map(antes?.map((l) => [l.chave, l]));
  return (
    <Quadro
      titulo={titulo}
      acao={
        onVerTodos &&
        itens.length > 0 && (
          <button type="button" className="text-xs text-primary hover:underline" onClick={onVerTodos}>
            Ver todos ({numero(itens.length)})
          </button>
        )
      }
    >
      {ordenadas.length === 0 && <p className="text-sm text-muted-foreground">{vazio}</p>}
      <ul className="space-y-1">
        {ordenadas.map((l) => {
          const anterior = deAntes.get(l.chave);
          const corpo = (
            <>
              <span className="flex items-baseline gap-2 text-sm">
                <span className="truncate" title={l.nome}>
                  {l.nome}
                </span>
                {l.detalhe && <span className="shrink-0 text-xs text-muted-foreground">{l.detalhe}</span>}
                <span className="ml-auto shrink-0 pl-2 font-medium tabular-nums">{formatar(l.valor)}</span>
                {antes && (
                  <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">
                    {anterior ? (
                      <Variacao atual={l.valor} antes={anterior.valor} pontos={pontos} melhor={melhor} />
                    ) : (
                      "novo"
                    )}
                  </span>
                )}
              </span>
              <BarraAnimada
                perc={maximo > 0 ? ((l.valor ?? 0) / maximo) * 100 : 0}
                altura="h-1.5"
                className="mt-1"
                style={{ backgroundColor: "var(--viz-1)" }}
              />
            </>
          );
          return (
            <li key={l.chave}>
              {onAbrir ? (
                <button
                  type="button"
                  className="w-full cursor-pointer rounded-md p-1.5 text-left hover:bg-muted/50"
                  onClick={() => onAbrir(l.chave)}
                >
                  {corpo}
                </button>
              ) : (
                <div className="p-1.5">{corpo}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Quadro>
  );
}

/** O período escolhido é o do atalho? */
export const ehAtalho = (a: AtalhoPeriodo, p: Periodo, hoje = hojeCivil()) => {
  const x = periodoDoAtalho(a, hoje);
  return x.de === p.de && x.ate === p.ate;
};

export function AtalhosPeriodo({ periodo, onChange }: { periodo: Periodo; onChange: (p: Periodo) => void }) {
  const hoje = hojeCivil();
  return (
    <QuickFilterGroup>
      {(Object.keys(ATALHOS_PERIODO) as AtalhoPeriodo[]).map((a) => (
        <QuickFilterButton
          key={a}
          active={ehAtalho(a, periodo, hoje)}
          onClick={() => onChange(periodoDoAtalho(a, hoje))}
        >
          {ATALHOS_PERIODO[a]}
        </QuickFilterButton>
      ))}
    </QuickFilterGroup>
  );
}

export function SelecaoComparacao({ valor, onChange }: { valor: Comparacao; onChange: (c: Comparacao) => void }) {
  return (
    <Select value={valor} onValueChange={(v) => onChange(v as Comparacao)}>
      <SelectTrigger className="w-64" aria-label="Comparar com">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(Object.keys(COMPARACAO_LABEL) as Comparacao[]).map((c) => (
          <SelectItem key={c} value={c}>
            {COMPARACAO_LABEL[c]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
