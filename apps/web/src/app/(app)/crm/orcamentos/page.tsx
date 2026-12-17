"use client";

import { OrcamentoDatasErp } from "@/components/crud/orcamento-datas-erp";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Orcamento, SituacaoDesconto, StatusOrcamento } from "@plataforma/contracts";
import {
  numeroOrcamento,
  podeExcluirOrcamento,
  ORIGEM_VENDA_ROTULO,
  SITUACAO_DESCONTO_ROTULO,
  SITUACAO_INTEGRACAO_ROTULO,
  situacaoDescontoOrcamento,
  situacaoIntegracaoOrcamento,
} from "@plataforma/contracts";
import { useAuthStore } from "@/stores/auth-store";
import { useOrcamentoJanelaStore } from "@/stores/orcamento-janela-store";
import { QuickFilterButton, QuickFilterGroup } from "@/components/crud/quick-filter-group";
import { useResourceList, useResourceMutations } from "@/hooks/use-resource";
import { ApiError, apiFetch } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { tratarErroErp } from "@plataforma/contracts";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { CrudHeader } from "@/components/crud/crud-header";
import { EntityTable, type ColumnDef } from "@/components/crud/entity-table";
import { StatusDot } from "@/components/crud/status-dot";
import {
  StatusQuickFilter,
  type StatusFilterValue,
} from "@/components/crud/status-quick-filter";
import { FiltersPopover } from "@/components/crud/filters-popover";
import { useFiltrosUrl } from "@/hooks/use-filtros-url";
import {
  SITUACAO_INTEGRACAO_VISUAL,
  STATUS_ORCAMENTO,
  STATUS_ORCAMENTO_LABEL,
  STATUS_ORCAMENTO_VARIANT,
  seloStatusOrcamento,
} from "@/components/crud/orcamento-status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  CheckCircle2,
  Copy,
  Link2,
  Eye,
  MoreHorizontal,
  Pencil,
  Trash2,
  XCircle,
} from "lucide-react";
import { confirmar } from "@/components/ui/confirmar";
import { SITUACAO_ENTREGA_LABEL, type FiltroEntrega } from "@plataforma/contracts";
import { BadgeEntrega } from "@/components/comercial/entrega-nota";
import { VendedoresMultiSelect } from "@/components/crud/vendedores-multi-select";
import { moeda } from "@/lib/formato";

type StatusFiltro = "todos" | StatusOrcamento;
type SituacaoFiltro = "todas" | "aberto" | "vencido" | "faturado";
type DescontoFiltro = "todos" | SituacaoDesconto;
type CarteiraFiltro = "minha" | "equipe" | "outras" | "todas";

const CARTEIRA_OPCOES: { value: CarteiraFiltro; label: string }[] = [
  { value: "minha", label: "Minha carteira" },
  { value: "equipe", label: "Minha equipe" },
  { value: "outras", label: "Outras carteiras" },
  { value: "todas", label: "Todas" },
];

// Etiqueta da trava de desconto (ver situacaoDescontoOrcamento): o que o
// supervisor precisa analisar fica em amarelo; recusado em vermelho.
const DESCONTO_VARIANT: Record<SituacaoDesconto, "warning" | "destructive" | "success"> = {
  bloqueado: "warning",
  aguardando: "warning",
  recusado: "destructive",
  liberado: "success",
};

function DescontoBadge({ o }: { o: Orcamento }) {
  const situacao = situacaoDescontoOrcamento(o);
  if (!situacao) return null;
  return (
    <Badge variant={DESCONTO_VARIANT[situacao]}>
      {SITUACAO_DESCONTO_ROTULO[situacao]}
    </Badge>
  );
}

/** Datas de um filtro de período (AAAA-MM-DD, como o campo de data entrega). */
interface Periodo {
  de: string;
  ate: string;
}
const SEM_PERIODO: Periodo = { de: "", ate: "" };

const dataBr = dataCivilBr;

// Acompanhamento do pedido no ERP (situacaoIntegracaoOrcamento): só faz
// sentido depois de aprovado, que é quando o orçamento vai ao ERP. A marca de
// quebra acompanha a situação na legenda.
/**
 * Endereço do cliente numa linha (rua · bairro · cidade/UF), para diferenciar
 * clientes de mesmo nome na listagem. Sem cadastro, só a praça digitada.
 */
function enderecoCliente(o: Orcamento): string {
  const c = o.cliente;
  const municipio = c ? c.municipio : o.prospectMunicipio;
  const uf = c ? c.uf : o.prospectUf;
  const cidade = [municipio?.trim(), uf?.trim()].filter(Boolean).join("/");
  return [c?.endereco?.trim(), c?.bairro?.trim(), cidade].filter(Boolean).join(" · ");
}

function integracaoIndicador(o: Orcamento) {
  const situacao = situacaoIntegracaoOrcamento(o);
  if (situacao === "nao_enviado") return null;
  const visual = SITUACAO_INTEGRACAO_VISUAL[situacao];
  let legenda = SITUACAO_INTEGRACAO_ROTULO[situacao];
  if (o.comQuebra) legenda += " — com quebra";
  if (o.codigoErp) legenda += ` (pedido ${o.codigoErp})`;
  if (situacao === "erro_integracao" && o.erroIntegracao) {
    legenda += `: ${tratarErroErp(o.erroIntegracao).resumo}`;
  }
  return { icone: visual.icone, cor: visual.cor, legenda };
}

export default function OrcamentosPage() {
  // Filtros que podem vir do link do assistente — ver `useFiltrosUrl`.
  const urlFiltros = useFiltrosUrl();
  const [search, setSearch] = useState(() => urlFiltros.texto("search") ?? "");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTamanhoPagina(10);
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [status_, setStatus] = useState<StatusFilterValue>("ativos");
  const [statusOrcamento, setStatusOrcamento] = useState<StatusFiltro>("todos");
  const [situacao, setSituacao] = useState<SituacaoFiltro>("todas");
  const [entrega, setEntrega] = useState<"todas" | FiltroEntrega>("todas");
  const [desconto, setDesconto] = useState<DescontoFiltro>(
    () => (urlFiltros.texto("desconto") as DescontoFiltro | undefined) ?? "todos",
  );
  // null = o padrão do perfil (ver carteiraPadrao), decidido quando o escopo chega.
  const [carteiraEscolhida, setCarteira] = useState<CarteiraFiltro | null>(null);
  const podeLiberarDesconto = useAuthStore((s) => s.hasPermission)("orcamentos", "aprovar");
  const [criado, setCriado] = useState<Periodo>(SEM_PERIODO);
  const [validade, setValidade] = useState<Periodo>(SEM_PERIODO);
  const [retorno, setRetorno] = useState<Periodo>(SEM_PERIODO);
  const [clienteId] = useState(() => urlFiltros.texto("clienteId"));
  const [vendedorIds, setVendedorIds] = useState<string[]>(() =>
    // O link do assistente manda um vendedor; a tela aceita vários.
    (urlFiltros.texto("vendedorIds") ?? urlFiltros.texto("vendedorId") ?? "")
      .split(",")
      .filter(Boolean),
  );

  const vendedoresEscopoQuery = useVendedoresEscopo();
  const opcoesVendedor = vendedoresEscopoQuery.data?.data ?? [];
  const mostrarFiltroVendedor = !(
    vendedoresEscopoQuery.data?.ehVendedorPuro ?? false
  );
  // Filtro rápido de carteira (decisão de 10/11): só para quem tem vendedor
  // ligado e alguma coisa além da própria carteira para separar.
  //   vendedor que atende outras carteiras → Minha | Outras | Todas (começa Minha)
  //   supervisor/gerente                   → Minha | Equipe | Todas (começa Equipe)
  //   Administrador com vendedor           → Minha | Outras | Todas (começa Todas)
  const escopoUsuario = vendedoresEscopoQuery.data;
  const temEquipe = escopoUsuario?.temEquipe ?? false;
  const veOutras = escopoUsuario?.veOutrasCarteiras ?? false;
  const carteiraOpcoes = CARTEIRA_OPCOES.filter(
    (o) => (o.value !== "equipe" || temEquipe) && (o.value !== "outras" || veOutras),
  );
  const mostrarFiltroCarteira =
    !!escopoUsuario?.meuVendedorId && (temEquipe || veOutras);
  const carteiraPadrao: CarteiraFiltro = !escopoUsuario?.restrito
    ? "todas"
    : temEquipe
      ? "equipe"
      : "minha";
  const carteira = mostrarFiltroCarteira ? (carteiraEscolhida ?? carteiraPadrao) : "todas";

  const { data, isLoading, isFetching, refetch, error } =
    useResourceList<Orcamento>("orcamentos", {
      search,
      page,
      pageSize,
      sortBy,
      sortOrder,
      ...(status_ !== "todos" ? { ativo: status_ === "ativos" } : {}),
      ...(statusOrcamento !== "todos" ? { status: statusOrcamento } : {}),
      ...(situacao !== "todas" ? { situacao } : {}),
      ...(entrega !== "todas" ? { entrega } : {}),
      ...(desconto !== "todos" ? { desconto } : {}),
      ...(carteira !== "todas" ? { carteira } : {}),
      ...(criado.de ? { dataInicio: criado.de } : {}),
      // O dia inteiro: "até 15/10" inclui o que foi criado durante o dia 15.
      ...(criado.ate ? { dataFim: `${criado.ate}T23:59:59` } : {}),
      ...(validade.de ? { validadeInicio: validade.de } : {}),
      ...(validade.ate ? { validadeFim: validade.ate } : {}),
      ...(retorno.de ? { retornoInicio: retorno.de } : {}),
      ...(retorno.ate ? { retornoFim: retorno.ate } : {}),
      ...(clienteId ? { clienteId } : {}),
      ...(vendedorIds.length ? { vendedorIds } : {}),
    });

  const { remove, update } = useResourceMutations<
    unknown,
    { status: StatusOrcamento }
  >("orcamentos");

  const queryClient = useQueryClient();
  // O orçamento abre na janela flutuante (minimiza no carrinho), sobre a lista.
  const abrirNaJanela = useOrcamentoJanelaStore((s) => s.abrir);
  const abrirEdicao = (o: Orcamento) => abrirNaJanela({ modo: "editar", id: o.id });
  // Abre o formulário já em modo cópia: novo orçamento em rascunho, com o
  // cliente e os itens deste. É o caminho para aprovado, vencido e o
  // histórico do ERP, que não se editam.
  const abrirCopia = (o: Orcamento) => abrirNaJanela({ modo: "copiar", id: o.id });

  // Aprovar (efetivar) e recusar mudam só o status. É o mesmo PATCH da tela de
  // edição, então valem as mesmas regras do servidor: a trava de desconto
  // volta como 409 com a mensagem pronta.
  const mudarStatus = async (o: Orcamento, status: "aprovado" | "recusado") => {
    const acao = status === "aprovado" ? "Aprovar" : "Recusar";
    if (!(await confirmar({ titulo: `${acao} o orçamento Nº ${numeroOrcamento(o)}?`, acao, destrutiva: status === "recusado" }))) return;
    try {
      await update.mutateAsync({ id: o.id, input: { status } });
      toast.success(
        status === "aprovado" ? "Orçamento aprovado" : "Orçamento recusado",
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : `Erro ao ${acao.toLowerCase()} o orçamento`,
      );
    }
  };

  // Gera (ou recupera) o link público e copia para a área de transferência: o
  // vendedor cola onde quiser (WhatsApp, e-mail). Orçamento com pendência de
  // desconto volta 409 com o motivo.
  const copiarLinkCliente = async (o: Orcamento) => {
    try {
      const { token, url: urlBase } = await apiFetch<{
        token: string;
        url: string | null;
      }>(
        `/orcamentos/${o.id}/link`,
        { method: "POST" },
      );
      // A base vem do parâmetro ORCAMENTO_LINK_URL_BASE; sem ela, o endereço desta tela.
      const url = urlBase ?? `${window.location.origin}/o/${token}`;
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado — cole na mensagem para o cliente");
      // Gerar o link passa o rascunho para enviado.
      void queryClient.invalidateQueries({ queryKey: ["orcamentos"] });
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Erro ao gerar o link",
      );
    }
  };

  const onDelete = async (o: Orcamento) => {
    if (!(await confirmar({ titulo: `Excluir o orçamento Nº ${numeroOrcamento(o)}?`, acao: "Excluir", destrutiva: true }))) return;
    try {
      await remove.mutateAsync(o.id);
      toast.success("Orçamento excluído");
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Erro ao excluir orçamento",
      );
    }
  };

  const filtrosAtivos =
    statusOrcamento !== "todos" ||
    situacao !== "todas" ||
    entrega !== "todas" ||
    desconto !== "todos" ||
    vendedorIds.length > 0 ||
    [criado, validade, retorno].some((p) => p.de || p.ate);
  const limparFiltros = () => {
    setStatusOrcamento("todos");
    setSituacao("todas");
    setEntrega("todas");
    setDesconto("todos");
    setCriado(SEM_PERIODO);
    setValidade(SEM_PERIODO);
    setRetorno(SEM_PERIODO);
    setVendedorIds([]);
    setPage(1);
  };
  /** Par de datas "de — até" de um filtro de período. */
  const campoPeriodo = (
    rotulo: string,
    valor: Periodo,
    alterar: (p: Periodo) => void,
  ) => (
    <div className="space-y-2">
      <FieldLabel>{rotulo}</FieldLabel>
      <div className="grid grid-cols-2 gap-2">
        <Input
          type="date"
          aria-label={`${rotulo} — de`}
          value={valor.de}
          max={valor.ate || undefined}
          onChange={(e) => {
            alterar({ ...valor, de: e.target.value });
            setPage(1);
          }}
        />
        <Input
          type="date"
          aria-label={`${rotulo} — até`}
          value={valor.ate}
          min={valor.de || undefined}
          onChange={(e) => {
            alterar({ ...valor, ate: e.target.value });
            setPage(1);
          }}
        />
      </div>
    </div>
  );

  const menuAcoes = (o: Orcamento) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label="Ações"
          variant="ghost"
          size="icon"
          className="size-8"
          onClick={(ev) => ev.stopPropagation()}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {o.status === "aprovado" || o.status === "expirado" ? (
          <DropdownMenuItem onClick={() => abrirEdicao(o)}>
            <Eye className="size-4" /> Visualizar
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={() => abrirEdicao(o)}>
            <Pencil className="size-4" /> Editar
          </DropdownMenuItem>
        )}
        {/* Aprovado é definitivo e vencido só se copia — o servidor recusa. */}
        {o.status !== "aprovado" && o.status !== "expirado" && (
          <DropdownMenuItem onClick={() => mudarStatus(o, "aprovado")}>
            <CheckCircle2 className="size-4" /> Aprovar
          </DropdownMenuItem>
        )}
        {o.status !== "aprovado" &&
          o.status !== "expirado" &&
          o.status !== "recusado" && (
            <DropdownMenuItem onClick={() => mudarStatus(o, "recusado")}>
              <XCircle className="size-4" /> Recusar
            </DropdownMenuItem>
          )}
        {(o.status === "rascunho" || o.status === "enviado") && (
          <DropdownMenuItem onClick={() => copiarLinkCliente(o)}>
            <Link2 className="size-4" /> Link para o cliente
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => abrirCopia(o)}>
          <Copy className="size-4" /> Copiar
        </DropdownMenuItem>
        {/* Só sem integração — o servidor recusa o resto (409) */}
        {podeExcluirOrcamento(o) && (
          <DropdownMenuItem variant="destructive" onClick={() => onDelete(o)}>
            <Trash2 className="size-4" /> Excluir
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const columns: ColumnDef<Orcamento>[] = [
    {
      header: "Nº",
      sortKey: "numero",
      className: "w-16",
      cell: (o) => <span className="font-mono text-xs">{numeroOrcamento(o)}</span>,
    },
    {
      // Código + Razão Social, no padrão da Posição de Cliente (04/12/2026);
      // o endereço embaixo é o dado próprio desta tela (clientes de mesmo nome).
      header: "Código",
      cell: (o) => (
        <span className="font-mono text-xs">{o.cliente?.codigoErp || "—"}</span>
      ),
    },
    {
      header: "Razão Social",
      className: "whitespace-normal",
      cell: (o) => (
        <div>
          <span className="block max-w-72 font-medium">
            {o.cliente ? o.cliente.razaoSocial : `${o.prospectNome ?? ""} (não cliente)`}
          </span>
          {enderecoCliente(o) ? (
            <span className="block text-xs text-muted-foreground">{enderecoCliente(o)}</span>
          ) : null}
        </div>
      ),
    },
    {
      header: "Vendedor",
      cell: (o) => (
        <span className="text-xs">
          {o.vendedor.nomeReduzido || o.vendedor.nome}
          {/* A venda é sempre do vendedor do cliente; quando quem a montou foi
              outra pessoa (supervisor, gerente, administração ou o próprio
              cliente), a origem aparece ao lado do nome — senão a leitura de
              desempenho confunde "o vendedor fez" com "fizeram por ele". */}
          {o.origem !== "vendedor" && (
            <span className="ml-1 text-muted-foreground">
              · via {ORIGEM_VENDA_ROTULO[o.origem]}
            </span>
          )}
        </span>
      ),
    },
    {
      header: "Status",
      sortKey: "status",
      cell: (o) => (
        <div className="flex flex-wrap items-center gap-1">
          <Badge
            variant={STATUS_ORCAMENTO_VARIANT[o.status]}
            {...seloStatusOrcamento(o, situacaoIntegracaoOrcamento(o))}
          >
            {STATUS_ORCAMENTO_LABEL[o.status]}
          </Badge>
          <DescontoBadge o={o} />
        </div>
      ),
    },
    {
      header: "Integração",
      cell: (o) => {
        const indicador = integracaoIndicador(o);
        if (!indicador) return <span className="text-muted-foreground">—</span>;
        const Icone = indicador.icone;
        return (
          <Tooltip>
            <TooltipTrigger asChild>
              <Icone className={`size-4 ${indicador.cor}`} />
            </TooltipTrigger>
            <TooltipContent className="max-w-sm">
              <div className="space-y-1.5">
                <p className="font-medium">{indicador.legenda}</p>
                <OrcamentoDatasErp orcamento={o} />
              </div>
            </TooltipContent>
          </Tooltip>
        );
      },
    },
    {
      // Pedido faturado: a entrega das notas. Antes disso, só quem vai levar.
      header: "Entrega",
      cell: (o) =>
        o.entrega ? (
          <div className="space-y-0.5">
            {o.entrega.situacao && <BadgeEntrega situacao={o.entrega.situacao} />}
            {o.entrega.transportadora && (
              <p className="text-xs text-muted-foreground">{o.entrega.transportadora}</p>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      header: "Total",
      sortKey: "vlrTotal",
      className: "text-right",
      cell: (o) => moeda(o.vlrTotal),
    },
    {
      header: "Válido até",
      sortKey: "dataValidade",
      cell: (o) => dataBr(o.dataValidade),
    },
    {
      header: "Ativo",
      sortKey: "ativo",
      cell: (o) => <StatusDot active={o.ativo} />,
    },
    {
      header: "",
      className: "w-10",
      cell: (o) => menuAcoes(o),
    },
  ];

  return (
    <div className="space-y-4">
      <div data-tour="orcamentos-busca">
        <CrudHeader
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          onRefresh={() => refetch()}
          isRefreshing={isFetching}
          onCreate={() => abrirNaJanela({ modo: "novo" })}
          createLabel="Novo orçamento"
          actions={
            <FiltersPopover active={filtrosAtivos} onClear={limparFiltros}>
              <div className="space-y-2">
                <FieldLabel>Situação</FieldLabel>
                <Select
                  value={situacao}
                  onValueChange={(v) => {
                    setSituacao(v as SituacaoFiltro);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas</SelectItem>
                    <SelectItem value="aberto">Abertos (dentro da validade)</SelectItem>
                    <SelectItem value="vencido">Vencidos</SelectItem>
                    <SelectItem value="faturado">Faturados</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <FieldLabel>Entrega do pedido</FieldLabel>
                <Select
                  value={entrega}
                  onValueChange={(v) => {
                    setEntrega(v as "todas" | FiltroEntrega);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas</SelectItem>
                    <SelectItem value="em_aberto">Por transportadora, não entregues</SelectItem>
                    {Object.entries(SITUACAO_ENTREGA_LABEL).map(([v, rotulo]) => (
                      <SelectItem key={v} value={v}>
                        {rotulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <FieldLabel>Status</FieldLabel>
                <Select
                  value={statusOrcamento}
                  onValueChange={(v) => {
                    setStatusOrcamento(v as StatusFiltro);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {STATUS_ORCAMENTO.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <FieldLabel>Desconto</FieldLabel>
                <Select
                  value={desconto}
                  onValueChange={(v) => {
                    setDesconto(v as DescontoFiltro);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {(Object.keys(SITUACAO_DESCONTO_ROTULO) as SituacaoDesconto[]).map((s) => (
                      <SelectItem key={s} value={s}>
                        {SITUACAO_DESCONTO_ROTULO[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {mostrarFiltroVendedor && (
                <div className="space-y-2">
                  <FieldLabel>Vendedor</FieldLabel>
                  <VendedoresMultiSelect
                    value={vendedorIds}
                    onChange={(ids) => {
                      setVendedorIds(ids);
                      setPage(1);
                    }}
                    opcoes={opcoesVendedor}
                  />
                </div>
              )}

              {campoPeriodo("Criado entre", criado, setCriado)}
              {campoPeriodo("Válido até entre", validade, setValidade)}
              {campoPeriodo("Retorno entre", retorno, setRetorno)}
            </FiltersPopover>
          }
        />
      </div>

      <div
        data-tour="orcamentos-filtros"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusQuickFilter
            value={status_}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          />
          {mostrarFiltroCarteira && (
            <QuickFilterGroup>
              {carteiraOpcoes.map((opt) => (
                <QuickFilterButton
                  key={opt.value}
                  active={carteira === opt.value}
                  onClick={() => {
                    setCarteira(opt.value);
                    setPage(1);
                  }}
                >
                  {opt.label}
                </QuickFilterButton>
              ))}
            </QuickFilterGroup>
          )}
          {/* Atalho de quem libera desconto: o que está esperando por ele. */}
          {podeLiberarDesconto && (
            <QuickFilterGroup>
              <QuickFilterButton
                active={desconto === "aguardando"}
                onClick={() => {
                  setDesconto(desconto === "aguardando" ? "todos" : "aguardando");
                  setPage(1);
                }}
              >
                Aguardando liberação
              </QuickFilterButton>
              <QuickFilterButton
                active={desconto === "bloqueado"}
                onClick={() => {
                  setDesconto(desconto === "bloqueado" ? "todos" : "bloqueado");
                  setPage(1);
                }}
              >
                Bloqueados por desconto
              </QuickFilterButton>
            </QuickFilterGroup>
          )}
        </div>
      </div>

      <div data-tour="orcamentos-lista">
        <EntityTable
          columns={columns}
          rows={data?.data ?? []}
          rowKey={(o) => o.id}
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
          onRowClick={abrirEdicao}
          emptyMessage="Nenhum orçamento cadastrado."
          sortBy={sortBy}
          sortOrder={sortOrder}
          onSortChange={(key, order) => {
            setSortBy(key);
            setSortOrder(order);
          }}
          storageKey="orcamentos"
          mobileCard={(o) => {
            const indicador = integracaoIndicador(o);
            const Icone = indicador?.icone;
            return (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      Nº {numeroOrcamento(o)}
                    </span>
                    <Badge
                      variant={STATUS_ORCAMENTO_VARIANT[o.status]}
                      {...seloStatusOrcamento(o, situacaoIntegracaoOrcamento(o))}
                    >
                      {STATUS_ORCAMENTO_LABEL[o.status]}
                    </Badge>
                    <DescontoBadge o={o} />
                    {o.entrega?.situacao ? <BadgeEntrega situacao={o.entrega.situacao} /> : null}
                    {indicador && Icone ? (
                      <Icone className={`size-4 ${indicador.cor}`} aria-label={indicador.legenda} />
                    ) : null}
                    {!o.ativo ? <span className="text-xs text-muted-foreground">inativo</span> : null}
                  </div>
                  <p className="break-words text-sm font-medium">
                    {o.cliente ? o.cliente.nomeFantasia || o.cliente.razaoSocial : `${o.prospectNome ?? ""} (não cliente)`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {o.vendedor.nomeReduzido || o.vendedor.nome}
                    {o.dataValidade ? ` · válido até ${dataBr(o.dataValidade)}` : ""}
                  </p>
                  {enderecoCliente(o) ? (
                    <p className="break-words text-xs text-muted-foreground">{enderecoCliente(o)}</p>
                  ) : null}
                  {o.dataRetorno ? (
                    <p className="text-xs text-muted-foreground">
                      Retorno{" "}
                      {new Date(o.dataRetorno).toLocaleString("pt-BR", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-sm font-semibold tabular-nums">{moeda(o.vlrTotal)}</span>
                  {menuAcoes(o)}
                </div>
              </div>
            );
          }}
        />
      </div>
    </div>
  );
}
