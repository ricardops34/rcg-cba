"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Radar } from "lucide-react";
import { toast } from "sonner";
import {
  LEAD_COLETA_SITUACAO_LABEL,
  PROSPECCAO_FONTE_LABEL,
  PROSPECCAO_MEI_LABEL,
  PROSPECCAO_PORTE_LABEL,
  type ProspeccaoMei,
  type ProspeccaoPorte,
  type ProspeccaoCnae,
  type ProspeccaoLimites,
  type ProspeccaoColeta,
  type ProspeccaoMunicipio,
} from "@plataforma/contracts";
import { apiFetch, ApiError } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FilterMultiSelect } from "@/components/crud/filter-multi-select";
import { BarraAnimada } from "@/components/graficos/barra-animada";

/**
 * CRM > Prospecção de Leads (docs/planos/2026-11-20-prospeccao-leads-receita.md).
 *
 * Supervisor e gerente coletam empresas na base da Receita por UF, municípios e
 * CNAEs. A coleta roda em segundo plano e importa como lead (origem Receita,
 * sem vendedor) só as **ativas que não são clientes nem leads**; o resto entra
 * nas contagens. Os leads aparecem na tela de Leads para a distribuição.
 *
 * A fonte (pública ou base própria) e os limites são parâmetros de Administração
 * > Base da Receita. A pública só aceita um município e um CNAE por busca, então a coleta
 * percorre cada combinação, com teto; a própria faz uma busca só.
 */

const UFS = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT",
  "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

const numero = (v: number) => v.toLocaleString("pt-BR");

function dataHora(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "Campo Grande, Terenos e mais 3" — a célula não pode virar parágrafo. */
function resumo(nomes: string[], max = 2) {
  if (nomes.length <= max) return nomes.join(", ");
  return `${nomes.slice(0, max).join(", ")} e mais ${nomes.length - max}`;
}

const OPCOES_PORTE = (Object.keys(PROSPECCAO_PORTE_LABEL) as ProspeccaoPorte[]).map((p) => ({
  value: p,
  label: PROSPECCAO_PORTE_LABEL[p],
}));

/** "Sem MEI · Microempresa, Pequeno porte · com rua" — vazio quando sem filtro. */
function resumoClassificacao(f: ProspeccaoColeta["filtros"]) {
  const partes: string[] = [];
  if (f.mei && f.mei !== "todas") partes.push(PROSPECCAO_MEI_LABEL[f.mei]);
  if (f.portes?.length) partes.push(f.portes.map((p) => PROSPECCAO_PORTE_LABEL[p]).join(", "));
  if (f.ruas?.length) partes.push(`rua: ${f.ruas.join(", ")}`);
  if (f.ceps?.length) partes.push(`CEP: ${f.ceps.join(", ")}`);
  if (f.comEndereco) partes.push("com rua");
  if (f.comContato) partes.push("com contato");
  if (f.abertaDesde)
    partes.push(`aberta desde ${f.abertaDesde.split("-").reverse().join("/")}`);
  return partes.join(" · ");
}

const COR_SITUACAO: Record<ProspeccaoColeta["situacao"], string> = {
  rodando: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
  concluida: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  erro: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
};

export default function ProspeccaoPage() {
  const queryClient = useQueryClient();
  const podeColetar = useAuthStore((s) => s.hasPermission("prospeccao-leads", "cadastrar"));

  const [uf, setUf] = useState("MS");
  const [municipios, setMunicipios] = useState<string[]>([]);
  const [cnaes, setCnaes] = useState<string[]>([]);
  const [mei, setMei] = useState<ProspeccaoMei>("todas");
  const [portes, setPortes] = useState<string[]>([]);
  const [comEndereco, setComEndereco] = useState(false);
  const [comContato, setComContato] = useState(false);
  const [abertaDesde, setAbertaDesde] = useState("");
  const [ruasTexto, setRuasTexto] = useState("");
  const [cepsTexto, setCepsTexto] = useState("");
  // Separados por vírgula ou ponto e vírgula; CEP só com dígitos.
  const ruas = ruasTexto.split(/[;,]/).map((r) => r.trim()).filter(Boolean);
  const ceps = cepsTexto
    .split(/[;,\s]+/)
    .map((c) => c.replace(/\D/g, ""))
    .filter(Boolean);

  const municipiosQuery = useQuery({
    queryKey: ["prospeccao", "municipios", uf],
    queryFn: () =>
      apiFetch<ProspeccaoMunicipio[]>("/leads/prospeccao/municipios", { query: { uf } }),
  });
  const cnaesQuery = useQuery({
    queryKey: ["prospeccao", "cnaes"],
    queryFn: () => apiFetch<ProspeccaoCnae[]>("/leads/prospeccao/cnaes"),
    staleTime: Infinity,
  });
  // Fonte e limites são parâmetros (Administração > Base da Receita).
  const { data: limites } = useQuery({
    queryKey: ["prospeccao", "limites"],
    queryFn: () => apiFetch<ProspeccaoLimites>("/leads/prospeccao/limites"),
  });
  const coletasQuery = useQuery({
    queryKey: ["prospeccao", "coletas"],
    queryFn: () => apiFetch<ProspeccaoColeta[]>("/leads/prospeccao/coletas"),
    // Enquanto há coleta rodando, a tela acompanha o progresso.
    refetchInterval: (q) =>
      (q.state.data ?? []).some((c) => c.situacao === "rodando") ? 3000 : false,
  });

  const opcoesMunicipio = useMemo(
    () =>
      (municipiosQuery.data ?? []).map((m) => ({
        value: m.codigoIbge,
        label: m.nome,
      })),
    [municipiosQuery.data],
  );
  const opcoesCnae = useMemo(
    () =>
      (cnaesQuery.data ?? []).map((c) => ({
        value: c.codigo,
        label: `${c.codigo} · ${c.descricao}`,
        searchText: `${c.codigo} ${c.descricao}`,
      })),
    [cnaesQuery.data],
  );

  const coletas = coletasQuery.data ?? [];
  const rodando = coletas.some((c) => c.situacao === "rodando");
  const combinacoes = municipios.length * cnaes.length;
  const publica = limites?.fonte !== "propria";
  // Só a fonte pública tem teto de buscas; a própria faz uma busca só.
  const excede = publica && !!limites && combinacoes > limites.maxCombinacoes;

  const coletar = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string }>("/leads/prospeccao/coletas", {
        method: "POST",
        body: {
          uf,
          municipios,
          cnaes,
          mei,
          portes,
          ruas,
          ceps,
          comEndereco,
          comContato,
          abertaDesde: abertaDesde || null,
        },
      }),
    onSuccess: () => {
      toast.success("Coleta iniciada — acompanhe o progresso abaixo.");
      void queryClient.invalidateQueries({ queryKey: ["prospeccao", "coletas"] });
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível iniciar a coleta."),
  });

  return (
    <div data-tour="rotina" className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Radar className="size-5" /> Prospecção de Leads
        </h1>
        <p className="text-sm text-muted-foreground">
          Colete empresas na base da Receita por município e atividade (CNAE). Só as{" "}
          <strong>ativas que ainda não são clientes nem leads</strong> viram lead — sem
          vendedor, para a distribuição na tela de{" "}
          <Link href="/comercial/leads" className="underline underline-offset-2">
            Leads
          </Link>
          .
        </p>
      </div>

      {podeColetar && (
        <Card>
          <CardContent className="space-y-4">
            <p className="text-sm font-medium">Nova coleta</p>
            <div className="grid gap-3 md:grid-cols-[8rem_1fr_1.5fr]">
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Estado</p>
                <Select
                  value={uf}
                  onValueChange={(v) => {
                    setUf(v);
                    setMunicipios([]);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {UFS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Municípios</p>
                <FilterMultiSelect
                  value={municipios}
                  onChange={setMunicipios}
                  options={opcoesMunicipio}
                  placeholder={municipiosQuery.isLoading ? "Carregando…" : "Escolha os municípios"}
                  searchPlaceholder="Buscar município…"
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Atividades (CNAE)</p>
                <FilterMultiSelect
                  value={cnaes}
                  onChange={setCnaes}
                  options={opcoesCnae}
                  placeholder={cnaesQuery.isLoading ? "Carregando…" : "Escolha as atividades"}
                  searchPlaceholder="Buscar por código ou descrição…"
                />
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-[10rem_1fr_10rem]">
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">MEI</p>
                <Select value={mei} onValueChange={(v) => setMei(v as ProspeccaoMei)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PROSPECCAO_MEI_LABEL) as ProspeccaoMei[]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {PROSPECCAO_MEI_LABEL[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Porte</p>
                <FilterMultiSelect
                  value={portes}
                  onChange={setPortes}
                  options={OPCOES_PORTE}
                  placeholder="Todos os portes"
                  searchPlaceholder="Buscar porte…"
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Aberta desde</p>
                <Input
                  type="date"
                  value={abertaDesde}
                  onChange={(e) => setAbertaDesde(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Ruas (parte do nome, separadas por vírgula)</p>
                <Input
                  value={ruasTexto}
                  onChange={(e) => setRuasTexto(e.target.value)}
                  placeholder="Ex.: Afonso Pena, Getúlio Vargas"
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  CEPs (completo ou o começo da faixa, separados por vírgula)
                </p>
                <Input
                  value={cepsTexto}
                  onChange={(e) => setCepsTexto(e.target.value)}
                  placeholder="Ex.: 79002, 79190-000"
                  inputMode="numeric"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={comEndereco} onCheckedChange={(v) => setComEndereco(v === true)} />
                Só com rua no endereço
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={comContato} onCheckedChange={(v) => setComContato(v === true)} />
                Só com telefone ou e-mail
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Quase toda empresa sem rua no endereço é MEI. Os leads importados recebem a
              coordenada do mapa: exata pela rua; sem rua, a aproximada do bairro ou da cidade.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() => coletar.mutate()}
                disabled={
                  coletar.isPending || rodando || municipios.length === 0 || cnaes.length === 0 || excede
                }
              >
                {coletar.isPending ? <Loader2 className="size-4 animate-spin" /> : <Radar className="size-4" />}
                Coletar
              </Button>
              <p className={`text-xs ${excede ? "text-destructive" : "text-muted-foreground"}`}>
                {combinacoes === 0
                  ? "Escolha ao menos um município e uma atividade."
                  : publica
                    ? `${combinacoes} ${combinacoes === 1 ? "busca" : "buscas"} (município × atividade)${
                        excede ? ` — o máximo é ${numero(limites?.maxCombinacoes ?? 0)}; tire municípios ou atividades.` : "."
                      }`
                    : `${municipios.length} município(s) × ${cnaes.length} atividade(s), numa busca só.`}{" "}
                {rodando && "Há uma coleta rodando; espere ela terminar. "}
                {limites && (
                  <>
                    Fonte: <strong>{PROSPECCAO_FONTE_LABEL[limites.fonte]}</strong>
                    {publica && " (lenta e limita as buscas: a coleta anda devagar)"}; para em{" "}
                    {numero(limites.maxEmpresas)} empresas lidas. Os parâmetros ficam em
                    Administração &gt; Base da Receita.
                  </>
                )}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-3">
          <p className="text-sm font-medium">Coletas</p>
          {coletasQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : coletas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma coleta ainda.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quando</TableHead>
                    <TableHead>Filtros</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="text-right">Lidas</TableHead>
                    <TableHead className="text-right">Importadas</TableHead>
                    <TableHead className="text-right">Já clientes</TableHead>
                    <TableHead className="text-right">Já leads</TableHead>
                    <TableHead className="text-right">Inativas</TableHead>
                    <TableHead className="text-right">Fora do filtro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coletas.map((c) => (
                    <TableRow key={c.id} className="align-top">
                      <TableCell className="whitespace-nowrap text-xs">
                        {dataHora(c.iniciadaEm)}
                        {c.usuarioNome && (
                          <span className="block text-muted-foreground">{c.usuarioNome}</span>
                        )}
                      </TableCell>
                      <TableCell className="min-w-56 whitespace-normal text-xs">
                        <span className="font-medium">{c.filtros.uf}</span> ·{" "}
                        {resumo(c.filtros.municipios.map((m) => m.nome))}
                        <span className="block text-muted-foreground">
                          {resumo(
                            c.filtros.cnaes.map((x) => x.descricao ?? x.codigo),
                            1,
                          )}
                        </span>
                        {resumoClassificacao(c.filtros) && (
                          <span className="block text-muted-foreground">
                            {resumoClassificacao(c.filtros)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="min-w-40 whitespace-normal">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${COR_SITUACAO[c.situacao]}`}
                        >
                          {LEAD_COLETA_SITUACAO_LABEL[c.situacao]}
                        </span>
                        {c.progresso && (
                          <div className="mt-1.5 space-y-1">
                            <BarraAnimada
                              perc={(c.progresso.feitas / Math.max(1, c.progresso.total)) * 100}
                              cor="bg-sky-500"
                            />
                            <p className="text-xs text-muted-foreground">
                              {c.progresso.feitas} de {c.progresso.total} buscas
                            </p>
                          </div>
                        )}
                        {c.erro && <p className="mt-1 text-xs text-muted-foreground">{c.erro}</p>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{numero(c.encontrados)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {c.importados > 0 ? (
                          <Badge variant="secondary">{numero(c.importados)}</Badge>
                        ) : (
                          numero(c.importados)
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {numero(c.jaClientes)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {numero(c.jaLeads)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {numero(c.inativos)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {numero(c.foraDoFiltro)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
