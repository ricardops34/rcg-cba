"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { GeocodificacaoEmpresaLocal, PosicaoClienteMapaQuery } from "@plataforma/contracts";
import { Card, CardContent } from "@/components/ui/card";
import { RotasPainel, type ParadaEscolhida } from "@/components/gerencial/rotas-painel";
import type { RotaNoMapa } from "@/components/comercial/mapa-clientes-leaflet";
import { apiFetch } from "@/lib/api-client";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { PosicaoClienteSheet } from "@/components/comercial/posicao-cliente-sheet";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { Filtro, MapaClientesPainel } from "@/components/comercial/mapa-clientes-dialog";

const TODOS = "todos";

/**
 * Tela própria de mapa (20/11/2026, docs/planos/2026-11-20-mapas-clientes-rotas.md):
 * Comercial > Mapa de Clientes e Gerencial > Mapa e Rotas. Os filtros daqui
 * vão ao servidor (UF, município, vendedor, dias sem compra, Top N pelo
 * faturamento do período); o painel tem os de exibição. O vendedor vê só a
 * carteira dele — o escopo é do servidor.
 */
export function MapaClientesTela({
  descricao,
  mostrarInicial = "clientes",
  comRotas = false,
}: {
  /** Não aparece na tela: o título fica na barra do topo (docs/padrao-telas.md). */
  titulo?: string;
  descricao: string;
  mostrarInicial?: "ambos" | "clientes" | "leads";
  /** Gerencial: painel de rotas de visita ao lado do mapa. */
  comRotas?: boolean;
}) {
  // Seleção da rota pela lista do painel (o clique no mapa abre o balão); o
  // mapa só destaca os escolhidos.
  const [escolhidas, setEscolhidas] = useState<ParadaEscolhida[]>([]);
  const [rotaNoMapa, setRotaNoMapa] = useState<RotaNoMapa | null>(null);
  // GEO_ROTAS_LIGADAS desligado: a tela fica só com o mapa, sem o painel.
  const { data: rotasLigadas } = useQuery({
    queryKey: ["geocodificacao", "empresa"],
    queryFn: () => apiFetch<GeocodificacaoEmpresaLocal>("/geocodificacao/empresa"),
    enabled: comRotas,
    staleTime: 5 * 60_000,
    select: (e) => e.rotas,
  });
  const mostrarRotas = comRotas && rotasLigadas === true;
  const selecao = useMemo(
    () => (escolhidas.length ? { ids: new Set(escolhidas.map((e) => e.id)) } : null),
    [escolhidas],
  );
  // Situação vai ao servidor: só ativos por padrão, para não esbarrar no
  // limite de pins com a carteira inteira (inativos são a maioria da base).
  const [situacao, setSituacao] = useState<"ativos" | "inativos" | "todos">("ativos");
  const [uf, setUf] = useState(TODOS);
  const [municipio, setMunicipio] = useState(TODOS);
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  const [dias, setDias] = useState(TODOS);
  const [topN, setTopN] = useState(TODOS);
  const [periodo, setPeriodo] = useState("12");
  const [posicaoId, setPosicaoId] = useState<string | null>(null);

  const valor = (v: string) => (v === TODOS ? undefined : v);

  const ufs = useQuery({
    queryKey: ["clientes", "ufs-escopo", valor(municipio), vendedorIds],
    queryFn: () =>
      apiFetch<{ data: { uf: string; total: number }[] }>("/clientes/ufs-escopo", {
        query: { municipio: valor(municipio), vendedorIds },
      }),
  });
  const municipios = useQuery({
    queryKey: ["clientes", "municipios-escopo", valor(uf), vendedorIds],
    queryFn: () =>
      apiFetch<{ data: { municipio: string; total: number }[] }>("/clientes/municipios-escopo", {
        query: { uf: valor(uf), vendedorIds },
      }),
  });
  const vendedores = useVendedoresEscopo({ apenasComCliente: true });

  const filtros = useMemo<PosicaoClienteMapaQuery>(
    () => ({
      ...(situacao !== "todos" ? { ativo: situacao === "ativos" } : {}),
      ...(valor(uf) ? { uf } : {}),
      ...(valor(municipio) ? { municipio } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
      ...(valor(dias) ? { diasSemComprar: Number(dias) } : {}),
      ...(valor(topN) ? { topN: Number(topN) } : {}),
      periodoMeses: Number(periodo),
    }),
    [situacao, uf, municipio, vendedorIds, dias, topN, periodo],
  );

  return (
    <div className="flex h-[calc(100svh-6rem)] flex-col gap-3">
      <div>
        <p className="text-sm text-muted-foreground">{descricao}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Filtro
          rotulo="Clientes"
          valor={situacao}
          onChange={(v) => setSituacao(v as typeof situacao)}
          opcoes={[
            { valor: "ativos", rotulo: "Ativos" },
            { valor: "inativos", rotulo: "Inativos" },
            { valor: "todos", rotulo: "Todos" },
          ]}
          largura="w-28"
        />
        <Filtro
          rotulo="UF"
          valor={uf}
          onChange={(v) => {
            setUf(v);
            setMunicipio(TODOS);
          }}
          opcoes={[
            { valor: TODOS, rotulo: "Todas" },
            ...(ufs.data?.data ?? []).map((u) => ({ valor: u.uf, rotulo: `${u.uf} (${u.total})` })),
          ]}
          largura="w-28"
        />
        <Filtro
          rotulo="Cidade"
          valor={municipio}
          onChange={setMunicipio}
          opcoes={[
            { valor: TODOS, rotulo: "Todas" },
            ...(municipios.data?.data ?? []).map((m) => ({
              valor: m.municipio,
              rotulo: `${m.municipio} (${m.total})`,
            })),
          ]}
          largura="w-56"
        />
        {!vendedores.data?.restrito && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Vendedor</span>
            <div className="w-56">
              <VendedoresMultiSelect
                compacto
                value={vendedorIds}
                onChange={setVendedorIds}
                // Só quem tem cliente ativo na carteira (o escopo já vem do servidor).
                opcoes={(vendedores.data?.data ?? []).filter((v) => v.totalClientes > 0)}
              />
            </div>
          </div>
        )}
        <Filtro
          rotulo="Sem compra há"
          valor={dias}
          onChange={setDias}
          opcoes={[
            { valor: TODOS, rotulo: "Qualquer" },
            { valor: "30", rotulo: "30+ dias" },
            { valor: "60", rotulo: "60+ dias" },
            { valor: "90", rotulo: "90+ dias" },
            { valor: "180", rotulo: "180+ dias" },
            { valor: "365", rotulo: "1 ano ou mais" },
          ]}
          largura="w-36"
        />
        <Filtro
          rotulo="Top"
          valor={topN}
          onChange={setTopN}
          opcoes={[
            { valor: TODOS, rotulo: "Todos" },
            { valor: "10", rotulo: "10 que mais compram" },
            { valor: "20", rotulo: "20 que mais compram" },
            { valor: "50", rotulo: "50 que mais compram" },
            { valor: "100", rotulo: "100 que mais compram" },
          ]}
          largura="w-48"
        />
        <Filtro
          rotulo="Período"
          valor={periodo}
          onChange={setPeriodo}
          opcoes={[
            { valor: "3", rotulo: "3 meses" },
            { valor: "6", rotulo: "6 meses" },
            { valor: "12", rotulo: "12 meses" },
            { valor: "24", rotulo: "24 meses" },
          ]}
          largura="w-32"
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
        {mostrarRotas && (
          <Card className="flex min-h-0 flex-col md:w-96 md:shrink-0">
            <CardContent className="flex min-h-0 flex-1 flex-col">
              <RotasPainel
                escolhidas={escolhidas}
                onEscolhidasChange={setEscolhidas}
                onRota={setRotaNoMapa}
                filtros={filtros}
              />
            </CardContent>
          </Card>
        )}
        <div className="flex min-h-0 flex-1 flex-col">
          <MapaClientesPainel
            filtros={filtros}
            onAbrirPosicao={setPosicaoId}
            mostrarInicial={mostrarInicial}
            selecao={selecao}
            rota={rotaNoMapa}
          />
        </div>
      </div>

      <PosicaoClienteSheet clienteId={posicaoId} onOpenChange={(a) => !a && setPosicaoId(null)} />
    </div>
  );
}
