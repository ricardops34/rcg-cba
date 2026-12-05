"use client";

import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { List, Loader2, PenLine, Radar, Users, X } from "lucide-react";
import {
  LEAD_ORIGEM_LABEL,
  LEAD_SITUACAO_LABEL,
  LEAD_TEMPERATURA_LABEL,
  type LeadContexto,
  type LeadMapa,
  type LeadMapaQuery,
  type LeadMapaResultado,
  type LeadOrigem,
  type LeadSituacao,
  type LeadTemperatura,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { LeadAcoes } from "@/components/comercial/lead-acoes";
import { LeadFiltroCnaeMunicipio } from "@/components/comercial/lead-filtros";
import { ColetaLeadsForm } from "@/components/comercial/coleta-leads-form";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import type { PontoArea } from "@/components/comercial/mapa-leads-leaflet";

const MapaLeadsLeaflet = dynamic(() => import("@/components/comercial/mapa-leads-leaflet"), {
  ssr: false,
  loading: () => <Skeleton className="size-full" />,
});

/**
 * CRM > Mapa de Leads (docs/planos/2026-11-20-prospeccao-leads-receita.md,
 * decisões de 21/11/2026).
 *
 * **Para todos**: o vendedor vê os leads dele e age neles (assumir,
 * atividade, WhatsApp, orçamento). **Gerar e distribuir são da supervisão** —
 * a tela só mostra os botões a quem distribui, e a API recusa para os demais.
 *
 * A área desenhada só seleciona o que **já está no mapa**: a Receita não tem
 * coordenadas, então gerar leads numa região é por município, CEP ou rua
 * (o formulário de coleta), e os importados aparecem conforme ganham ponto.
 */

interface VendedorEscopo {
  id: string;
  nome: string;
  nomeReduzido: string | null;
}

type ColorirPor = "situacao" | "temperatura" | "vendedor";

const COR_SITUACAO: Record<LeadSituacao, string> = {
  novo: "#0284c7",
  em_atendimento: "#d97706",
  convertido: "#16a34a",
  descartado: "#9ca3af",
};
const COR_TEMPERATURA: Record<LeadTemperatura, string> = {
  quente: "#dc2626",
  morno: "#d97706",
  frio: "#2563eb",
};
const PALETA = [
  "#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#0891b2",
  "#db2777", "#65a30d", "#92400e", "#4f46e5", "#0f766e", "#be123c",
];
const SEM_VENDEDOR = "#6b7280";

/** O ponto está dentro do polígono? (raio, no plano lat/lng — basta para uma área de cidade). */
function dentro([lat, lng]: PontoArea, area: PontoArea[]) {
  let dentroDe = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [yi, xi] = area[i];
    const [yj, xj] = area[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)
      dentroDe = !dentroDe;
  }
  return dentroDe;
}

const TODOS = "todos";

export default function MapaLeadsPage() {
  const queryClient = useQueryClient();
  const pode = useAuthStore((s) => s.hasPermission);
  const [situacao, setSituacao] = useState<string>(TODOS);
  // Vazio = todos; "fila" = sem vendedor.
  const [vendedorIds, setVendedorIds] = useState<string[]>([]);
  const [origem, setOrigem] = useState<string>(TODOS);
  const [temperatura, setTemperatura] = useState<string>(TODOS);
  const [mei, setMei] = useState<string>(TODOS);
  const [assumido, setAssumido] = useState<string>(TODOS);
  const [cnaes, setCnaes] = useState<string[]>([]);
  const [municipios, setMunicipios] = useState<string[]>([]);
  const [colorir, setColorir] = useState<ColorirPor>("situacao");
  const [selecionado, setSelecionado] = useState<LeadMapa | null>(null);
  const [desenhando, setDesenhando] = useState(false);
  const [area, setArea] = useState<PontoArea[] | null>(null);
  const [destino, setDestino] = useState<string>("");
  const [gerarAberto, setGerarAberto] = useState(false);
  // Lista dos leads do filtro: clicar leva o mapa até o lead (pedido de 21/11/2026).
  const [busca, setBusca] = useState("");
  const [foco, setFoco] = useState<{ latitude: number; longitude: number; chave: number } | null>(
    null,
  );
  const irPara = (l: LeadMapa) => {
    setSelecionado(l);
    setFoco((f) => ({ latitude: l.latitude, longitude: l.longitude, chave: (f?.chave ?? 0) + 1 }));
  };

  const contexto = useQuery({
    queryKey: ["leads", "contexto"],
    queryFn: () => apiFetch<LeadContexto>("/leads/contexto"),
  });
  const distribui = !!contexto.data?.distribui && pode("leads", "editar");
  const podeGerar = distribui && pode("prospeccao-leads", "cadastrar");

  const filtro: LeadMapaQuery = useMemo(
    () => ({
      ...(situacao !== TODOS ? { situacao: situacao as LeadSituacao } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
      ...(origem !== TODOS ? { origem: origem as LeadOrigem } : {}),
      ...(temperatura !== TODOS ? { temperatura: temperatura as LeadTemperatura } : {}),
      ...(mei !== TODOS ? { mei: mei as "sim" | "nao" } : {}),
      ...(assumido !== TODOS ? { assumido: assumido as "sim" | "nao" } : {}),
      ...(cnaes.length ? { cnae: cnaes.join(",") } : {}),
      ...(municipios.length ? { municipio: municipios.join(",") } : {}),
    }),
    [situacao, vendedorIds, origem, temperatura, mei, assumido, cnaes, municipios],
  );
  const chaveFiltro = JSON.stringify(filtro);

  const mapa = useQuery({
    queryKey: ["mapa-leads", filtro],
    queryFn: () =>
      apiFetch<LeadMapaResultado>("/leads/mapa", { query: filtro as Record<string, string> }),
  });
  const leads = useMemo(() => mapa.data?.leads ?? [], [mapa.data]);

  const vendedoresQuery = useQuery({
    queryKey: ["escopo", "vendedores"],
    queryFn: () =>
      apiFetch<{ data: VendedorEscopo[]; restrito: boolean }>("/escopo/vendedores"),
    enabled: distribui,
  });
  const vendedores = vendedoresQuery.data?.data ?? [];

  // Cor do vendedor: estável pela ordem da lista da equipe.
  const corDoVendedor = useMemo(() => {
    const m = new Map<string, string>();
    [...new Set(leads.map((l) => l.vendedorId).filter((v): v is string => !!v))]
      .sort()
      .forEach((id, i) => m.set(id, PALETA[i % PALETA.length]));
    return m;
  }, [leads]);
  const corDe = useCallback(
    (l: LeadMapa) =>
      colorir === "situacao"
        ? COR_SITUACAO[l.situacao]
        : colorir === "temperatura"
          ? COR_TEMPERATURA[l.temperatura]
          : l.vendedorId
            ? (corDoVendedor.get(l.vendedorId) ?? SEM_VENDEDOR)
            : SEM_VENDEDOR,
    [colorir, corDoVendedor],
  );

  const legenda = useMemo(() => {
    const conta = new Map<string, { rotulo: string; cor: string; total: number }>();
    for (const l of leads) {
      const [chave, rotulo] =
        colorir === "situacao"
          ? [l.situacao, LEAD_SITUACAO_LABEL[l.situacao]]
          : colorir === "temperatura"
            ? [l.temperatura, LEAD_TEMPERATURA_LABEL[l.temperatura]]
            : [l.vendedorId ?? "fila", l.vendedorNome ?? "Sem vendedor (fila)"];
      const g = conta.get(chave) ?? { rotulo, cor: corDe(l), total: 0 };
      g.total++;
      conta.set(chave, g);
    }
    return [...conta.values()].sort((a, b) => b.total - a.total);
  }, [leads, colorir, corDe]);

  // A lista: a busca filtra pelo nome, bairro, cidade e CNAE; ordem alfabética.
  const LIMITE_LISTA = 300;
  const listados = useMemo(() => {
    const norm = (v: string) =>
      v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const palavras = norm(busca).split(/\s+/).filter(Boolean);
    return leads
      .filter((l) => {
        if (!palavras.length) return true;
        const alvo = norm([l.titulo, l.bairro, l.municipio, l.cnae, l.vendedorNome].join(" "));
        return palavras.every((p) => alvo.includes(p));
      })
      .sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
  }, [leads, busca]);

  const selecionados = useMemo(
    () =>
      new Set(
        area
          ? leads.filter((l) => dentro([l.latitude, l.longitude], area)).map((l) => l.id)
          : [],
      ),
    [leads, area],
  );

  const distribuir = useMutation({
    mutationFn: () =>
      apiFetch<{ distribuidos: number; ignorados: number }>("/leads/distribuir", {
        method: "POST",
        body: {
          leadIds: [...selecionados],
          vendedorId: destino === "fila" ? null : destino,
        },
      }),
    onSuccess: (r) => {
      toast.success(
        r.distribuidos === 1 ? "1 lead distribuído." : `${r.distribuidos} leads distribuídos.`,
      );
      setArea(null);
      setDestino("");
      void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível distribuir."),
  });

  const filtroSelect = (
    rotulo: string,
    valor: string,
    onChange: (v: string) => void,
    opcoes: { valor: string; rotulo: string }[],
    largura = "w-40",
  ) => (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <Select value={valor} onValueChange={onChange}>
        <SelectTrigger className={`h-8 ${largura}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {opcoes.map((o) => (
            <SelectItem key={o.valor} value={o.valor}>
              {o.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const numero = (v: number) => v.toLocaleString("pt-BR");

  return (
    <div data-tour="rotina" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">
            {mapa.data
              ? `${numero(leads.length)} no mapa${
                  mapa.data.semCoordenada
                    ? ` · ${numero(mapa.data.semCoordenada)} sem coordenada (não aparecem)`
                    : ""
                }${mapa.data.limitado ? " · mostrando os mais recentes" : ""}`
              : "Carregando…"}
          </p>
        </div>
        {distribui && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={desenhando ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setDesenhando((d) => !d);
                setSelecionado(null);
              }}
            >
              <PenLine className="size-4" />
              {desenhando ? "Desenhando… (duplo clique fecha)" : "Selecionar área"}
            </Button>
            {podeGerar && (
              <Button size="sm" onClick={() => setGerarAberto(true)}>
                <Radar className="size-4" />
                Gerar leads
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        {filtroSelect("Situação", situacao, setSituacao, [
          { valor: TODOS, rotulo: "Abertos" },
          ...(Object.keys(LEAD_SITUACAO_LABEL) as LeadSituacao[]).map((s) => ({
            valor: s,
            rotulo: LEAD_SITUACAO_LABEL[s],
          })),
        ])}
        {distribui &&
          (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Vendedor</p>
              <div className="w-48">
                <VendedoresMultiSelect
                  compacto
                  value={vendedorIds}
                  onChange={setVendedorIds}
                  opcoes={vendedores}
                  extras={[{ id: "fila", rotulo: "Sem vendedor (fila)" }]}
                />
              </div>
            </div>
          )}
        {filtroSelect("Temperatura", temperatura, setTemperatura, [
          { valor: TODOS, rotulo: "Todas" },
          ...(Object.keys(LEAD_TEMPERATURA_LABEL) as LeadTemperatura[]).map((t) => ({
            valor: t,
            rotulo: LEAD_TEMPERATURA_LABEL[t],
          })),
        ])}
        {filtroSelect("Origem", origem, setOrigem, [
          { valor: TODOS, rotulo: "Todas" },
          ...(Object.keys(LEAD_ORIGEM_LABEL) as LeadOrigem[]).map((o) => ({
            valor: o,
            rotulo: LEAD_ORIGEM_LABEL[o],
          })),
        ])}
        {filtroSelect("MEI", mei, setMei, [
          { valor: TODOS, rotulo: "Todos" },
          { valor: "nao", rotulo: "Sem MEI" },
          { valor: "sim", rotulo: "Só MEI" },
        ])}
        {filtroSelect("Assumido", assumido, setAssumido, [
          { valor: TODOS, rotulo: "Todos" },
          { valor: "nao", rotulo: "Ainda não assumido" },
          { valor: "sim", rotulo: "Assumido" },
        ])}
        <LeadFiltroCnaeMunicipio
          cnaes={cnaes}
          onCnaes={setCnaes}
          municipios={municipios}
          onMunicipios={setMunicipios}
        />
        {filtroSelect("Cor por", colorir, (v) => setColorir(v as ColorirPor), [
          { valor: "situacao", rotulo: "Situação" },
          { valor: "temperatura", rotulo: "Temperatura" },
          { valor: "vendedor", rotulo: "Vendedor" },
        ])}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_20rem]">
        <div className="relative h-[65vh] min-h-96 overflow-hidden rounded-lg border">
          {mapa.isLoading ? (
            <Skeleton className="size-full" />
          ) : (
            <MapaLeadsLeaflet
              leads={leads}
              chaveFiltro={chaveFiltro}
              corDe={corDe}
              selecionados={selecionados}
              destacadoId={selecionado?.id ?? null}
              foco={foco}
              desenhando={desenhando}
              area={area}
              onClique={setSelecionado}
              onArea={(pontos) => {
                setArea(pontos);
                setDesenhando(false);
              }}
            />
          )}
        </div>

        <div className="space-y-3">
          {area && distribui && (
            <Card>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">
                    <Users className="mr-1 inline size-4" />
                    {numero(selecionados.size)} lead(s) na área
                  </p>
                  <Button aria-label="Fechar" variant="ghost" size="icon-sm" onClick={() => setArea(null)}>
                    <X className="size-4" />
                  </Button>
                </div>
                <Select value={destino} onValueChange={setDestino}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Distribuir para…" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fila">Devolver à fila</SelectItem>
                    {vendedores.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.nomeReduzido || v.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  className="w-full"
                  disabled={!destino || selecionados.size === 0 || distribuir.isPending}
                  onClick={() => distribuir.mutate()}
                >
                  {distribuir.isPending && <Loader2 className="size-4 animate-spin" />}
                  Distribuir
                </Button>
                <p className="text-sm text-muted-foreground">
                  Só os leads abertos que estão no mapa com o filtro atual. Cada um entra no
                  histórico, e o vendedor recebe um aviso.
                </p>
              </CardContent>
            </Card>
          )}

          {selecionado ? (
            <Card>
              <CardContent className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium leading-tight">{selecionado.titulo}</p>
                  <Button aria-label="Fechar" variant="ghost" size="icon-sm" onClick={() => setSelecionado(null)}>
                    <X className="size-4" />
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Badge variant="outline">{LEAD_SITUACAO_LABEL[selecionado.situacao]}</Badge>
                  <Badge variant="outline">{LEAD_TEMPERATURA_LABEL[selecionado.temperatura]}</Badge>
                  <Badge variant="secondary">{LEAD_ORIGEM_LABEL[selecionado.origem]}</Badge>
                  {selecionado.mei && <Badge variant="secondary">MEI</Badge>}
                </div>
                <div className="space-y-0.5 text-xs text-muted-foreground">
                  {selecionado.cnae && <p>{selecionado.cnae}</p>}
                  {selecionado.porte && <p>{selecionado.porte}</p>}
                  <p>
                    {[selecionado.bairro, selecionado.municipio, selecionado.uf]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {selecionado.aproximada && (
                    <p className="text-amber-700 dark:text-amber-400">
                      Localização aproximada (bairro ou cidade).
                    </p>
                  )}
                  <p>
                    {selecionado.vendedorNome
                      ? `Com ${selecionado.vendedorNome}`
                      : "Sem vendedor (na fila)"}
                    {selecionado.vendedorId &&
                      (selecionado.assumidoEm ? " · assumido" : " · ainda não assumido")}
                    {selecionado.primeiroAtendimentoEm && " · já atendido"}
                  </p>
                </div>
                <LeadAcoes
                  compacto
                  comDados
                  lead={{
                    id: selecionado.id,
                    titulo: selecionado.titulo,
                    telefone: selecionado.telefone,
                    vendedorId: selecionado.vendedorId,
                    assumidoEm: selecionado.assumidoEm,
                    situacao: selecionado.situacao,
                  }}
                  meuVendedorId={contexto.data?.vendedorId ?? null}
                />
              </CardContent>
            </Card>
          ) : (
            !area && (
              <Card>
                <CardContent className="text-sm text-muted-foreground">
                  Clique num lead para ver os dados e agir.
                  {distribui &&
                    " Para distribuir vários, use “Selecionar área” e desenhe em volta deles."}
                </CardContent>
              </Card>
            )
          )}

          <Card>
            <CardContent className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">
                  <List className="mr-1 inline size-4" />
                  Leads do filtro
                </p>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {numero(listados.length)}
                </span>
              </div>
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nome, bairro, cidade, CNAE…"
                className="h-8"
              />
              {listados.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">
                  {leads.length ? "Nenhum lead com essa busca." : "Nenhum lead no mapa com este filtro."}
                </p>
              ) : (
                <ul className="-mx-2 max-h-80 divide-y overflow-y-auto">
                  {listados.slice(0, LIMITE_LISTA).map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => irPara(l)}
                        className={`flex w-full items-start gap-2 px-2 py-1.5 text-left hover:bg-muted/60 ${
                          selecionado?.id === l.id ? "bg-muted" : ""
                        }`}
                      >
                        <span
                          className="mt-1.5 size-2.5 shrink-0 rounded-sm"
                          style={{ background: corDe(l) }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{l.titulo}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[l.bairro, l.municipio].filter(Boolean).join(" · ")}
                            {l.vendedorNome ? ` · ${l.vendedorNome}` : ""}
                            {l.aproximada ? " · aprox." : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {listados.length > LIMITE_LISTA && (
                <p className="text-sm text-muted-foreground">
                  Mostrando {LIMITE_LISTA} de {numero(listados.length)}: refine a busca ou o filtro.
                </p>
              )}
            </CardContent>
          </Card>

          {legenda.length > 0 && (
            <Card>
              <CardContent className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Legenda</p>
                {legenda.map((g) => (
                  <p key={g.rotulo} className="flex items-center gap-2 text-sm">
                    <span className="size-3 rounded-sm" style={{ background: g.cor }} />
                    <span className="flex-1 truncate">{g.rotulo}</span>
                    <span className="tabular-nums text-muted-foreground">{numero(g.total)}</span>
                  </p>
                ))}
                <p className="pt-1 text-xs text-muted-foreground">
                  Contorno tracejado e mais claro: localização aproximada.
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {podeGerar && (
        <Sheet open={gerarAberto} onOpenChange={setGerarAberto}>
          <ResizableSheetContent
            defaultWidth={760}
            storageKey="plataforma-cortina-largura-gerar-leads"
          >
            <SheetHeader>
              <SheetTitle>Gerar leads na base da Receita</SheetTitle>
            </SheetHeader>
            <div className="px-4 pb-6">
              <p className="mb-4 text-sm text-muted-foreground">
                A Receita não tem coordenadas: a região se escolhe por município, CEP ou rua. Os
                leads importados aparecem no mapa conforme recebem a coordenada.
              </p>
              <ColetaLeadsForm onIniciada={() => setGerarAberto(false)} />
            </div>
          </ResizableSheetContent>
        </Sheet>
      )}
    </div>
  );
}
