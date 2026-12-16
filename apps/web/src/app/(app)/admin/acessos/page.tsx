"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { LogOut, Monitor, Smartphone, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import {
  ACESSO_EVENTO_LABEL,
  ACESSO_EVENTOS_FALHA,
  type AcessoEvento,
  type AcessoLog,
  type AcessoUsuario,
  type Sessao,
  type UsoRotina,
} from "@plataforma/contracts";
import { apiFetch, ApiError } from "@/lib/api-client";
import {
  diaLocal,
  duracao,
  MOTIVO_FIM_LABEL,
  navegadorDe,
  sessaoDoToken,
  tempoDesde,
} from "@/lib/acessos";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import { useListaLocal } from "@/hooks/use-lista-local";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { BarraAnimada } from "@/components/graficos/barra-animada";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmar } from "@/components/ui/confirmar";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface Pagina<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
type Ordem = { sortBy?: string; sortOrder: "asc" | "desc" };
type Aba = "usuarios" | "sessoes" | "eventos" | "rotinas";
type FiltroUsuarios = "todos" | "online" | "parados" | "nunca" | "falhas";
type FiltroSessoes = "todas" | "ativas" | "computador" | "celular";

const DIA_MS = 86_400_000;
/** Sem entrar há mais que isto, o usuário aparece em "Sem acesso há 30 dias". */
const DIAS_PARADO = 30;
const PERIODOS = [
  { rotulo: "Hoje", dias: 0 },
  { rotulo: "7 dias", dias: 6 },
  { rotulo: "30 dias", dias: 29 },
];
const DIAS_PADRAO = 29;

const parado = (u: AcessoUsuario) =>
  !!u.ultimoAcesso && Date.now() - new Date(u.ultimoAcesso).getTime() > DIAS_PARADO * DIA_MS;
const FILTRO_USUARIOS: Record<FiltroUsuarios, (u: AcessoUsuario) => boolean> = {
  todos: () => true,
  online: (u) => u.online,
  parados: parado,
  nunca: (u) => !u.ultimoAcesso,
  falhas: (u) => u.tentativasFalha > 0,
};
const ORDEM_USUARIOS = {
  usuarioNome: (u: AcessoUsuario) => u.usuarioNome,
  perfilNome: (u: AcessoUsuario) => u.perfilNome,
  ultimoAcesso: (u: AcessoUsuario) => u.ultimoAcesso,
  aparelho: (u: AcessoUsuario) => u.aparelho,
  sessoes: (u: AcessoUsuario) => u.sessoes,
  minutosTotal: (u: AcessoUsuario) => u.minutosTotal,
  tentativasFalha: (u: AcessoUsuario) => u.tentativasFalha,
};
const ORDEM_ROTINAS = {
  rotinaNome: (r: UsoRotina) => r.rotinaNome,
  moduloNome: (r: UsoRotina) => r.moduloNome,
  acessos: (r: UsoRotina) => r.acessos,
  usuarios: (r: UsoRotina) => r.usuarios,
  ultimoAcessoEm: (r: UsoRotina) => r.ultimoAcessoEm,
};

const dataHora = (v: string | null) => (v ? new Date(v).toLocaleString("pt-BR") : "—");

function Contagem({ n, alerta }: { n: number | undefined; alerta?: boolean }) {
  if (n === undefined) return null;
  return (
    <span className={cn("ml-1 tabular-nums", alerta && n ? "font-semibold text-destructive" : "text-muted-foreground")}>
      {n.toLocaleString("pt-BR")}
    </span>
  );
}

function Pessoa({ nome, email }: { nome: string | null; email: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-medium">{nome ?? "Não cadastrado"}</p>
      <p className="truncate text-xs text-muted-foreground">{email}</p>
    </div>
  );
}

/** Ícone do aparelho e o navegador resumido; o texto completo na dica. */
function Aparelho({ aparelho, userAgent }: { aparelho: string | null; userAgent: string | null }) {
  const texto = navegadorDe(userAgent);
  if (!aparelho && !texto) return "—";
  const Icone = aparelho === "celular" ? Smartphone : Monitor;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex items-center gap-1.5 text-xs whitespace-nowrap">
          {aparelho && <Icone className="size-4 text-muted-foreground" aria-label={aparelho} />}
          {texto ?? "—"}
        </span>
      </TooltipTrigger>
      {userAgent && <TooltipContent className="max-w-sm">{userAgent}</TooltipContent>}
    </Tooltip>
  );
}

function UltimoAcesso({ u }: { u: AcessoUsuario }) {
  if (!u.ultimoAcesso) return <span className="text-muted-foreground">Nunca acessou</span>;
  return (
    <div>
      {u.online ? (
        <Badge variant="success">Em uso agora</Badge>
      ) : (
        <p className={parado(u) ? "text-warning" : undefined}>{tempoDesde(u.ultimoAcesso)}</p>
      )}
      <p className="text-xs text-muted-foreground">{dataHora(u.ultimoAcesso)}</p>
    </div>
  );
}

function EventoBadge({ evento }: { evento: AcessoEvento }) {
  const falha = ACESSO_EVENTOS_FALHA.includes(evento);
  return (
    <Badge variant={falha ? "destructive" : evento === "login_sucesso" ? "success" : "outline"}>
      {falha && <TriangleAlert className="size-3" />}
      {ACESSO_EVENTO_LABEL[evento]}
    </Badge>
  );
}

// Acessos (pedido do usuário, 16/12/2026): abre em quem entrou por último, uma
// linha por pessoa; as sessões e os eventos ficam nas outras abas.
export default function AcessosPage() {
  const [aba, setAba] = useState<Aba>("usuarios");
  const [search, setSearch] = useState("");
  const [dataInicio, setDataInicio] = useState(() => diaLocal(DIAS_PADRAO));
  const [dataFim, setDataFim] = useState(() => diaLocal());
  const [usuarioId, setUsuarioId] = useState<string | undefined>(undefined);
  const [perfil, setPerfil] = useState<string | undefined>(undefined);
  const [filtroUsuarios, setFiltroUsuarios] = useState<FiltroUsuarios>("todos");
  const [filtroSessoes, setFiltroSessoes] = useState<FiltroSessoes>("todas");
  const [evento, setEvento] = useState<AcessoEvento | undefined>(undefined);
  const [somenteFalhas, setSomenteFalhas] = useState(false);
  const [pageEventos, setPageEventos] = useState(1);
  const [pageSessoes, setPageSessoes] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [ordemEventos, setOrdemEventos] = useState<Ordem>({ sortBy: "criadoEm", sortOrder: "desc" });
  const [ordemSessoes, setOrdemSessoes] = useState<Ordem>({ sortBy: "iniciadaEm", sortOrder: "desc" });

  const voltarAoInicio = () => {
    setPageEventos(1);
    setPageSessoes(1);
  };

  // O dia vai com o fuso do navegador: sem ele, a API o leria no horário do servidor.
  const periodo = {
    dataInicio: new Date(`${dataInicio || diaLocal(DIAS_PADRAO)}T00:00:00`).toISOString(),
    dataFim: new Date(`${dataFim || diaLocal()}T23:59:59`).toISOString(),
  };
  const daPessoa = {
    ...periodo,
    ...(usuarioId ? { usuarioId } : {}),
    ...(search ? { search } : {}),
  };

  const usuariosQuery = useQuery({
    queryKey: ["acessos", "usuarios", periodo],
    queryFn: () => apiFetch<{ data: AcessoUsuario[] }>("/acessos/usuarios", { query: periodo }),
    placeholderData: keepPreviousData,
  });
  const consultaSessoes = {
    ...daPessoa,
    ...(filtroSessoes === "ativas" ? { somenteAtivas: true } : {}),
    ...(filtroSessoes === "computador" || filtroSessoes === "celular" ? { aparelho: filtroSessoes } : {}),
    ...ordemSessoes,
    page: pageSessoes,
    pageSize,
  };
  const sessoesQuery = useQuery({
    queryKey: ["acessos", "sessoes", consultaSessoes],
    queryFn: () => apiFetch<Pagina<Sessao>>("/acessos/sessoes", { query: consultaSessoes }),
    enabled: aba === "sessoes",
    placeholderData: keepPreviousData,
  });
  const consultaEventos = {
    ...daPessoa,
    ...(evento ? { evento } : {}),
    ...(somenteFalhas ? { somenteFalhas: true } : {}),
    ...ordemEventos,
    page: pageEventos,
    pageSize,
  };
  const eventosQuery = useQuery({
    queryKey: ["acessos", "eventos", consultaEventos],
    queryFn: () => apiFetch<Pagina<AcessoLog>>("/acessos", { query: consultaEventos }),
    enabled: aba === "eventos",
    placeholderData: keepPreviousData,
  });
  const consultaUso = { ...periodo, ...(usuarioId ? { usuarioId } : {}) };
  const usoQuery = useQuery({
    queryKey: ["acessos", "uso-rotinas", consultaUso],
    queryFn: () => apiFetch<{ data: UsoRotina[] }>("/acessos/uso-rotinas", { query: consultaUso }),
    enabled: aba === "rotinas",
    placeholderData: keepPreviousData,
  });

  const todos = usuariosQuery.data?.data;
  const termo = search.trim().toLocaleLowerCase("pt-BR");
  // A contagem dos filtros rápidos segue a busca e o perfil.
  const pessoas = todos?.filter(
    (u) =>
      (!termo || [u.usuarioNome, u.email, u.ip ?? ""].some((t) => t.toLocaleLowerCase("pt-BR").includes(termo))) &&
      (!perfil || u.perfilNome === perfil) &&
      (!usuarioId || u.usuarioId === usuarioId),
  );
  const contar = (f: FiltroUsuarios) => pessoas?.filter(FILTRO_USUARIOS[f]).length;
  const listaUsuarios = useListaLocal(pessoas?.filter(FILTRO_USUARIOS[filtroUsuarios]), {
    tela: "acessos-usuarios",
    ordenacao: ORDEM_USUARIOS,
    ordemInicial: { sortBy: "ultimoAcesso", sortOrder: "desc" },
  });
  const perfis = [...new Set((todos ?? []).flatMap((u) => u.perfilNome ?? []))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  const nomes = [...(todos ?? [])].sort((a, b) => a.usuarioNome.localeCompare(b.usuarioNome, "pt-BR"));

  const rotinas = usoQuery.data?.data.filter(
    (r) => !termo || `${r.rotinaNome} ${r.moduloNome ?? ""}`.toLocaleLowerCase("pt-BR").includes(termo),
  );
  const maiorUso = Math.max(1, ...(rotinas ?? []).map((r) => r.acessos));
  const listaRotinas = useListaLocal(rotinas, {
    tela: "acessos-rotinas",
    ordenacao: ORDEM_ROTINAS,
    ordemInicial: { sortBy: "acessos", sortOrder: "desc" },
  });

  const recarregar = () => {
    void usuariosQuery.refetch();
    if (aba === "sessoes") void sessoesQuery.refetch();
    if (aba === "eventos") void eventosQuery.refetch();
    if (aba === "rotinas") void usoQuery.refetch();
  };

  const verSessoes = (u: AcessoUsuario) => {
    setUsuarioId(u.usuarioId);
    setFiltroSessoes("todas");
    setSearch("");
    voltarAoInicio();
    setAba("sessoes");
  };

  // Desconectar exige acessos.editar (a API confere de novo). A sessão atual de
  // quem está na tela não recebe o botão: para ela existe o "Sair".
  const podeDesconectar = useAuthStore((st) => st.hasPermission("acessos", "editar"));
  const sessaoAtual = useAuthStore((st) => sessaoDoToken(st.accessToken));
  const [desconectando, setDesconectando] = useState<string | null>(null);
  const desconectar = async (s: Sessao) => {
    if (
      !(await confirmar({
        titulo: `Desconectar ${s.usuarioNome}?`,
        descricao: "A pessoa sai do sistema e precisa entrar de novo.",
        acao: "Desconectar",
        destrutiva: true,
      }))
    )
      return;
    setDesconectando(s.id);
    try {
      await apiFetch(`/acessos/sessoes/${s.id}/desconectar`, { method: "POST" });
      toast.success(`${s.usuarioNome} foi desconectado(a)`);
      recarregar();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Não foi possível desconectar");
    } finally {
      setDesconectando(null);
    }
  };

  const colunasUsuarios: ColumnDef<AcessoUsuario>[] = [
    { header: "Usuário", sortKey: "usuarioNome", cell: (u) => <Pessoa nome={u.usuarioNome} email={u.email} /> },
    { header: "Perfil", sortKey: "perfilNome", cell: (u) => u.perfilNome ?? "—" },
    { header: "Último acesso", sortKey: "ultimoAcesso", cell: (u) => <UltimoAcesso u={u} /> },
    {
      header: "Aparelho",
      sortKey: "aparelho",
      cell: (u) => <Aparelho aparelho={u.aparelho} userAgent={u.userAgent} />,
    },
    { header: "IP", cell: (u) => <span className="font-mono text-xs">{u.ip ?? "—"}</span> },
    {
      header: "Sessões",
      sortKey: "sessoes",
      className: "text-right",
      cell: (u) => u.sessoes.toLocaleString("pt-BR"),
    },
    {
      header: "Tempo de uso",
      sortKey: "minutosTotal",
      className: "text-right",
      cell: (u) =>
        u.sessoes ? (
          <div>
            <p>{duracao(u.minutosTotal)}</p>
            <p className="text-xs text-muted-foreground">média {duracao(u.minutosMedio)}</p>
          </div>
        ) : (
          "—"
        ),
    },
    {
      header: "Sem sucesso",
      sortKey: "tentativasFalha",
      className: "text-right",
      cell: (u) => (u.tentativasFalha ? <Badge variant="destructive">{u.tentativasFalha}</Badge> : "—"),
    },
  ];

  const colunasSessoes: ColumnDef<Sessao>[] = [
    { header: "Usuário", sortKey: "usuario", cell: (s) => <Pessoa nome={s.usuarioNome} email={s.email} /> },
    { header: "Entrada", sortKey: "iniciadaEm", cell: (s) => dataHora(s.iniciadaEm) },
    {
      header: "Última atividade",
      sortKey: "ultimaAtividadeEm",
      cell: (s) => (s.ativa ? <Badge variant="success">Em uso agora</Badge> : dataHora(s.ultimaAtividadeEm)),
    },
    { header: "Saída", sortKey: "encerradaEm", cell: (s) => dataHora(s.encerradaEm) },
    { header: "Tempo de uso", className: "text-right", cell: (s) => duracao(s.duracaoMinutos) },
    {
      header: "Motivo do fim",
      sortKey: "motivoFim",
      cell: (s) =>
        s.motivoFim ? (MOTIVO_FIM_LABEL[s.motivoFim] ?? s.motivoFim) : s.ativa ? "—" : "Fechou sem sair",
    },
    {
      header: "Aparelho",
      sortKey: "aparelho",
      cell: (s) => <Aparelho aparelho={s.aparelho} userAgent={s.userAgent} />,
    },
    { header: "IP", sortKey: "ip", cell: (s) => <span className="font-mono text-xs">{s.ip ?? "—"}</span> },
    ...(podeDesconectar
      ? [
          {
            header: "",
            id: "acoes",
            className: "w-12 text-right",
            cell: (s: Sessao) =>
              !s.encerradaEm && s.id !== sessaoAtual ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Desconectar ${s.usuarioNome}`}
                      disabled={desconectando === s.id}
                      onClick={() => void desconectar(s)}
                    >
                      <LogOut className="size-4 text-destructive" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Desconectar</TooltipContent>
                </Tooltip>
              ) : null,
          } satisfies ColumnDef<Sessao>,
        ]
      : []),
  ];

  const colunasEventos: ColumnDef<AcessoLog>[] = [
    { header: "Quando", sortKey: "criadoEm", cell: (l) => dataHora(l.criadoEm) },
    { header: "Usuário", sortKey: "usuario", cell: (l) => <Pessoa nome={l.usuarioNome} email={l.email} /> },
    { header: "Evento", sortKey: "evento", cell: (l) => <EventoBadge evento={l.evento} /> },
    { header: "Detalhe", cell: (l) => <span className="text-xs text-muted-foreground">{l.detalhe ?? "—"}</span> },
    { header: "Navegador", cell: (l) => <Aparelho aparelho={null} userAgent={l.userAgent} /> },
    { header: "IP", sortKey: "ip", cell: (l) => <span className="font-mono text-xs">{l.ip ?? "—"}</span> },
  ];

  const colunasRotinas: ColumnDef<UsoRotina>[] = [
    { header: "Tela", sortKey: "rotinaNome", cell: (r) => <span className="font-medium">{r.rotinaNome}</span> },
    { header: "Módulo", sortKey: "moduloNome", cell: (r) => r.moduloNome ?? "—" },
    {
      header: "Acessos",
      sortKey: "acessos",
      className: "w-64",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <BarraAnimada perc={(r.acessos / maiorUso) * 100} className="flex-1" />
          <span className="w-14 text-right tabular-nums">{r.acessos.toLocaleString("pt-BR")}</span>
        </div>
      ),
    },
    {
      header: "Usuários",
      sortKey: "usuarios",
      className: "text-right",
      cell: (r) => r.usuarios.toLocaleString("pt-BR"),
    },
    { header: "Último acesso", sortKey: "ultimoAcessoEm", cell: (r) => dataHora(r.ultimoAcessoEm) },
  ];

  const consulta = { usuarios: usuariosQuery, sessoes: sessoesQuery, eventos: eventosQuery, rotinas: usoQuery }[aba];
  const noPeriodo = (dias: number) => dataInicio === diaLocal(dias) && dataFim === diaLocal();
  const periodoLivre = !PERIODOS.some((p) => noPeriodo(p.dias));

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          voltarAoInicio();
        }}
        placeholder={aba === "rotinas" ? "Buscar tela ou módulo..." : "Buscar nome, e-mail ou IP..."}
        onRefresh={recarregar}
        isRefreshing={consulta.isFetching}
        actions={
          <FiltersPopover
            active={!!usuarioId || !!perfil || !!evento || periodoLivre}
            onClear={() => {
              setUsuarioId(undefined);
              setPerfil(undefined);
              setEvento(undefined);
              setDataInicio(diaLocal(DIAS_PADRAO));
              setDataFim(diaLocal());
              voltarAoInicio();
            }}
          >
            <div className="space-y-2">
              <FieldLabel htmlFor="acessos-de">Período entre</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="acessos-de"
                  type="date"
                  value={dataInicio}
                  max={dataFim}
                  onChange={(e) => {
                    setDataInicio(e.target.value);
                    voltarAoInicio();
                  }}
                />
                <Input
                  type="date"
                  aria-label="Até"
                  value={dataFim}
                  min={dataInicio}
                  onChange={(e) => {
                    setDataFim(e.target.value);
                    voltarAoInicio();
                  }}
                />
              </div>
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="acessos-usuario">Usuário</FieldLabel>
              <Select
                value={usuarioId ?? "todos"}
                onValueChange={(v) => {
                  setUsuarioId(v === "todos" ? undefined : v);
                  voltarAoInicio();
                }}
              >
                <SelectTrigger id="acessos-usuario" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os usuários</SelectItem>
                  {nomes.map((u) => (
                    <SelectItem key={u.usuarioId} value={u.usuarioId}>
                      {u.usuarioNome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {aba === "usuarios" && (
              <div className="space-y-2">
                <FieldLabel htmlFor="acessos-perfil">Perfil</FieldLabel>
                <Select value={perfil ?? "todos"} onValueChange={(v) => setPerfil(v === "todos" ? undefined : v)}>
                  <SelectTrigger id="acessos-perfil" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os perfis</SelectItem>
                    {perfis.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {aba === "eventos" && (
              <div className="space-y-2">
                <FieldLabel htmlFor="acessos-evento">Evento</FieldLabel>
                <Select
                  value={evento ?? "todos"}
                  onValueChange={(v) => {
                    setEvento(v === "todos" ? undefined : (v as AcessoEvento));
                    setSomenteFalhas(false);
                    voltarAoInicio();
                  }}
                >
                  <SelectTrigger id="acessos-evento" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os eventos</SelectItem>
                    {(Object.keys(ACESSO_EVENTO_LABEL) as AcessoEvento[]).map((e) => (
                      <SelectItem key={e} value={e}>
                        {ACESSO_EVENTO_LABEL[e]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </FiltersPopover>
        }
      />

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)} className="space-y-3">
        <div className="max-w-full overflow-x-auto">
          <TabsList>
            <TabsTrigger value="usuarios">Últimos acessos</TabsTrigger>
            <TabsTrigger value="sessoes">Sessões</TabsTrigger>
            <TabsTrigger value="eventos">Eventos</TabsTrigger>
            <TabsTrigger value="rotinas">Uso por tela</TabsTrigger>
          </TabsList>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <QuickFilterGroup>
            {PERIODOS.map((p) => (
              <QuickFilterButton
                key={p.dias}
                active={noPeriodo(p.dias)}
                onClick={() => {
                  setDataInicio(diaLocal(p.dias));
                  setDataFim(diaLocal());
                  voltarAoInicio();
                }}
              >
                {p.rotulo}
              </QuickFilterButton>
            ))}
          </QuickFilterGroup>
          {aba === "usuarios" && (
            <QuickFilterGroup>
              {(
                [
                  ["todos", "Todos"],
                  ["online", "Em uso agora"],
                  ["parados", `Sem acesso há ${DIAS_PARADO} dias`],
                  ["nunca", "Nunca acessaram"],
                  ["falhas", "Com tentativa sem sucesso"],
                ] as const
              ).map(([valor, rotulo]) => (
                <QuickFilterButton
                  key={valor}
                  active={filtroUsuarios === valor}
                  onClick={() => setFiltroUsuarios(valor)}
                >
                  {rotulo}
                  <Contagem n={contar(valor)} alerta={valor === "falhas"} />
                </QuickFilterButton>
              ))}
            </QuickFilterGroup>
          )}
          {aba === "sessoes" && (
            <QuickFilterGroup>
              {(
                [
                  ["todas", "Todas"],
                  ["ativas", "Em uso agora"],
                  ["computador", "Computador"],
                  ["celular", "Celular"],
                ] as const
              ).map(([valor, rotulo]) => (
                <QuickFilterButton
                  key={valor}
                  active={filtroSessoes === valor}
                  onClick={() => {
                    setFiltroSessoes(valor);
                    setPageSessoes(1);
                  }}
                >
                  {rotulo}
                </QuickFilterButton>
              ))}
            </QuickFilterGroup>
          )}
          {aba === "eventos" && (
            <QuickFilterGroup>
              {(
                [
                  ["Todos", undefined, false],
                  ["Entradas", "login_sucesso", false],
                  ["Saídas", "logout", false],
                  ["Sem sucesso", undefined, true],
                ] as const
              ).map(([rotulo, ev, falhas]) => (
                <QuickFilterButton
                  key={rotulo}
                  active={evento === ev && somenteFalhas === falhas}
                  onClick={() => {
                    setEvento(ev);
                    setSomenteFalhas(falhas);
                    setPageEventos(1);
                  }}
                >
                  {rotulo}
                </QuickFilterButton>
              ))}
            </QuickFilterGroup>
          )}
          {usuarioId && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={() => {
                setUsuarioId(undefined);
                voltarAoInicio();
              }}
            >
              Só {nomes.find((u) => u.usuarioId === usuarioId)?.usuarioNome ?? "um usuário"}: ver todos
            </Button>
          )}
        </div>

        <TabsContent value="usuarios" className="space-y-2">
          <EntityTable
            columns={colunasUsuarios}
            rows={listaUsuarios.rows}
            rowKey={(u) => u.usuarioId}
            isLoading={usuariosQuery.isLoading}
            error={usuariosQuery.error}
            {...listaUsuarios.tabela}
            onRowClick={verSessoes}
            storageKey="acessos-usuarios"
            emptyMessage="Nenhum usuário com este filtro."
            mobileCard={(u) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Pessoa nome={u.usuarioNome} email={u.email} />
                  <p className="text-xs text-muted-foreground">{u.perfilNome ?? "—"}</p>
                </div>
                <div className="shrink-0 text-right text-sm">
                  <UltimoAcesso u={u} />
                </div>
              </div>
            )}
          />
          <p className="text-xs text-muted-foreground">
            O último acesso vale para qualquer data. Sessões, tempo de uso e tentativas sem sucesso são do período.
            Clique no usuário para ver as sessões dele.
          </p>
        </TabsContent>

        <TabsContent value="sessoes">
          <EntityTable
            columns={colunasSessoes}
            rows={sessoesQuery.data?.data ?? []}
            rowKey={(s) => s.id}
            isLoading={sessoesQuery.isLoading}
            error={sessoesQuery.error}
            page={sessoesQuery.data?.page ?? pageSessoes}
            pageSize={sessoesQuery.data?.pageSize ?? pageSize}
            total={sessoesQuery.data?.total ?? 0}
            totalPages={sessoesQuery.data?.totalPages ?? 1}
            onPageChange={setPageSessoes}
            onPageSizeChange={(n) => {
              setPageSize(n);
              voltarAoInicio();
            }}
            sortBy={ordemSessoes.sortBy}
            sortOrder={ordemSessoes.sortOrder}
            onSortChange={(sortBy, sortOrder) => {
              setOrdemSessoes({ sortBy, sortOrder });
              setPageSessoes(1);
            }}
            storageKey="acessos-sessoes"
            emptyMessage={
              filtroSessoes === "ativas" ? "Ninguém em uso agora." : "Nenhuma sessão no período. Mude o período acima."
            }
          />
        </TabsContent>

        <TabsContent value="eventos">
          <EntityTable
            columns={colunasEventos}
            rows={eventosQuery.data?.data ?? []}
            rowKey={(l) => l.id}
            isLoading={eventosQuery.isLoading}
            error={eventosQuery.error}
            page={eventosQuery.data?.page ?? pageEventos}
            pageSize={eventosQuery.data?.pageSize ?? pageSize}
            total={eventosQuery.data?.total ?? 0}
            totalPages={eventosQuery.data?.totalPages ?? 1}
            onPageChange={setPageEventos}
            onPageSizeChange={(n) => {
              setPageSize(n);
              voltarAoInicio();
            }}
            sortBy={ordemEventos.sortBy}
            sortOrder={ordemEventos.sortOrder}
            onSortChange={(sortBy, sortOrder) => {
              setOrdemEventos({ sortBy, sortOrder });
              setPageEventos(1);
            }}
            storageKey="acessos-eventos"
            emptyMessage="Nenhum evento com este filtro no período. Mude o período acima."
          />
        </TabsContent>

        <TabsContent value="rotinas">
          <EntityTable
            columns={colunasRotinas}
            rows={listaRotinas.rows}
            rowKey={(r) => r.rotinaId}
            isLoading={usoQuery.isLoading}
            error={usoQuery.error}
            {...listaRotinas.tabela}
            storageKey="acessos-rotinas"
            emptyMessage="Nenhuma tela aberta no período. O registro começou em 30/09/2026."
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
