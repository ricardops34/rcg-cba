"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, EyeOff, FileText, FileUp, Printer, RotateCcw, Send } from "lucide-react";
import type {
  DocumentoRecebido,
  DocumentoRecebidoAtencao,
  DocumentoRecebidoGrupo,
  DocumentoRecebidoLoteResultado,
  DocumentoRecebidoModelo,
  DocumentoRecebidoResumo,
} from "@plataforma/contracts";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useResourceList } from "@/hooks/use-resource";
import { ApiError, apiArquivo, apiDownload, apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { documentoFiscal, moeda } from "@/lib/formato";
import { imprimirPdf } from "@/lib/imprimir-pdf";
import { cn } from "@/lib/utils";
import { useFiltrosUrl } from "@/hooks/use-filtros-url";
import { useAuthStore } from "@/stores/auth-store";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { limitesDoMes, mesAtual, SeletorMes, somarMeses } from "@/components/crud/seletor-mes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  CentralNotasFiltros,
  SEM_FILTROS_CENTRAL,
  type FiltrosCentral,
} from "@/components/fiscal/central-notas-filtros";
import { EtapasDocumento, LegendaEtapas } from "@/components/fiscal/documento-etapas";
import { DocumentoRecebidoSheet, IgnorarDialog } from "@/components/fiscal/documento-recebido-sheet";
import { DanfeVisualizacao } from "@/components/fiscal/documento-visualizacao";
import { EnviarXmlDialog } from "@/components/fiscal/enviar-xml-dialog";
import { CentralEmitidas } from "@/components/fiscal/central-emitidas";
import { SefazColetaPainel } from "@/components/fiscal/sefaz-coleta-painel";
import {
  GRUPOS_DOCUMENTO,
  GRUPO_DOCUMENTO_LABEL,
  GRUPO_DOCUMENTO_VARIANT,
  MODELO_DOCUMENTO_LABEL,
  ORIGEM_DOCUMENTO_LABEL,
  nomeImpresso,
  semImpressao,
} from "@/components/fiscal/documento-recebido-status";

type Atencao = Exclude<DocumentoRecebidoAtencao, "ate_7" | "de_8_a_30" | "acima_30">;

/** O que pede ação, à vista na barra de filtros rápidos; clicar de novo tira. */
const PENDENCIAS: { valor: Atencao; rotulo: string; contar: (r: DocumentoRecebidoResumo) => number; alerta?: boolean }[] = [
  { valor: "nao_enviado_erp", rotulo: "Não enviados ao ERP", contar: (r) => r.naoEnviadosErp },
  { valor: "sem_xml", rotulo: "Sem XML", contar: (r) => r.semXml },
  { valor: "ciencia_erro", rotulo: "Ciência com erro", contar: (r) => r.ciencia.erros, alerta: true },
  { valor: "cancelado_lancado", rotulo: "Cancelado e lançado", contar: (r) => r.canceladosLancados, alerta: true },
  { valor: "pre_nota", rotulo: "Pré-nota a classificar", contar: (r) => r.preNota.quantidade },
];

/** O grupo que cada pendência pressupõe; null = qualquer um. */
const GRUPO_DA_PENDENCIA: Record<Atencao, DocumentoRecebidoGrupo | null> = {
  nao_enviado_erp: "nao_lancado",
  sem_xml: "nao_lancado",
  ciencia_erro: null,
  cancelado_lancado: "cancelado",
  pre_nota: "nao_lancado",
};

function Idade({ d }: { d: DocumentoRecebido }) {
  if (d.idadeDias === null) return <span className="text-muted-foreground">—</span>;
  if (d.grupo !== "nao_lancado") return <span className="tabular-nums text-muted-foreground">{d.idadeDias} d</span>;
  return (
    <Badge
      variant={d.idadeDias > 30 ? "destructive" : d.idadeDias > 7 ? "warning" : "success"}
      className="min-w-12 tabular-nums"
    >
      {d.idadeDias} d
    </Badge>
  );
}


/** Botão de ícone na linha; impedido, fica apagado e a dica diz por quê. */
function BotaoLinha({
  rotulo,
  impedimento,
  onClick,
  children,
}: {
  rotulo: string;
  impedimento: string | null;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={rotulo}
          aria-disabled={!!impedimento}
          className={cn(impedimento && "cursor-not-allowed opacity-35")}
          onClick={(e) => {
            e.stopPropagation();
            if (!impedimento) onClick();
          }}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{impedimento ?? rotulo}</TooltipContent>
    </Tooltip>
  );
}

/** Número ao lado do rótulo de um filtro rápido; some enquanto carrega. */
function Contagem({ n, alerta }: { n: number | undefined; alerta?: boolean }) {
  if (n === undefined) return null;
  return (
    <span className={cn("ml-1 tabular-nums", alerta ? "font-semibold text-destructive" : "text-muted-foreground")}>
      {n.toLocaleString("pt-BR")}
    </span>
  );
}

// Central de Notas (docs/planos/2026-12-10-central-de-notas.md): documentos
// fiscais emitidos contra a empresa — XML enviado na tela, vindo do ERP e
// coletado na SEFAZ. Listagem no padrão das telas, sem cartões (decisão do
// usuário, 13/12/2026, no lugar do painel de 12/12): o que pede ação são
// filtros rápidos com contagem, e o resto fica na cortina de Filtros.
export default function CentralNotasPage() {
  // Vindo do Dashboard de Documentos: emissão, modelo e o que falta lançar.
  const url = useFiltrosUrl();
  const emissaoUrl = { emissaoDe: url.data("de") ?? "", emissaoAte: url.data("ate") ?? "" };
  const queryClient = useQueryClient();
  const podeEnviar = useAuthStore((s) => s.hasPermission("central-notas", "cadastrar"));
  const podeEditar = useAuthStore((s) => s.hasPermission("central-notas", "editar"));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(20);
  const [sortBy, setSortBy] = useState("dtEmissao");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [grupo, setGrupo] = useState<DocumentoRecebidoGrupo | undefined>("nao_lancado");
  // Recebidas (o que a Central trata) ou as NF-e emitidas pela empresa, lidas
  // das Notas de Saída (usuário, 17/12/2026).
  const [lista, setLista] = useState<"recebidas" | "emitidas">("recebidas");
  const [pendencia, setPendencia] = useState<Atencao | undefined>(undefined);
  const [modelo, setModelo] = useState<DocumentoRecebidoModelo | undefined>(() =>
    url.opcao("modelo", Object.keys(MODELO_DOCUMENTO_LABEL) as DocumentoRecebidoModelo[]),
  );
  const [papelFrete, setPapelFrete] = useState<"compra" | "venda" | undefined>(undefined);
  // Mês de emissão: abre sempre no atual (pedido do usuário, 13/12/2026).
  // null = todos os meses, ou o intervalo digitado nos Filtros.
  const [mes, setMes] = useState<string | null>(() =>
    emissaoUrl.emissaoDe || emissaoUrl.emissaoAte ? null : mesAtual(),
  );
  const [filtrosCortina, setFiltrosCortina] = useState<FiltrosCentral>(() => ({ ...SEM_FILTROS_CENTRAL, ...emissaoUrl }));
  const [abertoId, setAbertoId] = useState<string | null>(null);
  // Vindo do sino: abre direto no documento. Direto da URL, e não como estado
  // inicial: o aviso também pode ser clicado com a tela já aberta.
  const router = useRouter();
  const documentoUrl = url.texto("documento") ?? null;
  const detalheId = abertoId ?? documentoUrl;
  const fecharDetalhe = () => {
    setAbertoId(null);
    if (documentoUrl) router.replace("/cadastros/central-notas");
  };
  const [impresso, setImpresso] = useState<DocumentoRecebido | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [ignorandoLote, setIgnorandoLote] = useState(false);
  const [processando, setProcessando] = useState(false);

  const { idade, emissaoDe, emissaoAte, ...demaisFiltros } = filtrosCortina;
  // A faixa de idade só existe para o que não foi lançado.
  const atencao: DocumentoRecebidoAtencao | undefined = pendencia ?? (idade || undefined);

  const voltarAoInicio = () => {
    setSelecionados([]);
    setPage(1);
  };
  const periodo = mes ? limitesDoMes(mes) : { de: emissaoDe, ate: emissaoAte };
  const mudarMes = (m: string | null) => {
    setMes(m);
    setFiltrosCortina((f) => ({ ...f, emissaoDe: "", emissaoAte: "" }));
    voltarAoInicio();
  };
  const aplicarCortina = (f: FiltrosCentral) => {
    const tinhaIntervalo = !!emissaoDe || !!emissaoAte;
    setFiltrosCortina(f);
    // Intervalo digitado vale no lugar do mês; sem ele, volta ao mês atual.
    if (f.emissaoDe || f.emissaoAte) setMes(null);
    else if (tinhaIntervalo) setMes(mesAtual());
    if (f.idade) {
      setGrupo("nao_lancado");
      setPendencia(undefined);
    }
    voltarAoInicio();
  };
  const semIdade = () => setFiltrosCortina((f) => ({ ...f, idade: "" }));
  const mudarGrupo = (g: DocumentoRecebidoGrupo | undefined) => {
    setGrupo(g);
    setPendencia(undefined);
    if (g !== "nao_lancado") semIdade();
    voltarAoInicio();
  };
  const mudarPendencia = (p: Atencao) => {
    const tirar = pendencia === p;
    setPendencia(tirar ? undefined : p);
    setGrupo(tirar ? "nao_lancado" : (GRUPO_DA_PENDENCIA[p] ?? undefined));
    semIdade();
    voltarAoInicio();
  };

  const filtros = {
    ...(search ? { search } : {}),
    ...(modelo ? { modelo } : {}),
    ...(papelFrete ? { papelFrete } : {}),
    ...(periodo.de ? { emissaoDe: periodo.de } : {}),
    ...(periodo.ate ? { emissaoAte: periodo.ate } : {}),
    ...Object.fromEntries(Object.entries(demaisFiltros).filter(([, v]) => v !== "")),
  };

  const { data, isLoading, isFetching, refetch, error } = useResourceList<DocumentoRecebido>("central-notas", {
    page,
    pageSize,
    ...filtros,
    ...(grupo ? { grupo } : {}),
    ...(atencao ? { atencao } : {}),
    ...(sortBy ? { sortBy, sortOrder } : {}),
  });

  const filtrosResumo = { ...filtros, ...(grupo ? { grupo } : {}), ...(atencao ? { atencao } : {}) };
  const { data: resumo } = useQuery({
    queryKey: ["central-notas", "resumo", filtrosResumo],
    queryFn: () => apiFetch<DocumentoRecebidoResumo>("/central-notas/resumo", { query: filtrosResumo }),
  });

  // O que ficou sem lançar antes do mês em tela: sem este aviso, abrir no mês
  // atual esconderia justamente os mais velhos.
  const fimAnterior = mes ? limitesDoMes(somarMeses(mes, -1)).ate : null;
  const { data: resumoAnterior } = useQuery({
    queryKey: ["central-notas", "resumo", "anteriores", fimAnterior],
    queryFn: () =>
      apiFetch<DocumentoRecebidoResumo>("/central-notas/resumo", { query: { emissaoAte: fimAnterior! } }),
    enabled: !!fimAnterior,
  });
  const anteriores = fimAnterior ? resumoAnterior?.grupos.find((g) => g.grupo === "nao_lancado") : undefined;

  // Quantas emitidas no período, para o filtro rápido.
  const { data: emitidas } = useQuery({
    queryKey: ["notas-saida", "emitidas-total", periodo.de, periodo.ate, search],
    queryFn: () =>
      apiFetch<{ total: number }>("/notas-saida", {
        query: {
          comXml: true,
          pageSize: 1,
          ...(search ? { search } : {}),
          ...(periodo.de ? { emissaoDe: periodo.de } : {}),
          ...(periodo.ate ? { emissaoAte: periodo.ate } : {}),
        },
      }),
  });

  const recarregar = () => {
    void queryClient.invalidateQueries({ queryKey: ["central-notas"] });
  };

  const contagem = (g: DocumentoRecebidoGrupo) => resumo?.grupos.find((x) => x.grupo === g);
  const porModelo = (m: DocumentoRecebidoModelo) => resumo?.porModelo.find((x) => x.modelo === m)?.quantidade ?? 0;
  const totalModelos = resumo?.porModelo.reduce((s, m) => s + m.quantidade, 0) ?? 0;

  const lote = async (acao: () => Promise<void>) => {
    setProcessando(true);
    try {
      await acao();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Não foi possível concluir a ação");
    } finally {
      setProcessando(false);
    }
  };

  const avisarLote = (r: DocumentoRecebidoLoteResultado, feito: string, naoSeAplica: string) => {
    toast.success(
      `${r.alterados} documento(s) ${feito}.` + (r.ignorados ? ` ${r.ignorados} ${naoSeAplica}.` : ""),
    );
    setSelecionados([]);
    recarregar();
  };

  const colunas: ColumnDef<DocumentoRecebido>[] = [
    { header: "Idade", className: "text-center", cell: (d) => <Idade d={d} /> },
    { header: "Emissão", sortKey: "dtEmissao", cell: (d) => <span className="tabular-nums">{dataCivilBr(d.dtEmissao)}</span> },
    {
      header: "Documento",
      sortKey: "numero",
      cell: (d) => (
        <span className="flex flex-col">
          <span className="font-mono text-xs">
            {d.numero ?? "—"}
            {d.serie ? `/${d.serie}` : ""}
          </span>
          <span className="text-xs text-muted-foreground">{MODELO_DOCUMENTO_LABEL[d.modelo]}</span>
        </span>
      ),
    },
    {
      header: "Emitente",
      sortKey: "emitenteNome",
      cell: (d) => {
        const p = d.fornecedor ?? d.cliente;
        return (
          <span className="flex flex-col">
            <span className="font-medium">{d.emitenteNome ?? "—"}</span>
            <span className="text-xs text-muted-foreground">
              <span className="tabular-nums">{documentoFiscal(d.emitenteDocumento)}</span>
              {p?.codigoErp ? <span className="ml-2 font-mono">{p.codigoErp}</span> : null}
              {!p && <span className="ml-2 text-warning">sem cadastro</span>}
              {p?.situacaoErp === "pendente" && <span className="ml-2">aguardando ERP</span>}
              {p?.situacaoErp === "erro" && <span className="ml-2 text-destructive">recusado pelo ERP</span>}
              {d.emitenteUf ? <span className="ml-2">{d.emitenteUf}</span> : null}
            </span>
          </span>
        );
      },
    },
    {
      header: "Vl. Total",
      sortKey: "valorTotal",
      className: "text-right",
      cell: (d) => <span className="tabular-nums">{moeda(d.valorTotal)}</span>,
    },
    { header: "Etapas", cell: (d) => <EtapasDocumento d={d} /> },
    {
      header: "Situação",
      cell: (d) => (
        <span className="flex flex-wrap gap-1">
          {d.grupo === "nao_lancado" && d.notaEntrada ? (
            <Badge variant="warning">Pré-nota</Badge>
          ) : (
            <Badge variant={GRUPO_DOCUMENTO_VARIANT[d.grupo]}>{GRUPO_DOCUMENTO_LABEL[d.grupo]}</Badge>
          )}
          {d.grupo === "cancelado" && d.notaEntrada && <Badge variant="destructive">Lançado no ERP</Badge>}
        </span>
      ),
    },
    { header: "Origem", cell: (d) => <span className="text-xs text-muted-foreground">{ORIGEM_DOCUMENTO_LABEL[d.origem]}</span> },
    {
      header: "",
      id: "acoes",
      className: "w-20 text-right",
      cell: (d) => (
        <span className="flex justify-end gap-1">
          <BotaoLinha
            rotulo={`Ver ${nomeImpresso(d.modelo)}`}
            impedimento={
              semImpressao(d.modelo) ?? (d.temXml ? null : `Sem o XML completo não há ${nomeImpresso(d.modelo)}`)
            }
            onClick={() => setImpresso(d)}
          >
            <FileText className="size-4" />
          </BotaoLinha>
          <BotaoLinha
            rotulo="Baixar XML"
            impedimento={d.temXml ? null : "O XML completo ainda não chegou"}
            onClick={() =>
              void apiDownload(`/central-notas/${d.id}/xml`, `${d.chave}.xml`).catch((err: unknown) =>
                toast.error(err instanceof ApiError ? err.message : "Não foi possível baixar o XML"),
              )
            }
          >
            <Download className="size-4" />
          </BotaoLinha>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <CrudHeader
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        placeholder="Buscar emitente, número, CNPJ, chave ou produto do XML..."
        onRefresh={() => {
          void refetch();
          recarregar();
        }}
        isRefreshing={isFetching}
        actions={
          <>
            <CentralNotasFiltros filtros={filtrosCortina} onAplicar={aplicarCortina} />
            {podeEnviar && (
              <Button onClick={() => setEnviando(true)}>
                <FileUp className="size-4" />
                Enviar XML
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <SeletorMes value={mes} onChange={mudarMes} />
        <QuickFilterGroup>
          <QuickFilterButton
            active={lista === "recebidas"}
            onClick={() => {
              setLista("recebidas");
              voltarAoInicio();
            }}
          >
            Recebidas
            <Contagem n={resumo ? resumo.porModelo.reduce((t, m) => t + m.quantidade, 0) : undefined} />
          </QuickFilterButton>
          <QuickFilterButton
            active={lista === "emitidas"}
            onClick={() => {
              setLista("emitidas");
              voltarAoInicio();
            }}
          >
            Emitidas pela empresa
            <Contagem n={emitidas?.total} />
          </QuickFilterButton>
        </QuickFilterGroup>
        {lista === "recebidas" && (
          <>
        <QuickFilterGroup>
          {GRUPOS_DOCUMENTO.map((g) => (
            <QuickFilterButton
              key={g.value}
              active={grupo === g.value && !pendencia}
              onClick={() => mudarGrupo(g.value)}
            >
              {g.label}
              <Contagem n={contagem(g.value)?.quantidade} />
            </QuickFilterButton>
          ))}
          <QuickFilterButton active={!grupo && !pendencia} onClick={() => mudarGrupo(undefined)}>
            Todos
          </QuickFilterButton>
        </QuickFilterGroup>
        <QuickFilterGroup>
          <QuickFilterButton
            active={!modelo}
            onClick={() => {
              setModelo(undefined);
              setPapelFrete(undefined);
              voltarAoInicio();
            }}
          >
            Todos os modelos
            <Contagem n={totalModelos} />
          </QuickFilterButton>
          {(Object.keys(MODELO_DOCUMENTO_LABEL) as DocumentoRecebidoModelo[])
            .filter((m) => m === modelo || porModelo(m) > 0)
            .map((m) => (
              <QuickFilterButton
                key={m}
                active={modelo === m && !papelFrete}
                onClick={() => {
                  setModelo(m);
                  setPapelFrete(undefined);
                  voltarAoInicio();
                }}
              >
                {MODELO_DOCUMENTO_LABEL[m]}
                <Contagem n={porModelo(m)} />
              </QuickFilterButton>
            ))}
        </QuickFilterGroup>
        {(porModelo("57") > 0 || papelFrete) && (
          <QuickFilterGroup>
            {(["compra", "venda"] as const).map((p) => (
              <QuickFilterButton
                key={p}
                active={papelFrete === p}
                onClick={() => {
                  const tirar = papelFrete === p;
                  setPapelFrete(tirar ? undefined : p);
                  setModelo(tirar ? undefined : "57");
                  voltarAoInicio();
                }}
              >
                {p === "compra" ? "CT-e de compras" : "CT-e de vendas"}
                <Contagem n={resumo?.cte[p]} />
              </QuickFilterButton>
            ))}
          </QuickFilterGroup>
        )}
        <QuickFilterGroup>
          {PENDENCIAS.map((p) => {
            const n = resumo ? p.contar(resumo) : undefined;
            return (
              <QuickFilterButton key={p.valor} active={pendencia === p.valor} onClick={() => mudarPendencia(p.valor)}>
                {p.rotulo}
                <Contagem n={n} alerta={p.alerta && !!n} />
              </QuickFilterButton>
            );
          })}
        </QuickFilterGroup>
        {(anteriores?.quantidade || (!mes && (emissaoDe || emissaoAte))) && (
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {!mes && (emissaoDe || emissaoAte) && (
              <span>
                Emissão{emissaoDe ? ` de ${dataCivilBr(emissaoDe)}` : ""}
                {emissaoAte ? ` até ${dataCivilBr(emissaoAte)}` : ""}
              </span>
            )}
            {anteriores && anteriores.quantidade > 0 && fimAnterior && (
              <>
                <span>
                  {anteriores.quantidade.toLocaleString("pt-BR")} não lançado(s) de meses anteriores (
                  {moeda(anteriores.valor)})
                </span>
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-xs"
                  onClick={() => {
                    setGrupo("nao_lancado");
                    setPendencia(undefined);
                    aplicarCortina({ ...SEM_FILTROS_CENTRAL, emissaoAte: fimAnterior });
                  }}
                >
                  Ver
                </Button>
              </>
            )}
          </div>
        )}
          </>
        )}
        {lista === "recebidas" && (
          <div className="ml-auto flex items-center gap-2">
            <SefazColetaPainel />
            <LegendaEtapas />
          </div>
        )}
      </div>

      {lista === "emitidas" && (
        <CentralEmitidas
          search={search}
          periodo={{ de: periodo.de ?? "", ate: periodo.ate ?? "" }}
          vazio={
            mes
              ? "Nenhuma NF-e emitida com XML neste mês. Escolha outro mês ou Todos os meses."
              : "Nenhuma NF-e emitida com XML com esses filtros."
          }
        />
      )}
      {lista === "recebidas" && (
        <>

      {selecionados.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="text-sm font-medium">{selecionados.length} selecionado(s)</span>
          <Button
            size="sm"
            variant="outline"
            disabled={processando}
            onClick={() =>
              lote(async () => {
                await apiDownload("/central-notas/lote/xml", "xml.zip", { ids: selecionados });
              })
            }
          >
            <Download className="size-4" /> Baixar XML (zip)
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={processando}
            onClick={() =>
              lote(async () => {
                const { blob, nome } = await apiArquivo("/central-notas/lote/danfe", "documentos.pdf", {
                  ids: selecionados,
                });
                imprimirPdf(blob);
                const fora = selecionados.length - Number(/(\d+)/.exec(nome)?.[1] ?? selecionados.length);
                if (fora > 0) {
                  toast.info(`${fora} fora da impressão: documento ainda sem XML ou de modelo sem impressão.`);
                }
              })
            }
          >
            <Printer className="size-4" /> Imprimir DANFE/DACTE/DANFSe
          </Button>
          {podeEnviar && (
            <Button
              size="sm"
              variant="outline"
              disabled={processando}
              onClick={() =>
                lote(async () => {
                  const r = await apiFetch<DocumentoRecebidoLoteResultado>("/central-notas/lote/enviar-erp", {
                    method: "POST",
                    body: { ids: selecionados },
                  });
                  avisarLote(r, "na fila do ERP", "não podem ir agora (o detalhe do documento diz o motivo)");
                })
              }
            >
              <Send className="size-4" /> Enviar ao ERP
            </Button>
          )}
          {podeEditar && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={processando}
                onClick={() =>
                  lote(async () => {
                    const r = await apiFetch<DocumentoRecebidoLoteResultado>("/central-notas/lote/manifestar", {
                      method: "POST",
                      body: { ids: selecionados },
                    });
                    avisarLote(r, "voltaram à fila da Ciência", "não estavam com Ciência com erro");
                  })
                }
              >
                <RotateCcw className="size-4" /> Reenviar Ciência
              </Button>
              <Button size="sm" variant="outline" disabled={processando} onClick={() => setIgnorandoLote(true)}>
                <EyeOff className="size-4" /> Ignorar
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelecionados([])}>
            Limpar seleção
          </Button>
        </div>
      )}

      <EntityTable
        columns={colunas}
        rows={data?.data ?? []}
        rowKey={(d) => d.id}
        onRowClick={(d) => setAbertoId(d.id)}
        isLoading={isLoading}
        error={error}
        page={data?.page ?? page}
        pageSize={data?.pageSize ?? pageSize}
        total={data?.total ?? 0}
        totalPages={data?.totalPages ?? 1}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        emptyMessage={
          mes
            ? "Nenhum documento neste mês com esses filtros. Escolha outro mês ou Todos os meses."
            : grupo === "nao_lancado" && !atencao
              ? "Nenhum documento sem lançar. Envie o XML pelo botão Enviar XML."
              : "Nenhum documento com esses filtros."
        }
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={(key, order) => {
          setSortBy(key);
          setSortOrder(order);
        }}
        selectedKeys={selecionados}
        onSelectedKeysChange={setSelecionados}
        storageKey="cadastros-central-notas"
      />

        </>
      )}

      <DocumentoRecebidoSheet
        id={detalheId}
        onOpenChange={(open) => !open && fecharDetalhe()}
        onAlterado={recarregar}
      />
      <Dialog open={!!impresso} onOpenChange={(open) => !open && setImpresso(null)}>
        <DialogContent className="sm:max-w-4xl">
          {impresso && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {nomeImpresso(impresso.modelo)} {impresso.numero ?? ""}
                </DialogTitle>
                <DialogDescription>{impresso.emitenteNome ?? "—"}</DialogDescription>
              </DialogHeader>
              <DanfeVisualizacao
                documentoId={impresso.id}
                nomePadrao={`${nomeImpresso(impresso.modelo).toLowerCase()}-${impresso.numero ?? impresso.chave}.pdf`}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
      <EnviarXmlDialog open={enviando} onOpenChange={setEnviando} onEnviado={recarregar} />
      <IgnorarDialog
        open={ignorandoLote}
        onOpenChange={setIgnorandoLote}
        quantidade={selecionados.length}
        onConfirmar={async (motivo) => {
          try {
            const r = await apiFetch<DocumentoRecebidoLoteResultado>("/central-notas/lote/ignorar", {
              method: "POST",
              body: { ids: selecionados, motivo },
            });
            setIgnorandoLote(false);
            avisarLote(r, "ignorado(s)", "já estavam ignorados");
          } catch (e) {
            toast.error(e instanceof ApiError ? e.message : "Não foi possível ignorar");
          }
        }}
      />
    </div>
  );
}
