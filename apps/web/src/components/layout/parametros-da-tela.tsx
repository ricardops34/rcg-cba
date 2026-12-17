"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import { parametrosDaRota, type SituacaoParametro } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

function Valor({ p }: { p: SituacaoParametro }) {
  if (p.tipo === "booleano") {
    return p.valor === "true" ? (
      <Badge variant="success">Ligado</Badge>
    ) : (
      <Badge variant="secondary">Desligado</Badge>
    );
  }
  if (p.tipo === "senha") return <span>{p.preenchido ? "Preenchida" : "Não preenchida"}</span>;
  if (!p.valor) return <span className="text-muted-foreground">Não definido</span>;
  return (
    <span className="font-medium break-words">
      {p.tipo === "data" && /^\d{4}-\d{2}-\d{2}$/.test(p.valor) ? dataCivilBr(p.valor) : p.valor.replaceAll(",", ", ")}
    </span>
  );
}

/**
 * Botão da barra do topo com os parâmetros que mudam a tela aberta e o valor em
 * vigor (usuário, 16/12/2026). Só o administrador: `parametros.visualizar` é do
 * módulo Administração, que nenhum outro perfil recebe, e a API confere de novo.
 */
export function ParametrosDaTela() {
  const rota = usePathname();
  const pode = useAuthStore((s) => s.hasPermission("parametros", "visualizar"));
  const [aberto, setAberto] = useState(false);
  const temParametro = pode && parametrosDaRota(rota).length > 0;

  const { data, isLoading, error } = useQuery({
    queryKey: ["parametros", "da-tela", rota],
    queryFn: () => apiFetch<{ data: SituacaoParametro[] }>("/parametros/da-tela", { query: { rota } }),
    enabled: temParametro && aberto,
    staleTime: 0,
  });

  if (!temParametro) return null;

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="hidden font-normal sm:inline-flex" aria-label="Parâmetros desta tela">
          <SlidersHorizontal className="size-4" />
          <span className="max-lg:hidden">Parâmetros</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[75dvh] w-96 max-w-[calc(100vw-1rem)] space-y-3 overflow-y-auto p-4 text-sm">
        <p className="font-medium">Parâmetros que afetam esta tela</p>
        {isLoading && <p className="text-muted-foreground">Carregando...</p>}
        {error && <p className="text-destructive">Não foi possível ler os parâmetros. Feche e abra de novo.</p>}
        <ul className="divide-y">
          {data?.data.map((p) => (
            <li key={p.chave} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p>{p.nome}</p>
                <p className="font-mono text-[11px] break-all text-muted-foreground">{p.chave}</p>
              </div>
              <div className="max-w-[45%] shrink-0 text-right">
                <Valor p={p} />
                {p.usaPadrao && p.valor !== null && <p className="text-xs text-muted-foreground">padrão do sistema</p>}
              </div>
            </li>
          ))}
        </ul>
        <Link
          href="/admin/parametros"
          onClick={() => setAberto(false)}
          className="inline-block text-xs text-primary underline-offset-4 hover:underline"
        >
          Alterar em Administração &gt; Parâmetros
        </Link>
      </PopoverContent>
    </Popover>
  );
}
