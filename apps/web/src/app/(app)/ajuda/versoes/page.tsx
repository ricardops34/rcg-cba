"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bug, History, Sparkles, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { VERSAO_APP } from "@/lib/versao";
import {
  HISTORICO_VERSOES,
  VERSAO_A_PUBLICAR,
  dataDaVersao,
  marcarNovidadesVistas,
  type TipoNota,
} from "@/lib/historico-versoes";

const TIPOS: Record<
  TipoNota,
  { rotulo: string; plural: string; icone: typeof Sparkles; classe: string }
> = {
  novidade: {
    rotulo: "Novidade",
    plural: "Novidades",
    icone: Sparkles,
    classe: "bg-primary/10 text-primary",
  },
  melhoria: {
    rotulo: "Melhoria",
    plural: "Melhorias",
    icone: TrendingUp,
    classe: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  correcao: {
    rotulo: "Correção",
    plural: "Correções",
    icone: Bug,
    classe: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
};

const ORDEM_TIPOS: TipoNota[] = ["novidade", "melhoria", "correcao"];

export default function HistoricoVersoesPage() {
  const [filtro, setFiltro] = useState<TipoNota | null>(null);

  useEffect(() => {
    marcarNovidadesVistas();
  }, []);

  // O bloco "a publicar" só existe fora da imagem publicada (o publish carimba
  // a tag antes do build); em desenvolvimento ele serve de prévia.
  const versoes = HISTORICO_VERSOES.map((v) => ({
    ...v,
    notas: v.notas.filter((n) => !filtro || n.tipo === filtro),
  })).filter((v) => v.notas.length > 0);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" className="-ml-2">
        <Link href="/ajuda">
          <ArrowLeft data-icon="inline-start" />
          Central de ajuda
        </Link>
      </Button>

      <header className="space-y-3">
        <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <History className="size-5" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Histórico de versões
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            O que mudou em cada atualização da plataforma. Você está na versão{" "}
            <span className="font-mono font-medium text-foreground">{VERSAO_APP}</span>.
          </p>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={filtro === null ? "default" : "outline"}
          onClick={() => setFiltro(null)}
        >
          Tudo
        </Button>
        {ORDEM_TIPOS.map((tipo) => {
          const { plural, icone: Icone } = TIPOS[tipo];
          return (
            <Button
              key={tipo}
              size="sm"
              variant={filtro === tipo ? "default" : "outline"}
              onClick={() => setFiltro(filtro === tipo ? null : tipo)}
            >
              <Icone data-icon="inline-start" />
              {plural}
            </Button>
          );
        })}
      </div>

      {versoes.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Nenhuma nota para este filtro.
        </p>
      ) : (
        <ol className="relative space-y-8 border-l border-border pl-6">
          {versoes.map((v) => {
            const pendente = v.versao === VERSAO_A_PUBLICAR;
            const atual = v.versao === VERSAO_APP;
            const data = dataDaVersao(v.versao);
            const notas = [...v.notas].sort(
              (a, b) => ORDEM_TIPOS.indexOf(a.tipo) - ORDEM_TIPOS.indexOf(b.tipo),
            );
            return (
              <li key={v.versao} className="relative">
                <span
                  className={cn(
                    "absolute -left-[31px] top-1 size-3.5 rounded-full border-2 border-background",
                    atual ? "bg-primary ring-4 ring-primary/20" : pendente ? "bg-muted-foreground/40" : "bg-muted-foreground",
                  )}
                  aria-hidden
                />
                <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="font-mono text-base font-semibold">
                    {pendente ? "A publicar" : v.versao}
                  </h2>
                  {data && <span className="text-sm text-muted-foreground">{data}</span>}
                  {atual && <Badge>Versão atual</Badge>}
                  {pendente && <Badge variant="outline">Prévia (desenvolvimento)</Badge>}
                </div>
                <ul className="space-y-2">
                  {notas.map((nota, i) => {
                    const { rotulo, icone: Icone, classe } = TIPOS[nota.tipo];
                    return (
                      <li
                        key={i}
                        className="flex gap-3 rounded-lg border bg-card p-3 text-sm"
                      >
                        <span
                          className={cn(
                            "inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium",
                            classe,
                          )}
                        >
                          <Icone className="size-3.5" />
                          {rotulo}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-medium text-muted-foreground">
                            {nota.modulo}
                          </p>
                          <p className="leading-6">{nota.texto}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
