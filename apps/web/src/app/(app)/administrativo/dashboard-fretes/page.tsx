"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { ENTREGAS_MAX_DIAS, type DashboardFretes, type FretePapel } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { PAPEIS_FRETE } from "@/lib/papel-frete";
import { periodoComparado, periodoDoAtalho, type Comparacao, type Periodo } from "@/lib/periodo-comparativo";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { EntregasDashboard } from "@/components/fiscal/entregas-dashboard";
import { EntregasPendentes } from "@/components/fiscal/entregas-pendentes";
import { FretesDashboard } from "@/components/fiscal/fretes-dashboard";
import { AtalhosPeriodo, Escolha, SelecaoComparacao } from "@/components/graficos/painel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Administrativo > Dashboard de Fretes (16/12/2026): atrasos e ocorrências das
 * entregas, e o custo delas. O clique leva à lista em Entregas ou em Fretes, com
 * o mesmo período e transportadora.
 */
export default function DashboardFretesPage() {
  const router = useRouter();
  const temPermissao = useAuthStore((s) => s.hasPermission);
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("tres"));
  const [comparacao, setComparacao] = useState<Comparacao>("anterior");
  const [transportadora, setTransportadora] = useState<string | undefined>();
  const [papel, setPapel] = useState<FretePapel>("venda");
  const { de, ate } = periodo;
  const periodoOk =
    !!de && !!ate && de <= ate && Date.parse(ate) - Date.parse(de) <= ENTREGAS_MAX_DIAS * 86_400_000;
  const anterior = periodoOk ? periodoComparado(periodo, comparacao) : null;

  const usePainel = (p: Periodo | null, manter: boolean) =>
    useQuery({
      queryKey: ["dashboard-fretes", p?.de, p?.ate, transportadora, papel],
      queryFn: () =>
        apiFetch<DashboardFretes>("/fretes/dashboard", {
          query: { de: p!.de, ate: p!.ate, transportadora, papel },
        }),
      enabled: !!p,
      placeholderData: manter ? keepPreviousData : undefined,
    });
  const atual = usePainel(periodoOk ? periodo : null, true);
  const comparada = usePainel(anterior, false);
  const r = atual.data;
  const a = anterior ? comparada.data : undefined;

  const abrir = (rota: "entregas" | "fretes", filtros: Record<string, string>) =>
    router.push(
      `/administrativo/${rota}?${new URLSearchParams({
        de,
        ate,
        ...(transportadora ? { transportadora } : {}),
        ...(rota === "fretes" ? { papel } : {}),
        ...filtros,
      })}`,
    );
  const abreEntregas = temPermissao("entregas", "visualizar");
  const abreFretes = temPermissao("fretes", "visualizar");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Escolha opcoes={PAPEIS_FRETE} valor={papel} onChange={setPapel} />
        <AtalhosPeriodo periodo={periodo} onChange={setPeriodo} />
        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <Input
            type="date"
            aria-label="Emissão de"
            className="w-38"
            value={de}
            onChange={(e) => setPeriodo({ de: e.target.value, ate })}
          />
          até
          <Input
            type="date"
            aria-label="Emissão até"
            className="w-38"
            value={ate}
            onChange={(e) => setPeriodo({ de, ate: e.target.value })}
          />
        </div>
        <SelecaoComparacao valor={comparacao} onChange={setComparacao} />
        <Select
          value={transportadora ?? "none"}
          onValueChange={(v) => setTransportadora(v === "none" ? undefined : v)}
        >
          <SelectTrigger className="w-64" aria-label="Transportadora">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Todas as transportadoras</SelectItem>
            {(r?.transportadoras ?? []).map((t) => (
              <SelectItem key={t.chave} value={t.chave}>
                {t.nome}
              </SelectItem>
            ))}
            {transportadora && !r?.transportadoras.some((t) => t.chave === transportadora) && (
              <SelectItem value={transportadora}>Sem movimento no período</SelectItem>
            )}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="icon"
          aria-label="Atualizar"
          disabled={!periodoOk || atual.isFetching}
          onClick={() => {
            void atual.refetch();
            if (anterior) void comparada.refetch();
          }}
        >
          <RefreshCw className={cn("size-4", atual.isFetching && "animate-spin")} />
        </Button>
      </div>

      {!periodoOk ? (
        <p className="text-sm text-destructive">Informe um período válido, de até um ano.</p>
      ) : atual.error ? (
        <p className="text-sm text-destructive">{atual.error.message}</p>
      ) : !r ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            Emissão de {dataCivilBr(de)} até {dataCivilBr(ate)}
            {anterior &&
              (a
                ? `, comparada com ${dataCivilBr(anterior.de)} até ${dataCivilBr(anterior.ate)}`
                : comparada.error
                  ? ". Não foi possível carregar o período comparado"
                  : ". Carregando o período comparado...")}
          </p>
          {papel !== "compra" && (
            <>
              <h2 className="text-base font-semibold">Entregas das vendas</h2>
              <EntregasDashboard
                linhas={r.entregas}
                periodo={periodo}
                antes={a?.entregas}
                periodoAntes={anterior}
                rastreioAtivo={r.rastreioAtivo}
                pendentes={<EntregasPendentes linhas={r.entregas} rastreioAtivo={r.rastreioAtivo} />}
                onNotas={abreEntregas ? (filtro) => abrir("entregas", { filtro }) : undefined}
                onTransportadora={setTransportadora}
                onVerTransportadoras={
                  abreEntregas ? () => abrir("entregas", { aba: "transportadoras" }) : undefined
                }
              />
            </>
          )}
          <div className="flex flex-wrap items-baseline justify-between gap-2 pt-4">
            <h2 className="text-base font-semibold">
              {papel === "compra" ? "Custo do frete das compras" : "Custo do frete"}
            </h2>
            {abreFretes && (
              <button
                type="button"
                className="text-sm text-primary hover:underline"
                onClick={() => abrir("fretes", { aba: "relacao" })}
              >
                Ver a relação CT-e × NF-e transportada
              </button>
            )}
          </div>
          <FretesDashboard
            r={r.fretes}
            periodo={periodo}
            antes={a?.fretes}
            periodoAntes={anterior}
            transportadora={transportadora}
            papel={papel}
            onConsulta={
              abreFretes
                ? (c) => abrir("fretes", c === "repetidos" ? { aba: "ctes", filtro: c } : { aba: c })
                : undefined
            }
            onTransportadora={setTransportadora}
          />
        </>
      )}
    </div>
  );
}
