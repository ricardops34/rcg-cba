"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Bookmark,
  Building2,
  Columns3,
  ListOrdered,
  Plus,
  Tag,
  Trash2,
  Flame,
  List,
  Loader2,
  MapPin,
  MessageCircle,
  Snowflake,
  Thermometer,
} from "lucide-react";
import type {
  Lead,
  LeadVisao,
  LeadContexto,
  LeadOrigem,
  LeadSituacao,
  LeadTemperatura,
} from "@plataforma/contracts";
import {
  LEAD_ETAPA_LABEL,
  LEAD_ETAPAS,
  LEAD_ORIGEM_LABEL,
  LEAD_SITUACAO_LABEL,
  LEAD_TEMPERATURA_LABEL,
} from "@plataforma/contracts";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { useAuthStore } from "@/stores/auth-store";
import { ApiError, apiFetch } from "@/lib/api-client";
import { CrudHeader } from "@/components/crud/crud-header";
import {
  QuickFilterButton,
  QuickFilterGroup,
} from "@/components/crud/quick-filter-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { LeadEnderecoDialog } from "@/components/comercial/lead-endereco-dialog";
import { LeadAcoes } from "@/components/comercial/lead-acoes";
import { LeadFiltroCnaeMunicipio } from "@/components/comercial/lead-filtros";
import { LeadFicha } from "@/components/comercial/lead-ficha";
import { LeadsKanban } from "@/components/comercial/leads-kanban";
import { EtapaBadge, ProximoPassoLinha } from "@/components/comercial/lead-trabalho";
import {
  EtiquetaChip,
  GerenciarEtiquetasDialog,
  NovoLeadDialog,
  useEtiquetas,
} from "@/components/comercial/lead-organizacao";
import { Input } from "@/components/ui/input";
import {
  GerenciarCadenciasDialog,
  useCadencias,
} from "@/components/comercial/lead-cadencias";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";

/**
 * Leads: quem ainda não é cliente. Vêm de três origens:
 *
 * - **WhatsApp** — quem procurou a empresa pelo número institucional. O que
 *   aparece é **o que a pessoa disse**, nada conferido; o telefone é o único
 *   dado que não depende do que ela conta.
 * - **Receita** — empresas coletadas na base pública (prospecção, 20/11/2026):
 *   razão social, CNPJ, CNAE e o resto vêm do cadastro da Receita.
 * - **Manual** — cadastrado aqui ("Novo lead", 03/12/2026): o vendedor que
 *   cadastra fica como dono; a supervisão escolhe o vendedor ou deixa na fila.
 *
 * Aqui se distribui e se trabalha o lead: a ficha
 * (clique no nome) tem etapa, próximo passo, contatos e anotações, e o Kanban
 * mostra os abertos por etapa (docs/planos/2026-12-03-trabalhar-o-lead.md).
 *
 * Quem vê o quê é decidido pela API (`LeadsService.listar`): quem tem equipe
 * abaixo vê a fila inteira, quem não tem vê só o que lhe foi entregue.
 */

interface VendedorEscopo {
  id: string;
  nome: string;
  nomeReduzido: string | null;
}

const ICONE_TEMPERATURA: Record<LeadTemperatura, typeof Flame> = {
  quente: Flame,
  morno: Thermometer,
  frio: Snowflake,
};

const COR_TEMPERATURA: Record<LeadTemperatura, string> = {
  quente: "bg-red-500/10 text-red-700 dark:text-red-400",
  morno: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  frio: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
};

/**
 * Visões prontas (pedido do usuário, 03/12/2026: "visões iniciais para ajudar
 * o uso e o entendimento"): iguais para todos, mostram como os filtros se
 * combinam. Filtro omitido volta ao padrão ao aplicar. `supervisao`: só para
 * quem distribui (a fila e o "não assumido" são o trabalho dela).
 */
const VISOES_PRONTAS: {
  nome: string;
  descricao: string;
  supervisao?: boolean;
  filtros: LeadVisao["filtros"];
}[] = [
  {
    nome: "Para fazer hoje",
    descricao: "Próximo passo marcado para hoje",
    filtros: { situacao: "todas", proximoPasso: "hoje" },
  },
  {
    nome: "Atrasados",
    descricao: "O próximo passo já venceu",
    filtros: { situacao: "todas", proximoPasso: "atrasado" },
  },
  {
    nome: "Sem próximo passo",
    descricao: "Leads abertos sem nada marcado — o que esfria primeiro",
    filtros: { situacao: "todas", proximoPasso: "sem" },
  },
  {
    nome: "Funil no Kanban",
    descricao: "Abertos por etapa, para arrastar entre as colunas",
    filtros: { visao: "kanban" },
  },
  {
    nome: "Quentes em atendimento",
    descricao: "Prontos para comprar e já com vendedor",
    filtros: { situacao: "em_atendimento", temperatura: "quente" },
  },
  {
    nome: "Prospecção (Receita) no Kanban",
    descricao: "Empresas coletadas na Receita, por etapa",
    filtros: { visao: "kanban", origem: "receita" },
  },
  {
    nome: "Fila sem vendedor",
    descricao: "Novos esperando ser entregues",
    supervisao: true,
    filtros: { situacao: "novo", vendedores: ["fila"] },
  },
  {
    nome: "Entregues e não assumidos",
    descricao: "O vendedor recebeu e ainda não clicou em Assumir",
    supervisao: true,
    filtros: { situacao: "em_atendimento", assumido: "nao" },
  },
];

const SITUACOES: { valor: LeadSituacao | null; rotulo: string }[] = [
  // "Novos" é o padrão da tela: a fila do que ainda não foi decidido é o
  // trabalho; o resto é consulta.
  { valor: "novo", rotulo: "Novos" },
  { valor: "em_atendimento", rotulo: "Em atendimento" },
  { valor: "convertido", rotulo: "Convertidos" },
  { valor: "descartado", rotulo: "Descartados" },
  { valor: null, rotulo: "Todos" },
];

const ORIGENS: { valor: LeadOrigem | null; rotulo: string }[] = [
  { valor: null, rotulo: "Todas as origens" },
  { valor: "whatsapp", rotulo: "WhatsApp" },
  { valor: "receita", rotulo: "Receita" },
  { valor: "manual", rotulo: "Manual" },
];

/** "12.345.678/0001-90" a partir dos dígitos. */
function cnpjBr(valor: string) {
  const d = valor.replace(/\D/g, "");
  if (d.length !== 14) return valor;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** "(67) 99988-7766" a partir do que veio do WhatsApp (com ou sem DDI). */
function telefoneBr(valor: string) {
  const so = valor.replace(/\D/g, "");
  const sem = so.startsWith("55") && so.length > 11 ? so.slice(2) : so;
  if (sem.length === 11)
    return `(${sem.slice(0, 2)}) ${sem.slice(2, 7)}-${sem.slice(7)}`;
  if (sem.length === 10)
    return `(${sem.slice(0, 2)}) ${sem.slice(2, 6)}-${sem.slice(6)}`;
  return valor;
}

function quando(iso: string) {
  const minutos = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return `há ${dias} d`;
  return new Date(iso).toLocaleDateString("pt-BR");
}

export default function LeadsPage() {
  const [search, setSearch] = useState("");
  const [situacao, setSituacao] = useState<LeadSituacao | null>("novo");
  const [origem, setOrigem] = useState<LeadOrigem | null>(null);
  const [page, setPage] = useState(1);
  const [leadEndereco, setLeadEndereco] = useState<Lead | null>(null);
  // `?lead=` (link do mapa de clientes, avisos) abre a ficha direto.
  const leadDaUrl = useSearchParams().get("lead");
  const [fichaId, setFichaId] = useState<string | null>(leadDaUrl);
  const [etiquetaFiltro, setEtiquetaFiltro] = useState("todas");
  const [novoAberto, setNovoAberto] = useState(false);
  const [etiquetasAberto, setEtiquetasAberto] = useState(false);
  const [cadenciasAberto, setCadenciasAberto] = useState(false);
  // Rodízio (Fase 3): os vendedores entre os quais repartir a seleção.
  const [rodizio, setRodizio] = useState<Set<string>>(new Set());
  const [cadenciaLote, setCadenciaLote] = useState("");
  const [nomeVisao, setNomeVisao] = useState("");
  const [visao, setVisao] = useState<"lista" | "kanban">("lista");
  const [etapa, setEtapa] = useState("todas");
  const [proximoPasso, setProximoPasso] = useState("todos");
  // Filtros (pedido de 21/11/2026): os mesmos do Mapa de Leads.
  // Vazio = todos; "fila" = sem vendedor (junto de vendedores, um ou outro).
  const [vendedorFiltro, setVendedorFiltro] = useState<string[]>([]);
  const [cnaes, setCnaes] = useState<string[]>([]);
  const [municipios, setMunicipios] = useState<string[]>([]);
  const [mei, setMei] = useState("todos");
  const [temperatura, setTemperatura] = useState("todas");
  const [assumido, setAssumido] = useState("todos");
  const mudaFiltro = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
    setMarcados(new Set());
  };
  // Seleção para distribuir em lote (só quem distribui).
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [destino, setDestino] = useState("");

  const podeEditar = useAuthStore((s) => s.hasPermission("leads", "editar"));
  // Distribuir é da supervisão (a API recusa para o vendedor); o vendedor
  // "assume" o que recebeu.
  const contextoQuery = useQuery({
    queryKey: ["leads", "contexto"],
    queryFn: () => apiFetch<LeadContexto>("/leads/contexto"),
  });
  const podeDistribuir = podeEditar && !!contextoQuery.data?.distribui;
  const meuVendedorId = contextoQuery.data?.vendedorId ?? null;

  // Filtros comuns à lista e ao Kanban (o Kanban é só de abertos, por etapa).
  const filtros = {
    ...(search ? { search } : {}),
    ...(origem ? { origem } : {}),
    ...(vendedorFiltro.length ? { vendedorIds: vendedorFiltro.join(",") } : {}),
    ...(cnaes.length ? { cnae: cnaes.join(",") } : {}),
    ...(municipios.length ? { municipio: municipios.join(",") } : {}),
    ...(mei !== "todos" ? { mei } : {}),
    ...(temperatura !== "todas" ? { temperatura } : {}),
    ...(assumido !== "todos" ? { assumido } : {}),
    ...(proximoPasso !== "todos" ? { proximoPasso } : {}),
    ...(etiquetaFiltro !== "todas" ? { etiquetaId: etiquetaFiltro } : {}),
  };
  const { data, isLoading, isFetching, refetch } = useResourceList<Lead>(
    "leads",
    {
      page,
      pageSize: 20,
      ...filtros,
      ...(situacao ? { situacao } : {}),
      ...(etapa !== "todas" ? { etapa } : {}),
    },
  );

  // A mesma lista de vendedores que o usuário já enxerga no resto do sistema —
  // não há como direcionar um lead para fora da própria equipe.
  const escopoQuery = useQuery({
    queryKey: ["escopo", "vendedores"],
    queryFn: () =>
      apiFetch<{ data: VendedorEscopo[]; restrito: boolean }>(
        "/escopo/vendedores",
      ),
    enabled: podeDistribuir,
  });
  const vendedores = escopoQuery.data?.data ?? [];
  const queryClient = useQueryClient();
  const etiquetas = useEtiquetas().data ?? [];
  const cadencias = (useCadencias().data ?? []).filter((c) => c.ativo);

  // Visões salvas (Fase 2, 03/12/2026): os filtros da tela com um nome.
  const visoesQuery = useQuery({
    queryKey: ["leads", "visoes"],
    queryFn: () => apiFetch<LeadVisao[]>("/leads/visoes"),
  });
  const estadoDaTela = (): LeadVisao["filtros"] => ({
    visao,
    situacao: situacao ?? "todas",
    origem: origem ?? "todas",
    vendedores: vendedorFiltro,
    cnaes,
    municipios,
    mei,
    temperatura,
    assumido,
    etapa,
    proximoPasso,
    etiqueta: etiquetaFiltro,
    search,
  });
  const aplicarVisao = (f: LeadVisao["filtros"]) => {
    const t = (k: string, padrao: string) => (typeof f[k] === "string" ? (f[k] as string) : padrao);
    const l = (k: string) => (Array.isArray(f[k]) ? (f[k] as string[]) : []);
    setVisao(t("visao", "lista") === "kanban" ? "kanban" : "lista");
    const sit = t("situacao", "novo");
    setSituacao(sit === "todas" ? null : (sit as LeadSituacao));
    const ori = t("origem", "todas");
    setOrigem(ori === "todas" ? null : (ori as LeadOrigem));
    // Visões salvas antes de 05/12/2026 guardam um só, em `vendedor`.
    const antigo = t("vendedor", "todos");
    setVendedorFiltro(l("vendedores").length ? l("vendedores") : antigo === "todos" ? [] : [antigo]);
    setCnaes(l("cnaes"));
    setMunicipios(l("municipios"));
    setMei(t("mei", "todos"));
    setTemperatura(t("temperatura", "todas"));
    setAssumido(t("assumido", "todos"));
    setEtapa(t("etapa", "todas"));
    setProximoPasso(t("proximoPasso", "todos"));
    setEtiquetaFiltro(t("etiqueta", "todas"));
    setSearch(t("search", ""));
    setPage(1);
    setMarcados(new Set());
  };
  const salvarVisao = useMutation({
    mutationFn: () =>
      apiFetch<LeadVisao[]>("/leads/visoes", {
        method: "POST",
        body: { nome: nomeVisao.trim(), filtros: estadoDaTela() },
      }),
    onSuccess: (lista) => {
      toast.success("Visão salva.");
      setNomeVisao("");
      queryClient.setQueryData(["leads", "visoes"], lista);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Não foi possível salvar."),
  });
  const excluirVisao = useMutation({
    mutationFn: (id: string) =>
      apiFetch<LeadVisao[]>(`/leads/visoes/${id}`, { method: "DELETE" }),
    onSuccess: (lista) => queryClient.setQueryData(["leads", "visoes"], lista),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Não foi possível excluir."),
  });

  const { update } = useResourceMutations<never, Record<string, unknown>>(
    "leads",
  );

  const leads = data?.data ?? [];
  const totalPages = data?.totalPages ?? 1;

  const distribuir = useMutation({
    mutationFn: () =>
      apiFetch<{ distribuidos: number; ignorados: number }>("/leads/distribuir", {
        method: "POST",
        body:
          destino === "rodizio"
            ? { leadIds: [...marcados], rodizio: [...rodizio] }
            : { leadIds: [...marcados], vendedorId: destino === "fila" ? null : destino },
      }),
    onSuccess: (r) => {
      toast.success(
        r.distribuidos === 1 ? "1 lead distribuído." : `${r.distribuidos} leads distribuídos.`,
      );
      setMarcados(new Set());
      setDestino("");
      setRodizio(new Set());
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["mapa-leads"] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Não foi possível distribuir."),
  });
  const aplicarCadencia = useMutation({
    mutationFn: () =>
      apiFetch<{ aplicados: number; ignorados: number }>("/leads/cadencias/lote", {
        method: "POST",
        body: { leadIds: [...marcados], cadenciaId: cadenciaLote },
      }),
    onSuccess: (r) => {
      toast.success(
        r.aplicados === 1 ? "Cadência aplicada em 1 lead." : `Cadência aplicada em ${r.aplicados} leads.`,
      );
      setCadenciaLote("");
      setMarcados(new Set());
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível aplicar a cadência."),
  });
  const alternarMarcado = (id: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const abertosDaPagina = leads.filter(
    (l) => l.situacao === "novo" || l.situacao === "em_atendimento",
  );
  const todosMarcados =
    abertosDaPagina.length > 0 && abertosDaPagina.every((l) => marcados.has(l.id));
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

  return (
    <div data-tour="rotina" className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        onRefresh={() => refetch()}
        isRefreshing={isFetching}
        actions={
          <div className="flex flex-wrap gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm">
                  <Bookmark className="size-4" />
                  Visões
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 space-y-2 p-2" align="end">
                <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">Prontas</p>
                {VISOES_PRONTAS.filter((v) => !v.supervisao || podeDistribuir).map((v) => (
                  <button
                    key={v.nome}
                    type="button"
                    className="w-full rounded-md px-2 py-1.5 text-left hover:bg-muted"
                    onClick={() => aplicarVisao(v.filtros)}
                  >
                    <span className="block text-sm">{v.nome}</span>
                    <span className="block text-xs text-muted-foreground">{v.descricao}</span>
                  </button>
                ))}
                <p className="border-t px-2 pt-2 text-xs font-medium text-muted-foreground">
                  Minhas
                </p>
                {(visoesQuery.data ?? []).map((v) => (
                  <div key={v.id} className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="flex-1 justify-start"
                      onClick={() => aplicarVisao(v.filtros)}
                    >
                      {v.nome}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label={`Excluir a visão ${v.nome}`}
                      onClick={() => excluirVisao.mutate(v.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
                {!visoesQuery.data?.length && (
                  <p className="px-2 text-xs text-muted-foreground">
                    Monte os filtros e salve com um nome para voltar a eles depois.
                  </p>
                )}
                <form
                  className="flex gap-1 border-t pt-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (nomeVisao.trim()) salvarVisao.mutate();
                  }}
                >
                  <Input
                    value={nomeVisao}
                    maxLength={60}
                    onChange={(e) => setNomeVisao(e.target.value)}
                    placeholder="Salvar filtros atuais como…"
                    className="h-8"
                  />
                  <Button size="sm" type="submit" disabled={!nomeVisao.trim() || salvarVisao.isPending}>
                    Salvar
                  </Button>
                </form>
              </PopoverContent>
            </Popover>
            {podeDistribuir && (
              <Button variant="outline" size="sm" onClick={() => setCadenciasAberto(true)}>
                <ListOrdered className="size-4" />
                Cadências
              </Button>
            )}
            {podeDistribuir && (
              <Button variant="outline" size="sm" onClick={() => setEtiquetasAberto(true)}>
                <Tag className="size-4" />
                Etiquetas
              </Button>
            )}
            {podeEditar && (
              <Button size="sm" onClick={() => setNovoAberto(true)}>
                <Plus className="size-4" />
                Novo lead
              </Button>
            )}
          </div>
        }
      />

      <QuickFilterGroup>
        <div className="flex rounded-md border p-0.5">
          <Button
            size="xs"
            variant={visao === "lista" ? "default" : "ghost"}
            onClick={() => setVisao("lista")}
          >
            <List className="size-3.5" />
            Lista
          </Button>
          <Button
            size="xs"
            variant={visao === "kanban" ? "default" : "ghost"}
            onClick={() => setVisao("kanban")}
          >
            <Columns3 className="size-3.5" />
            Kanban
          </Button>
        </div>
        {visao === "lista" && SITUACOES.map((s) => (
          <QuickFilterButton
            key={s.rotulo}
            active={situacao === s.valor}
            onClick={() => {
              setSituacao(s.valor);
              setPage(1);
            }}
          >
            {s.rotulo}
          </QuickFilterButton>
        ))}
        <Select
          value={origem ?? "todas"}
          onValueChange={(v) => {
            setOrigem(v === "todas" ? null : (v as LeadOrigem));
            setPage(1);
          }}
        >
          <SelectTrigger className="h-8 w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORIGENS.map((o) => (
              <SelectItem key={o.rotulo} value={o.valor ?? "todas"}>
                {o.rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </QuickFilterGroup>

      <div className="flex flex-wrap items-end gap-2">
        {podeDistribuir &&
          (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Vendedor</p>
              <div className="w-48">
                <VendedoresMultiSelect
                  compacto
                  value={vendedorFiltro}
                  onChange={mudaFiltro(setVendedorFiltro)}
                  opcoes={vendedores}
                  extras={[{ id: "fila", rotulo: "Sem vendedor (fila)" }]}
                />
              </div>
            </div>
          )}
        <LeadFiltroCnaeMunicipio
          cnaes={cnaes}
          onCnaes={mudaFiltro(setCnaes)}
          municipios={municipios}
          onMunicipios={mudaFiltro(setMunicipios)}
        />
        {filtroSelect("MEI", mei, mudaFiltro(setMei), [
          { valor: "todos", rotulo: "Todos" },
          { valor: "nao", rotulo: "Sem MEI" },
          { valor: "sim", rotulo: "Só MEI" },
        ])}
        {filtroSelect("Temperatura", temperatura, mudaFiltro(setTemperatura), [
          { valor: "todas", rotulo: "Todas" },
          ...(Object.keys(LEAD_TEMPERATURA_LABEL) as LeadTemperatura[]).map((t) => ({
            valor: t,
            rotulo: LEAD_TEMPERATURA_LABEL[t],
          })),
        ])}
        {filtroSelect("Assumido", assumido, mudaFiltro(setAssumido), [
          { valor: "todos", rotulo: "Todos" },
          { valor: "nao", rotulo: "Ainda não assumido" },
          { valor: "sim", rotulo: "Assumido" },
        ])}
        {visao === "lista" &&
          filtroSelect("Etapa", etapa, mudaFiltro(setEtapa), [
            { valor: "todas", rotulo: "Todas" },
            ...LEAD_ETAPAS.map((e) => ({ valor: e, rotulo: LEAD_ETAPA_LABEL[e] })),
          ])}
        {etiquetas.length > 0 &&
          filtroSelect(
            "Etiqueta",
            etiquetaFiltro,
            mudaFiltro(setEtiquetaFiltro),
            [
              { valor: "todas", rotulo: "Todas" },
              ...etiquetas.map((e) => ({ valor: e.id, rotulo: e.nome })),
            ],
          )}
        {filtroSelect(
          "Próximo passo",
          proximoPasso,
          mudaFiltro(setProximoPasso),
          [
            { valor: "todos", rotulo: "Todos" },
            { valor: "atrasado", rotulo: "Atrasados" },
            { valor: "hoje", rotulo: "Para hoje" },
            { valor: "sem", rotulo: "Sem próximo passo" },
          ],
          "w-44",
        )}
      </div>

      {visao === "kanban" && (
        <LeadsKanban filtros={filtros} podeMover={podeEditar} onAbrir={setFichaId} />
      )}

      {visao === "lista" && podeDistribuir && abertosDaPagina.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={todosMarcados}
              onCheckedChange={(v) =>
                setMarcados((m) => {
                  const n = new Set(m);
                  abertosDaPagina.forEach((l) => (v === true ? n.add(l.id) : n.delete(l.id)));
                  return n;
                })
              }
            />
            Selecionar os {abertosDaPagina.length} desta página
          </label>
          {marcados.size > 0 && (
            <>
              <span className="text-sm font-medium">{marcados.size} selecionado(s)</span>
              <Select value={destino} onValueChange={setDestino}>
                <SelectTrigger className="h-8 w-56">
                  <SelectValue placeholder="Distribuir para…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fila">Devolver à fila</SelectItem>
                  <SelectItem value="rodizio">Rodízio entre vendedores…</SelectItem>
                  {vendedores.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.nomeReduzido || v.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {destino === "rodizio" && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm">
                      {rodizio.size ? `${rodizio.size} vendedores` : "Escolher vendedores"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-64 p-2" align="start">
                    <p className="px-1 pb-1 text-xs text-muted-foreground">
                      Quem tem menos leads abertos recebe primeiro.
                    </p>
                    <div className="max-h-64 space-y-0.5 overflow-y-auto">
                      {vendedores.map((v) => (
                        <label
                          key={v.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted"
                        >
                          <Checkbox
                            checked={rodizio.has(v.id)}
                            onCheckedChange={(c) =>
                              setRodizio((r) => {
                                const n = new Set(r);
                                if (c === true) n.add(v.id);
                                else n.delete(v.id);
                                return n;
                              })
                            }
                          />
                          {v.nomeReduzido || v.nome}
                        </label>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              )}
              <Button
                size="sm"
                disabled={
                  !destino || (destino === "rodizio" && rodizio.size < 2) || distribuir.isPending
                }
                onClick={() => distribuir.mutate()}
              >
                {distribuir.isPending && <Loader2 className="size-4 animate-spin" />}
                Distribuir
              </Button>
              {cadencias.length > 0 && (
                <>
                  <Select value={cadenciaLote} onValueChange={setCadenciaLote}>
                    <SelectTrigger className="h-8 w-52">
                      <SelectValue placeholder="Aplicar cadência…" />
                    </SelectTrigger>
                    <SelectContent>
                      {cadencias.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!cadenciaLote || aplicarCadencia.isPending}
                    onClick={() => aplicarCadencia.mutate()}
                  >
                    {aplicarCadencia.isPending && <Loader2 className="size-4 animate-spin" />}
                    Aplicar
                  </Button>
                </>
              )}
              <Button variant="ghost" size="sm" onClick={() => setMarcados(new Set())}>
                Limpar seleção
              </Button>
            </>
          )}
        </div>
      )}

      {visao === "kanban" ? null : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : leads.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nenhum lead nesta situação.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {leads.map((lead) => {
            const Icone = ICONE_TEMPERATURA[lead.temperatura];
            const salvando =
              update.isPending && update.variables?.id === lead.id;
            return (
              <Card key={lead.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {podeDistribuir &&
                          (lead.situacao === "novo" || lead.situacao === "em_atendimento") && (
                            <Checkbox
                              checked={marcados.has(lead.id)}
                              onCheckedChange={() => alternarMarcado(lead.id)}
                              aria-label="Selecionar para distribuir"
                            />
                          )}
                        <span
                          className={cn(
                            "flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium",
                            COR_TEMPERATURA[lead.temperatura],
                          )}
                        >
                          <Icone className="size-3.5" />
                          {LEAD_TEMPERATURA_LABEL[lead.temperatura]}
                        </span>
                        <button
                          type="button"
                          className="text-left font-medium hover:underline"
                          onClick={() => setFichaId(lead.id)}
                        >
                          {lead.empresaInformada ||
                            lead.nomeFantasia ||
                            lead.razaoSocial ||
                            lead.nome ||
                            "Sem nome"}
                        </button>
                        {lead.empresaInformada && lead.nome && (
                          <span className="text-sm text-muted-foreground">
                            {lead.nome}
                          </span>
                        )}
                        {!lead.empresaInformada &&
                          lead.nomeFantasia &&
                          lead.razaoSocial &&
                          lead.nomeFantasia !== lead.razaoSocial && (
                            <span className="text-sm text-muted-foreground">
                              {lead.razaoSocial}
                            </span>
                          )}
                        <Badge variant="outline">
                          {LEAD_SITUACAO_LABEL[lead.situacao]}
                        </Badge>
                        <Badge variant="secondary">
                          {LEAD_ORIGEM_LABEL[lead.origem]}
                        </Badge>
                        {lead.etiquetas.map((e) => (
                          <EtiquetaChip key={e.id} etiqueta={e} />
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        {lead.cnpj && (
                          <span className="font-mono">{cnpjBr(lead.cnpj)}</span>
                        )}
                        {lead.telefone && (
                          <span className="font-mono">
                            {telefoneBr(lead.telefone)}
                          </span>
                        )}
                        {lead.telefone2 && (
                          <span className="font-mono">
                            {telefoneBr(lead.telefone2)}
                          </span>
                        )}
                        {lead.email && <span>{lead.email}</span>}
                        <span>{quando(lead.createdAt)}</span>
                        {lead.vendedorNome && <span>com {lead.vendedorNome}</span>}
                        {lead.vendedorId &&
                          (lead.assumidoEm ? (
                            <span>assumido {quando(lead.assumidoEm)}</span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">
                              ainda não assumido
                            </span>
                          ))}
                        {lead.primeiroAtendimentoEm && (
                          <span>atendido {quando(lead.primeiroAtendimentoEm)}</span>
                        )}
                        {lead.mei && <span>MEI</span>}
                      </div>
                    </div>
                    {lead.conversaId && (
                      <Button variant="outline" size="sm" asChild>
                        <a
                          href={`/comercial/atendimento?conversa=${lead.conversaId}`}
                        >
                          <MessageCircle className="size-4" />
                          Conversa
                        </a>
                      </Button>
                    )}
                  </div>

                  {(lead.situacao === "novo" || lead.situacao === "em_atendimento") && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <EtapaBadge etapa={lead.etapa} />
                      <ProximoPassoLinha lead={lead} />
                      {lead.tentativas > 0 && (
                        <span>
                          {lead.tentativas} tentativa{lead.tentativas > 1 ? "s" : ""}
                          {lead.ultimoContatoEm && `, última ${quando(lead.ultimoContatoEm)}`}
                        </span>
                      )}
                    </div>
                  )}
                  {lead.interesse && <p className="text-sm">{lead.interesse}</p>}
                  {/* Dados da empresa, quando vieram da Receita. */}
                  {(lead.cnaePrincipal || lead.porte || lead.dataAbertura) && (
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <Building2 className="size-3.5 shrink-0" />
                      {lead.cnaePrincipal && (
                        <span>
                          {lead.cnaePrincipal.descricao ?? lead.cnaePrincipal.codigo}
                        </span>
                      )}
                      {lead.porte && <span>{lead.porte}</span>}
                      {lead.dataAbertura && (
                        <span>
                          aberta em{" "}
                          {new Date(`${lead.dataAbertura.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR")}
                        </span>
                      )}
                      {lead.situacaoCadastral && <span>{lead.situacaoCadastral}</span>}
                    </p>
                  )}
                  {(lead.endereco || lead.municipio) && (
                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3.5 shrink-0" />
                      {[
                        lead.endereco,
                        lead.bairro,
                        lead.municipio && lead.uf
                          ? `${lead.municipio} - ${lead.uf}`
                          : lead.municipio,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                      {lead.latitude == null && " · sem coordenadas"}
                    </p>
                  )}
                  {/* Por que a IA classificou assim — para quem recebe poder
                      discordar, em vez de acreditar. */}
                  {lead.motivoClassificacao && (
                    <p className="text-xs text-muted-foreground italic">
                      {lead.motivoClassificacao}
                    </p>
                  )}

                  {podeEditar && (
                    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                      {podeDistribuir && (
                        <Select
                          value={lead.vendedorId ?? "fila"}
                          disabled={salvando}
                          onValueChange={(v) =>
                            update.mutate({
                              id: lead.id,
                              input: { vendedorId: v === "fila" ? null : v },
                            })
                          }
                        >
                          <SelectTrigger className="w-56">
                            <SelectValue placeholder="Entregar a…" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="fila">
                              Sem vendedor (na fila)
                            </SelectItem>
                            {vendedores.map((v) => (
                              <SelectItem key={v.id} value={v.id}>
                                {v.nomeReduzido || v.nome}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      <LeadAcoes
                        lead={{
                          id: lead.id,
                          titulo:
                            lead.empresaInformada ||
                            lead.nomeFantasia ||
                            lead.razaoSocial ||
                            lead.nome ||
                            "Lead",
                          telefone: lead.telefone,
                          vendedorId: lead.vendedorId,
                          assumidoEm: lead.assumidoEm,
                          situacao: lead.situacao,
                        }}
                        meuVendedorId={meuVendedorId}
                      />

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setLeadEndereco(lead)}
                      >
                        <MapPin className="size-4" />
                        Dados
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {visao === "lista" && totalPages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm text-muted-foreground">
            {page} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
      <LeadEnderecoDialog
        lead={leadEndereco}
        onOpenChange={(aberto) => !aberto && setLeadEndereco(null)}
      />
      <GerenciarEtiquetasDialog aberto={etiquetasAberto} onOpenChange={setEtiquetasAberto} />
      <GerenciarCadenciasDialog aberto={cadenciasAberto} onOpenChange={setCadenciasAberto} />
      <NovoLeadDialog
        aberto={novoAberto}
        onOpenChange={setNovoAberto}
        vendedores={podeDistribuir ? vendedores : null}
        onCriado={setFichaId}
      />
      <LeadFicha
        leadId={fichaId}
        onOpenChange={(aberto) => !aberto && setFichaId(null)}
        meuVendedorId={meuVendedorId}
      />
    </div>
  );
}
