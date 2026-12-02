"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Radar, X } from "lucide-react";
import { toast } from "sonner";
import {
  PROSPECCAO_FONTE_LABEL,
  PROSPECCAO_MEI_LABEL,
  PROSPECCAO_PORTE_LABEL,
  type ProspeccaoCnae,
  type ProspeccaoColeta,
  type ProspeccaoLimites,
  type ProspeccaoMei,
  type ProspeccaoMunicipio,
  type ProspeccaoPorte,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FilterMultiSelect } from "@/components/crud/filter-multi-select";

const UFS = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT",
  "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

const numero = (v: number) => v.toLocaleString("pt-BR");

const OPCOES_PORTE = (Object.keys(PROSPECCAO_PORTE_LABEL) as ProspeccaoPorte[]).map((p) => ({
  value: p,
  label: PROSPECCAO_PORTE_LABEL[p],
}));

/**
 * Formulário da coleta de leads na base da Receita (CRM > Prospecção de Leads
 * e o "Gerar leads" do Mapa de Leads). Só para quem tem
 * `prospeccao-leads.cadastrar` — quem chama decide se mostra; a API recusa.
 */
export function ColetaLeadsForm({
  ufInicial = "MS",
  onIniciada,
}: {
  ufInicial?: string;
  /** Depois de iniciar (ex.: fechar a cortina do mapa). */
  onIniciada?: () => void;
}) {
  const queryClient = useQueryClient();
  const [uf, setUf] = useState(ufInicial);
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
  // A mesma consulta da tela de Prospecção (cache compartilhado).
  const coletasQuery = useQuery({
    queryKey: ["prospeccao", "coletas"],
    queryFn: () => apiFetch<ProspeccaoColeta[]>("/leads/prospeccao/coletas"),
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
  // Teto de atividades por coleta (PROSPECCAO_MAX_CNAES); a API também recusa.
  const excedeCnaes = !!limites && cnaes.length > limites.maxCnaes;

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
      toast.success("Coleta iniciada — acompanhe o progresso em Prospecção de Leads.");
      void queryClient.invalidateQueries({ queryKey: ["prospeccao", "coletas"] });
      onIniciada?.();
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível iniciar a coleta."),
  });

  return (
    // @container: a grade segue a largura do painel (cortina redimensionável ou
    // página), não a da janela — em cortina estreita, `md:` forçava 3 colunas.
    <div className="@container space-y-4">
      <div className="grid gap-3 [&>*]:min-w-0 @md:grid-cols-[8rem_1fr] @3xl:grid-cols-[8rem_1fr_1.5fr]">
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
          <Escolhidos valores={municipios} opcoes={opcoesMunicipio} onChange={setMunicipios} />
        </div>
        <div className="space-y-1.5 @md:col-span-2 @3xl:col-span-1">
          <p className={`text-xs ${excedeCnaes ? "text-destructive" : "text-muted-foreground"}`}>
            Atividades (CNAE){limites && ` — até ${limites.maxCnaes}`}
          </p>
          <FilterMultiSelect
            value={cnaes}
            onChange={setCnaes}
            options={opcoesCnae}
            placeholder={cnaesQuery.isLoading ? "Carregando…" : "Escolha as atividades"}
            searchPlaceholder="Buscar por código ou descrição…"
          />
          <Escolhidos valores={cnaes} opcoes={opcoesCnae} onChange={setCnaes} />
        </div>
      </div>

      <div className="grid gap-3 [&>*]:min-w-0 @md:grid-cols-2 @3xl:grid-cols-[10rem_1fr_10rem]">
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
      <div className="grid gap-3 [&>*]:min-w-0 @md:grid-cols-2">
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
            coletar.isPending || rodando || municipios.length === 0 || cnaes.length === 0 || excede || excedeCnaes
          }
        >
          {coletar.isPending ? <Loader2 className="size-4 animate-spin" /> : <Radar className="size-4" />}
          Coletar
        </Button>
        <p className={`text-xs ${excede || excedeCnaes ? "text-destructive" : "text-muted-foreground"}`}>
          {excedeCnaes && `No máximo ${limites?.maxCnaes} atividades por coleta (você escolheu ${cnaes.length}); tire algumas. `}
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
    </div>
  );
}

/**
 * Os escolhidos à vista, com "×" para tirar um: no campo só aparece "4
 * selecionados", e editar a coleta exige saber quais são.
 */
function Escolhidos({
  valores,
  opcoes,
  onChange,
}: {
  valores: string[];
  opcoes: { value: string; label: string }[];
  onChange: (v: string[]) => void;
}) {
  if (valores.length < 2) return null;
  const rotulo = new Map(opcoes.map((o) => [o.value, o.label]));
  return (
    <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto pt-1">
      {valores.map((v) => (
        <span
          key={v}
          className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/50 px-1.5 py-0.5 text-xs"
        >
          <span className="truncate">{rotulo.get(v) ?? v}</span>
          <button
            type="button"
            aria-label={`Tirar ${rotulo.get(v) ?? v}`}
            className="text-muted-foreground hover:text-foreground"
            onClick={() => onChange(valores.filter((x) => x !== v))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <button
        type="button"
        className="px-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
        onClick={() => onChange([])}
      >
        limpar
      </button>
    </div>
  );
}
