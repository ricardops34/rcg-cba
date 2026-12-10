"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PosicaoCliente, SugestaoCompraCalculada } from "@plataforma/contracts";
import { ApiError, apiFetch, assetUrl } from "@/lib/api-client";
import { dataCivilBr } from "@/lib/data";
import { SugestaoCompraCalculadaTabela } from "@/components/crud/sugestao-compra-calculada";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusDot } from "@/components/crud/status-dot";
import { TituloStatusBadge } from "@/components/comercial/titulo-status-badge";
import { SortableTableHead } from "@/components/crud/sortable-table-head";
import { useLargurasColunas } from "@/components/crud/larguras-colunas";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NotaSaidaSheet } from "@/components/comercial/nota-saida-detalhe";
import { NotaEntradaSheet } from "@/components/compras/nota-entrada-detalhe";
import { TabelaEquipamentos } from "@/components/comercial/posicao-cliente-equipamentos";
import { TituloReceberSheet } from "@/components/comercial/titulo-receber-detalhe";
import { ProdutoSheet } from "@/components/comercial/produto-detalhe";
import {
  SegundaViaNota,
  SegundaViaTitulo,
  useEnvioPorEmail,
  useEnvioPorSms,
  useEmailDisponivel,
  useSmsDisponivel,
} from "@/components/comercial/segunda-via";
import { HistoricoAtendimento } from "@/components/comercial/historico-atendimento";
import { PosicaoClienteEmails } from "@/components/comercial/posicao-cliente-emails";
import { PosicaoClienteMapa } from "@/components/comercial/posicao-cliente-mapa";
import { LiberacoesDesconto, useLiberacoesPendentes } from "@/components/comercial/posicao-cliente-liberacoes";
import { useAuthStore } from "@/stores/auth-store";
import { Paginacao } from "@/components/crud/paginacao";
import {
  CartoesPorAno,
  CorpoPorAno,
  FiltroAno,
  TODOS_OS_ANOS,
  agruparPorAno,
  anosDisponiveis,
  filtrarPorAno,
  resumoPorAno,
  usePaginaLocal,
} from "@/components/comercial/posicao-cliente-ano";
import { useAtendimentoJanelaStore } from "@/stores/atendimento-janela-store";
import { ArrowLeft, Eye, Loader2, Mail, MessageCircle, MessageSquareText, Pencil, Search, UserPlus, Wrench } from "lucide-react";
import {
  CompletarContatosDialog,
  ConcorrenciaDialog,
  temContatoVazio,
} from "@/components/comercial/posicao-cliente-edicao-rapida";
import { ClienteSheet } from "@/components/crud/cliente-form";
import { moeda } from "@/lib/formato";

const LIST_ROUTE = "/comercial/posicao-cliente";

type TituloSituacaoFiltro = "todos" | "aberto" | "vencido" | "baixado";
type NotaTipoFiltro = "todas" | "vendas" | "comodato";
type SortOrder = "asc" | "desc";

type NotaRow = PosicaoCliente["notas"][number];
type TituloRow = PosicaoCliente["titulos"][number];
type MixRow = PosicaoCliente["mix"][number];
type DevolucaoRow = PosicaoCliente["devolucoes"][number];

// Comparador genérico pra ordenação client-side: string usa localeCompare
// pt-BR, número/booleano (já convertido em 0/1) usa subtração; null sempre
// vai pro fim, independente da direção.
function compareValores(a: string | number | null, b: string | number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "string" && typeof b === "string") return a.localeCompare(b, "pt-BR");
  return (a as number) - (b as number);
}

const STATUS_ORDEM: Record<TituloRow["status"], number> = { aberto: 0, vencido: 1, baixado: 2 };

const percentual = (v: number | null | undefined) =>
  v != null ? `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—";
const dataBr = dataCivilBr;

const telefoneBr = (v: string | null | undefined) => {
  if (!v) return "Número não informado";
  const digits = v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digits.length === 11)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10)
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return v;
};

const TIPO_CONTATO_LABEL = {
  geral: "Geral",
  financeiro: "Financeiro",
  compras: "Compras",
  contabilidade_fiscal: "Contabilidade/Fiscal",
  outros: "Outros",
} as const;

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words text-sm">{value ?? "—"}</p>
    </div>
  );
}

function Metrica({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/70 bg-card p-3 md:p-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-tight md:text-2xl">{value}</p>
    </div>
  );
}

/**
 * Número da nota com cara de link. A linha inteira já abre o detalhe, mas só
 * o cursor dizia isso — o sistema anterior mostrava o número em azul, e é
 * nele que o usuário procura onde clicar.
 */
function LinkNota({
  numero,
  serie,
  onAbrir,
}: {
  numero: string;
  serie: string | null;
  onAbrir: () => void;
}) {
  return (
    <button
      type="button"
      className="font-mono font-medium text-primary underline-offset-2 hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        onAbrir();
      }}
    >
      {numero}
      {serie && <span className="text-muted-foreground">/{serie}</span>}
    </button>
  );
}

/**
 * Busca por número/série e o recorte venda × comodato. Quem entra em cada
 * lado é decidido no back-end (venda efetiva; remessa de comodato).
 */
function filtrarNotas(lista: NotaRow[], busca: string, tipo: NotaTipoFiltro): NotaRow[] {
  const termo = busca.trim().toLowerCase();
  return lista.filter((n) => {
    if (tipo === "vendas" && n.comodato) return false;
    if (tipo === "comodato" && !n.comodato) return false;
    return !termo || `${n.numero} ${n.serie ?? ""}`.toLowerCase().includes(termo);
  });
}

function ordenarNotas(lista: NotaRow[], sortBy: string, sortOrder: SortOrder): NotaRow[] {
  const valor = (n: NotaRow): string | number | null => {
    switch (sortBy) {
      case "numero":
        // Pelo valor, não pelo texto: a nota antiga tem 6 dígitos ("068704")
        // e a nova 9 ("000112832"), e como texto a antiga vinha depois.
        return /^\d+$/.test(n.numero) ? n.numero.padStart(15, "0") : n.numero;
      case "comodato":
        return n.comodato ? 1 : 0;
      case "dtEmissao":
        return n.dtEmissao;
      case "vendedor":
        return n.vendedor ? n.vendedor.nomeReduzido || n.vendedor.nome : null;
      case "vlrBruto":
        return n.vlrBruto;
      default:
        return null;
    }
  };
  const ordenadas = [...lista].sort((a, b) => compareValores(valor(a), valor(b)));
  return sortOrder === "desc" ? ordenadas.reverse() : ordenadas;
}

/**
 * Aba "Notas fiscais": a venda e a remessa de comodato numa lista só, com a
 * coluna Comodato e o filtro para separar. Até 2026-10-07 eram duas abas com
 * as mesmas colunas.
 */
function TabelaNotas({
  notas,
  busca,
  onBuscaChange,
  tipo,
  onTipoChange,
  sortBy,
  sortOrder,
  onToggleSort,
  onSelecionar,
  mensagemVazio,
  anos,
  ano,
  onAnoChange,
}: {
  /** Já filtradas, ordenadas e agrupadas por ano de emissão. */
  notas: NotaRow[];
  busca: string;
  onBuscaChange: (v: string) => void;
  tipo: NotaTipoFiltro;
  onTipoChange: (v: NotaTipoFiltro) => void;
  sortBy: string;
  sortOrder: SortOrder;
  onToggleSort: (key: string) => void;
  onSelecionar: (id: string) => void;
  mensagemVazio: string;
  anos: string[];
  ano: string;
  onAnoChange: (ano: string) => void;
}) {
  const resumo = useMemo(
    () =>
      resumoPorAno(notas, (n) => n.dtEmissao, { singular: "nota", plural: "notas" }, (n) => n.vlrBruto),
    [notas],
  );
  const { itens, paginacao } = usePaginaLocal(notas);

  return (
    <Card className="min-h-0">
      <CardContent className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar por número..."
              className="pl-8"
              value={busca}
              onChange={(e) => onBuscaChange(e.target.value)}
            />
          </div>
          <Select value={tipo} onValueChange={(v) => onTipoChange(v as NotaTipoFiltro)}>
            <SelectTrigger className="w-40 max-sm:flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="vendas">Vendas</SelectItem>
              <SelectItem value="comodato">Comodato</SelectItem>
            </SelectContent>
          </Select>
          <FiltroAno anos={anos} valor={ano} onChange={onAnoChange} />
        </div>

        {notas.length > 0 && (
          <CartoesPorAno
            itens={itens}
            data={(n) => n.dtEmissao}
            resumo={resumo}
            chave={(n) => n.id}
            aoAbrir={(n) => onSelecionar(n.id)}
          >
            {(n) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <LinkNota numero={n.numero} serie={n.serie} onAbrir={() => onSelecionar(n.id)} />
                    {n.comodato ? <Badge variant="secondary">Comodato</Badge> : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {dataBr(n.dtEmissao)}
                    {n.vendedor ? ` · ${n.vendedor.nomeReduzido || n.vendedor.nome}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-sm font-semibold tabular-nums">{moeda(n.vlrBruto)}</span>
                  <SegundaViaNota notaId={n.id} numero={n.numero} temXml={n.temXml} />
                </div>
              </div>
            )}
          </CartoesPorAno>
        )}
        {notas.length === 0 ? (
          <p className="text-sm text-muted-foreground">{mensagemVazio}</p>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border max-md:hidden [&>[data-slot=table-container]]:overflow-visible">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <SortableTableHead
                    label="Nota"
                    active={sortBy === "numero"}
                    order={sortOrder}
                    onClick={() => onToggleSort("numero")}
                  />
                  <SortableTableHead
                    label="Emissão"
                    active={sortBy === "dtEmissao"}
                    order={sortOrder}
                    onClick={() => onToggleSort("dtEmissao")}
                  />
                  <SortableTableHead
                    label="Vendedor"
                    active={sortBy === "vendedor"}
                    order={sortOrder}
                    onClick={() => onToggleSort("vendedor")}
                  />
                  <SortableTableHead
                    label="Vlr. bruto"
                    className="text-right"
                    active={sortBy === "vlrBruto"}
                    order={sortOrder}
                    onClick={() => onToggleSort("vlrBruto")}
                  />
                  <SortableTableHead
                    label="Comodato"
                    active={sortBy === "comodato"}
                    order={sortOrder}
                    onClick={() => onToggleSort("comodato")}
                  />
                  <TableHead className="w-20 text-right">2ª via</TableHead>
                </TableRow>
              </TableHeader>
              <CorpoPorAno
                itens={itens}
                data={(n) => n.dtEmissao}
                colunas={6}
                resumo={resumo}
                chave={(n) => n.id}
              >
                {(n) => (
                  <TableRow
                    className="cursor-pointer"
                    onClick={() => onSelecionar(n.id)}
                  >
                    <TableCell>
                      <LinkNota
                        numero={n.numero}
                        serie={n.serie}
                        onAbrir={() => onSelecionar(n.id)}
                      />
                    </TableCell>
                    <TableCell>{dataBr(n.dtEmissao)}</TableCell>
                    <TableCell className="text-xs">
                      {n.vendedor ? n.vendedor.nomeReduzido || n.vendedor.nome : "—"}
                    </TableCell>
                    <TableCell className="text-right">{moeda(n.vlrBruto)}</TableCell>
                    <TableCell>{n.comodato ? "Sim" : "Não"}</TableCell>
                    <TableCell className="text-right">
                      <SegundaViaNota notaId={n.id} numero={n.numero} temXml={n.temXml} />
                    </TableCell>
                  </TableRow>
                )}
              </CorpoPorAno>
            </Table>
          </div>
        )}
        {notas.length > 0 && <Paginacao {...paginacao} />}
      </CardContent>
    </Card>
  );
}

/**
 * Aba "Devoluções": as notas que voltaram do cliente (SF1 com `tipo = 'D'`).
 *
 * Tabela própria, e não a `TabelaNotas`: não tem vendedor nem 2ª via — o
 * documento foi emitido pelo cliente, e a plataforma não o reimprime. Em
 * compensação mostra o que voltou, que é a pergunta seguinte a "devolveu".
 */
function TabelaDevolucoes({
  devolucoes,
  busca,
  onBuscaChange,
  sortBy,
  sortOrder,
  onToggleSort,
  onSelecionar,
  anos,
  ano,
  onAnoChange,
}: {
  /** Já filtradas, ordenadas e agrupadas por ano de emissão. */
  devolucoes: DevolucaoRow[];
  busca: string;
  onBuscaChange: (v: string) => void;
  sortBy: string;
  sortOrder: SortOrder;
  onToggleSort: (key: string) => void;
  onSelecionar: (id: string) => void;
  anos: string[];
  ano: string;
  onAnoChange: (ano: string) => void;
}) {
  const resumo = useMemo(
    () =>
      resumoPorAno(
        devolucoes,
        (d) => d.dtEmissao,
        { singular: "devolução", plural: "devoluções" },
        (d) => d.vlrBruto,
      ),
    [devolucoes],
  );
  const { itens, paginacao } = usePaginaLocal(devolucoes);

  return (
    <Card className="min-h-0">
      <CardContent className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar por número..."
              className="pl-8"
              value={busca}
              onChange={(e) => onBuscaChange(e.target.value)}
            />
          </div>
          <FiltroAno anos={anos} valor={ano} onChange={onAnoChange} />
        </div>

        {devolucoes.length > 0 && (
          <CartoesPorAno
            itens={itens}
            data={(d) => d.dtEmissao}
            resumo={resumo}
            chave={(d) => d.id}
            aoAbrir={(d) => onSelecionar(d.id)}
          >
            {(d) => (
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <LinkNota numero={d.numero} serie={d.serie} onAbrir={() => onSelecionar(d.id)} />
                    <p className="text-xs text-muted-foreground">{dataBr(d.dtEmissao)}</p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{moeda(d.vlrBruto)}</span>
                </div>
                {d.itens.length > 0 && (
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {d.itens.map((it) => (
                      <li key={it.id}>
                        {it.quantidade.toLocaleString("pt-BR")}
                        {it.produto?.unidade ? ` ${it.produto.unidade}` : ""}
                        {" · "}
                        {it.produto?.descricao ?? "Produto não identificado"}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CartoesPorAno>
        )}
        {devolucoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma devolução deste cliente.
          </p>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border max-md:hidden [&>[data-slot=table-container]]:overflow-visible">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <SortableTableHead
                    label="Nota"
                    active={sortBy === "numero"}
                    order={sortOrder}
                    onClick={() => onToggleSort("numero")}
                  />
                  <SortableTableHead
                    label="Emissão"
                    active={sortBy === "dtEmissao"}
                    order={sortOrder}
                    onClick={() => onToggleSort("dtEmissao")}
                  />
                  <TableHead>Itens devolvidos</TableHead>
                  <SortableTableHead
                    label="Vlr. bruto"
                    className="text-right"
                    active={sortBy === "vlrBruto"}
                    order={sortOrder}
                    onClick={() => onToggleSort("vlrBruto")}
                  />
                </TableRow>
              </TableHeader>
              <CorpoPorAno
                itens={itens}
                data={(d) => d.dtEmissao}
                colunas={4}
                resumo={resumo}
                chave={(d) => d.id}
              >
                {(d) => (
                  <TableRow
                    className="cursor-pointer"
                    onClick={() => onSelecionar(d.id)}
                  >
                    <TableCell className="align-top">
                      <LinkNota
                        numero={d.numero}
                        serie={d.serie}
                        onAbrir={() => onSelecionar(d.id)}
                      />
                    </TableCell>
                    <TableCell className="align-top">{dataBr(d.dtEmissao)}</TableCell>
                    <TableCell className="text-xs">
                      {d.itens.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <ul className="space-y-0.5">
                          {d.itens.map((it) => (
                            <li key={it.id}>
                              {it.quantidade.toLocaleString("pt-BR")}
                              {it.produto?.unidade ? ` ${it.produto.unidade}` : ""}
                              {" · "}
                              {it.produto?.descricao ?? "Produto não identificado"}
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                    <TableCell className="align-top text-right">{moeda(d.vlrBruto)}</TableCell>
                  </TableRow>
                )}
              </CorpoPorAno>
            </Table>
          </div>
        )}
        {devolucoes.length > 0 && <Paginacao {...paginacao} />}
      </CardContent>
    </Card>
  );
}

// Posição de Cliente: agrupa cliente + notas de saída + remessas de comodato
// + devoluções + títulos a receber + mix de produtos comprados. Cada aba tem seu próprio
// filtro e barra de rolagem; o detalhe de nota/título abre numa cortina
// lateral (não navega pra outra página), pra não perder a busca/scroll de
// quem está consultando.
export function PosicaoClienteConteudo({
  clienteId,
  mostrarVoltar = true,
  compacto = false,
  preencherAltura = false,
  aoAbrirConversa,
}: {
  clienteId: string;
  /** No painel do atendimento não há para onde voltar — a lista fica ao lado. */
  mostrarVoltar?: boolean;
  /** Usa duas colunas nos blocos que ficam encaixados na lateral da conversa. */
  compacto?: boolean;
  /**
   * Ocupa a altura do contêiner (a cortina) sem passar dela: dados e totais
   * ficam fixos e a listagem da aba rola por dentro — sem barra na cortina.
   */
  preencherAltura?: boolean;
  /**
   * O "Abrir" dos contatos de WhatsApp. Sem ele (a Posição de Cliente), abre a
   * janela de atendimento por cima da tela — a posição continua aberta atrás.
   * A tela de Atendimento passa o dela, que troca a conversa ao lado.
   */
  aoAbrirConversa?: (conversaId: string) => void;
}) {
  const id = clienteId;
  // O cadastro só para leitura, em cortina por cima da posição (04/12/2026):
  // de telas como Oportunidades da Carteira se chega à posição, nunca direto
  // à edição do cliente.
  const [verCadastro, setVerCadastro] = useState(false);
  const router = useRouter();
  // Aba E-mails: quem só monta orçamento abre a Posição sem ter a rotina. O
  // aviso de devolução do sino chega com ?aba=emails.
  const podeVerPosicao = useAuthStore((s) => s.hasPermission)("posicao-cliente", "visualizar");
  // Concorrência e contatos vazios se editam daqui, sem aprovação (2026-12-09).
  const podeEditarCliente = useAuthStore((s) => s.hasPermission)("clientes", "editar");
  // Concorrência e contatos vazios: quem vê a Posição grava, sem precisar
  // editar o cliente (decisão do usuário, 2026-12-10).
  const podeComplementar = podeVerPosicao || podeEditarCliente;
  const [concorrenciaAberta, setConcorrenciaAberta] = useState(false);
  const [contatosAbertos, setContatosAbertos] = useState(false);
  // Liberação de desconto: só quem aprova orçamento vê a aba, e o aviso do
  // sino chega com ?aba=liberacoes.
  const podeLiberarDesconto = useAuthStore((s) => s.hasPermission)("orcamentos", "aprovar");
  const abaPedida = useSearchParams().get("aba");
  const liberacoesPendentes = useLiberacoesPendentes(id, podeLiberarDesconto);
  const abrirAtendimento = useAtendimentoJanelaStore((s) => s.abrir);

  const [notaSearch, setNotaSearch] = useState("");
  const [notaTipo, setNotaTipo] = useState<NotaTipoFiltro>("todas");
  const [devolucaoSearch, setDevolucaoSearch] = useState("");
  const [tituloSearch, setTituloSearch] = useState("");
  const [tituloSituacao, setTituloSituacao] = useState<TituloSituacaoFiltro>("todos");
  const [mixSearch, setMixSearch] = useState("");
  const [mixSituacao, setMixSituacao] = useState<"todos" | "ativos" | "inativos">("todos");
  // Larguras arrastáveis da tabela do Mix, lembradas no navegador (16/11/2026).
  const colunasMix = useLargurasColunas("posicao-cliente:mix:larguras", {
    codigo: 110,
    produto: 360,
    preco: 130,
    desconto: 120,
    tabela: 130,
    compra: 120,
    situacao: 100,
  });
  // Ano de cada aba datada: emissão nas notas e devoluções, vencimento nos
  // títulos (é a data que a tabela mostra e a que importa na cobrança).
  const [notaAno, setNotaAno] = useState(TODOS_OS_ANOS);
  const [devolucaoAno, setDevolucaoAno] = useState(TODOS_OS_ANOS);
  const [tituloAno, setTituloAno] = useState(TODOS_OS_ANOS);

  const [notaSelecionadaId, setNotaSelecionadaId] = useState<string | null>(null);
  const [devolucaoSelecionadaId, setDevolucaoSelecionadaId] = useState<string | null>(null);
  const [tituloSelecionadoId, setTituloSelecionadoId] = useState<string | null>(null);
  const [produtoSelecionadoId, setProdutoSelecionadoId] = useState<string | null>(null);

  // Ordenação padrão de cada aba replica a ordem que já vinha do back-end
  // (mais recente/maior valor primeiro) até o usuário clicar num cabeçalho.
  // Notas: pela nota, mais recente primeiro — o pedido do usuário ao juntar
  // venda e comodato na mesma aba.
  const [notaSortBy, setNotaSortBy] = useState("numero");
  const [notaSortOrder, setNotaSortOrder] = useState<SortOrder>("desc");
  const [devolucaoSortBy, setDevolucaoSortBy] = useState("dtEmissao");
  const [devolucaoSortOrder, setDevolucaoSortOrder] = useState<SortOrder>("desc");
  const [tituloSortBy, setTituloSortBy] = useState("vencimento");
  const [tituloSortOrder, setTituloSortOrder] = useState<SortOrder>("desc");
  const [mixSortBy, setMixSortBy] = useState("ultimaCompra");
  const [mixSortOrder, setMixSortOrder] = useState<SortOrder>("desc");

  const toggleSort = (
    key: string,
    sortBy: string,
    setSortBy: (k: string) => void,
    setSortOrder: (fn: (o: SortOrder) => SortOrder) => void,
  ) => {
    if (sortBy !== key) {
      setSortBy(key);
      setSortOrder(() => "asc");
    } else {
      setSortOrder((o) => (o === "asc" ? "desc" : "asc"));
    }
  };

  const { data: posicao, isLoading, isError } = useQuery({
    queryKey: ["clientes", id, "posicao"],
    queryFn: () => apiFetch<PosicaoCliente>(`/clientes/${id}/posicao`),
  });

  // Aba de Sugestão: mesma leitura que a listagem de Sugestão de Compra usa
  // na ação "Visualizar" — o que já está gravado, sem recalcular nada aqui.
  const {
    data: sugestaoCalculada,
    isLoading: sugestaoLoading,
    isError: sugestaoError,
  } = useQuery({
    queryKey: ["sugestao-compra", "calculada", id],
    queryFn: () => apiFetch<SugestaoCompraCalculada>(`/sugestao-compra/cliente/${id}/calculada`),
  });
  // "Calcular agora" na aba (20/11/2026): todo mundo que acessa a Posição pode
  // calcular a sugestão de um cliente da própria carteira.
  const queryClientSugestao = useQueryClient();
  const calcularSugestao = useMutation({
    mutationFn: () =>
      apiFetch<{ sugestoesGravadas: number; aviso?: string | null }>(
        `/sugestao-compra/cliente/${id}/gerar`,
        { method: "POST", body: {} },
      ),
    onSuccess: (r) => {
      void queryClientSugestao.invalidateQueries({ queryKey: ["sugestao-compra", "calculada", id] });
      if (r.aviso) toast.info(r.aviso);
      else if (r.sugestoesGravadas === 0) toast.info("O cálculo não encontrou produto para sugerir.");
      else toast.success(`${r.sugestoesGravadas} sugestão(ões) calculada(s)`);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível calcular a sugestão"),
  });

  // Cobrança por e-mail: os vencidos do cliente, com boletos e DANFEs, para o
  // e-mail do cadastro. Entra no histórico de atendimento.
  const { enviar: enviarEmail, enviando: enviandoCobranca } = useEnvioPorEmail();
  const { enviar: enviarSms, enviando: enviandoCobrancaSms } = useEnvioPorSms();
  const smsCobranca = useSmsDisponivel()?.cobranca ?? false;
  const emailCobranca = useEmailDisponivel()?.cobranca ?? false;

  const notas = useMemo(() => posicao?.notas ?? [], [posicao]);
  const comodatos = useMemo(() => posicao?.comodatos ?? [], [posicao]);
  const titulos = useMemo(() => posicao?.titulos ?? [], [posicao]);
  const mix = useMemo(() => posicao?.mix ?? [], [posicao]);
  const equipamentos = useMemo(() => posicao?.equipamentos ?? [], [posicao]);
  // Contador da aba: quantos equipamentos diferentes ainda estão no cliente
  // (saldo > 0), não o número de linhas — a lista mostra também o que já
  // voltou. Decisão do usuário, 2026-12-09.
  const equipamentosNoCliente = useMemo(
    () => equipamentos.filter((e) => e.saldo > 0).length,
    [equipamentos],
  );
  const devolucoes = useMemo(() => posicao?.devolucoes ?? [], [posicao]);

  const titulosFiltrados = useMemo(() => {
    const termo = tituloSearch.trim().toLowerCase();
    return filtrarPorAno(titulos, (t) => t.vencimento, tituloAno).filter((t) => {
      if (tituloSituacao !== "todos" && t.status !== tituloSituacao) return false;
      if (
        termo &&
        !`${t.prefixo ?? ""} ${t.numero} ${t.parcela ?? ""}`.toLowerCase().includes(termo)
      )
        return false;
      return true;
    });
  }, [titulos, tituloSituacao, tituloSearch, tituloAno]);

  const mixFiltrado = useMemo(() => {
    const termo = mixSearch.trim().toLowerCase();
    return mix.filter(
      (m) =>
        (mixSituacao === "todos" || m.ativo === (mixSituacao === "ativos")) &&
        (!termo ||
          m.codigoErp.toLowerCase().includes(termo) ||
          m.descricao.toLowerCase().includes(termo)),
    );
  }, [mix, mixSearch, mixSituacao]);

  // O back-end manda venda e remessa separadas (o resumo de compra é só da
  // venda); a aba as junta. Os dois conjuntos são disjuntos pelo `comodato`,
  // mas o Map garante que uma nota nunca apareça duas vezes.
  const notasEComodatos = useMemo(
    () => [...new Map([...notas, ...comodatos].map((n) => [n.id, n])).values()],
    [notas, comodatos],
  );

  const anosNotas = useMemo(
    () => anosDisponiveis(notasEComodatos, (n) => n.dtEmissao),
    [notasEComodatos],
  );
  const anosDevolucoes = useMemo(
    () => anosDisponiveis(devolucoes, (d) => d.dtEmissao),
    [devolucoes],
  );
  const anosTitulos = useMemo(() => anosDisponiveis(titulos, (t) => t.vencimento), [titulos]);

  // Agrupadas por ano: a ordem escolhida vale dentro de cada ano.
  const notasOrdenadas = useMemo(
    () =>
      agruparPorAno(
        ordenarNotas(
          filtrarPorAno(filtrarNotas(notasEComodatos, notaSearch, notaTipo), (n) => n.dtEmissao, notaAno),
          notaSortBy,
          notaSortOrder,
        ),
        (n) => n.dtEmissao,
        notaSortBy === "dtEmissao" && notaSortOrder === "asc",
      ),
    [notasEComodatos, notaSearch, notaTipo, notaAno, notaSortBy, notaSortOrder],
  );

  const devolucoesOrdenadas = useMemo(() => {
    const termo = devolucaoSearch.trim().toLowerCase();
    const doAno = filtrarPorAno(devolucoes, (d) => d.dtEmissao, devolucaoAno);
    const filtradas = termo
      ? doAno.filter((d) =>
          `${d.numero} ${d.serie ?? ""}`.toLowerCase().includes(termo),
        )
      : doAno;
    const valor = (d: DevolucaoRow): string | number | null => {
      switch (devolucaoSortBy) {
        case "numero":
          return d.numero;
        case "dtEmissao":
          return d.dtEmissao;
        case "vlrBruto":
          return d.vlrBruto;
        default:
          return null;
      }
    };
    const ordenadas = [...filtradas].sort((a, b) =>
      compareValores(valor(a), valor(b)),
    );
    return agruparPorAno(
      devolucaoSortOrder === "desc" ? ordenadas.reverse() : ordenadas,
      (d) => d.dtEmissao,
      devolucaoSortBy === "dtEmissao" && devolucaoSortOrder === "asc",
    );
  }, [devolucoes, devolucaoSearch, devolucaoAno, devolucaoSortBy, devolucaoSortOrder]);

  const titulosOrdenados = useMemo(() => {
    const valor = (t: TituloRow): string | number | null => {
      switch (tituloSortBy) {
        case "numero":
          return t.numero;
        case "vencimento":
          return t.vencimento;
        case "valor":
          return t.valor;
        case "saldo":
          return t.saldo;
        case "status":
          return STATUS_ORDEM[t.status];
        case "dtBaixa":
          return t.dtBaixa;
        default:
          return null;
      }
    };
    const ordenados = [...titulosFiltrados].sort((a, b) => compareValores(valor(a), valor(b)));
    return agruparPorAno(
      tituloSortOrder === "desc" ? ordenados.reverse() : ordenados,
      (t) => t.vencimento,
      tituloSortBy === "vencimento" && tituloSortOrder === "asc",
    );
  }, [titulosFiltrados, tituloSortBy, tituloSortOrder]);
  const resumoTitulos = useMemo(
    () =>
      resumoPorAno(
        titulosOrdenados,
        (t) => t.vencimento,
        { singular: "título", plural: "títulos" },
        (t) => t.valor,
      ),
    [titulosOrdenados],
  );
  const titulosPagina = usePaginaLocal(titulosOrdenados);

  const mixOrdenado = useMemo(() => {
    const valor = (m: MixRow): string | number | null => {
      switch (mixSortBy) {
        case "codigoErp":
          return m.codigoErp;
        case "descricao":
          return m.descricao;
        case "ultimoPrecoUnitario":
          return m.ultimoPrecoUnitario;
        case "ultimoDesconto":
          return m.ultimoDesconto;
        case "precoTabela":
          return m.precoTabela;
        case "ultimaCompra":
          return m.ultimaCompra;
        case "ativo":
          return m.ativo ? 1 : 0;
        default:
          return null;
      }
    };
    const ordenado = [...mixFiltrado].sort((a, b) => compareValores(valor(a), valor(b)));
    return mixSortOrder === "desc" ? ordenado.reverse() : ordenado;
  }, [mixFiltrado, mixSortBy, mixSortOrder]);
  // O mix é por produto, sem data própria para agrupar: só pagina.
  const mixPagina = usePaginaLocal(mixOrdenado);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !posicao) {
    return <p className="text-sm text-muted-foreground">Cliente não encontrado.</p>;
  }

  const { cliente, resumo } = posicao;
  // Na cortina, cada aba é o que rola quando o conteúdo dela não encolhe
  // (Histórico, Sugestão); as listagens encolhem e rolam só a tabela.
  // Só no computador: no celular a cortina inteira rola e as listas crescem.
  const rolagemAba = preencherAltura ? "md:flex md:min-h-0 md:flex-col md:overflow-y-auto" : undefined;

  const dadosDoCliente = (
    <>
        <Card data-tour="posicao-cliente-detalhe-cadastro">
          <CardContent
            className={`grid grid-cols-2 gap-4 ${compacto ? "" : "sm:grid-cols-4"}`}
          >
            <Info label="Código ERP" value={cliente.codigoErp || "—"} />
            <Info label="Nome fantasia" value={cliente.nomeFantasia || "—"} />
            <Info label="CNPJ/CPF" value={cliente.cnpjCpf || "—"} />
            <Info
              label="Vendedor"
              value={cliente.vendedor ? cliente.vendedor.nomeReduzido || cliente.vendedor.nome : "—"}
            />
            <Info label="Tabela de preço" value={cliente.tabelaPreco?.descricao || "—"} />
            <Info
              label="Município/UF"
              value={[cliente.municipio, cliente.uf].filter(Boolean).join("/") || "—"}
            />
            <div className="space-y-1">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Concorrente
              </p>
              <div className="flex items-center gap-1">
                <p className="text-sm font-medium">
                  {cliente.atendidoConcorrente
                    ? (cliente.concorrente?.nome ?? "Sim, não informado")
                    : "Não"}
                </p>
                {podeComplementar && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Alterar concorrência"
                    onClick={() => setConcorrenciaAberta(true)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>
            <div className={compacto ? "col-span-2" : "col-span-2 sm:col-span-4"}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Contatos
                </p>
                {podeComplementar && temContatoVazio(cliente as unknown as Record<string, unknown> & { id: string }) && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setContatosAbertos(true)}>
                    <UserPlus className="size-4" /> Completar contatos
                  </Button>
                )}
              </div>
              <div className="overflow-hidden rounded-lg border">
                <div className="hidden grid-cols-[1.2fr_1fr_1fr_1.4fr_auto] gap-3 bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
                  <span>Nome</span>
                  <span>Tipo</span>
                  <span>Número</span>
                  <span>E-mail</span>
                  <span className="sr-only">Ação</span>
                </div>
                {posicao.whatsapp.length > 0 ? (
                  posicao.whatsapp.map((contato) => (
                    <div
                      key={contato.conversaId}
                      className="grid gap-1 border-t px-3 py-2 first:border-t-0 md:grid-cols-[1.2fr_1fr_1fr_1.4fr_auto] md:items-center md:gap-3"
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {contato.fotoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={assetUrl(contato.fotoUrl) ?? undefined}
                            alt=""
                            className="size-7 rounded-full object-cover"
                          />
                        ) : null}
                        {contato.nome || "—"}
                      </span>
                      <Badge variant="secondary" className="w-fit">
                        {TIPO_CONTATO_LABEL[contato.tipo]}
                      </Badge>
                      <span className="text-sm">{telefoneBr(contato.telefone)}</span>
                      <span className="break-all text-sm text-muted-foreground">
                        {contato.email || "—"}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="w-fit gap-1.5"
                        onClick={() =>
                          aoAbrirConversa
                            ? aoAbrirConversa(contato.conversaId)
                            : abrirAtendimento({
                                id: cliente.id,
                                nome: cliente.razaoSocial,
                                conversaId: contato.conversaId,
                              })
                        }
                      >
                        <MessageCircle className="size-4" />
                        Abrir
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="px-3 py-3 text-sm text-muted-foreground">
                    Nenhum WhatsApp vinculado.
                  </p>
                )}
              </div>
              {(cliente.contato || cliente.telefone || cliente.email) && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Cadastro legado: {[cliente.contato, cliente.telefone, cliente.email]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
            {podeComplementar && (
              <>
                <ConcorrenciaDialog
                  cliente={cliente as unknown as Record<string, unknown> & { id: string }}
                  concorrenteAtual={cliente.concorrente}
                  aberto={concorrenciaAberta}
                  onAbertoChange={setConcorrenciaAberta}
                />
                <CompletarContatosDialog
                  cliente={cliente as unknown as Record<string, unknown> & { id: string }}
                  aberto={contatosAbertos}
                  onAbertoChange={setContatosAbertos}
                />
              </>
            )}
            <Info label="Primeira compra" value={dataBr(cliente.primeiraCompra)} />
            <Info label="Última compra" value={dataBr(cliente.ultimaCompra)} />
          </CardContent>
        </Card>

        <div
          className={`grid grid-cols-2 gap-2 md:gap-4 ${compacto ? "" : "lg:grid-cols-4"}`}
          data-tour="posicao-cliente-detalhe-resumo"
        >
          <Metrica label="Notas fiscais" value={resumo.totalNotas.toLocaleString("pt-BR")} />
          <Metrica label="Total comprado" value={moeda(resumo.totalComprado)} />
          <Metrica label="Títulos em aberto" value={moeda(resumo.totalTitulosAberto)} />
          <Metrica label="Títulos vencidos" value={moeda(resumo.totalTitulosVencido)} />
          {/* Só aparece quando há devolução: um "R$ 0,00" fixo ocuparia uma
              célula da grade em todo cliente para dizer que nada aconteceu. */}
          {resumo.totalDevolucoes > 0 && (
            <Metrica label="Total devolvido" value={moeda(resumo.totalDevolvido)} />
          )}
        </div>
    </>
  );

  return (
    <div
      className={
        preencherAltura
          ? "flex flex-col gap-4 max-md:shrink-0 md:min-h-0 md:flex-1"
          : "space-y-4"
      }
    >
      <div
        className="flex min-w-0 items-center gap-3"
        data-tour="posicao-cliente-detalhe-cabecalho"
      >
        {mostrarVoltar ? (
          <Button aria-label="Voltar" variant="ghost" size="icon" onClick={() => router.push(LIST_ROUTE)}>
            <ArrowLeft className="size-4" />
          </Button>
        ) : null}
        <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight">
          {cliente.razaoSocial}
        </h1>
        <StatusDot active={cliente.ativo} />
        {!cliente.ativo && <Badge variant="destructive">Inativo</Badge>}
        <Button
          variant="outline"
          className="ml-auto shrink-0"
          onClick={() => setVerCadastro(true)}
        >
          <Eye className="size-4" />
          <span className="max-sm:sr-only">Visualizar cliente</span>
        </Button>
      </div>
      <ClienteSheet
        id={verCadastro ? id : null}
        modo="visualizar"
        onOpenChange={(aberto) => !aberto && setVerCadastro(false)}
      />


      <Tabs
        defaultValue={
          podeLiberarDesconto && abaPedida === "liberacoes"
            ? "liberacoes"
            : podeVerPosicao && abaPedida === "emails"
              ? "emails"
              : "dados"
        }
        data-tour="posicao-cliente-detalhe-conteudo"
        className={preencherAltura ? "md:min-h-[280px] md:flex-1" : undefined}
      >
        <div
          className="-mx-1 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          data-tour="posicao-cliente-detalhe-abas"
        >
          <TabsList>
            {/* Cadastro e totais numa aba própria, a primeira (17/11/2026): as
                listas ganham a tela — antes ficavam acima das abas no
                computador, e só o celular tinha a aba. */}
            <TabsTrigger value="dados">Dados</TabsTrigger>
            <TabsTrigger value="notas">Notas fiscais ({notasEComodatos.length})</TabsTrigger>
            <TabsTrigger value="devolucoes">Devoluções ({devolucoes.length})</TabsTrigger>
            <TabsTrigger value="titulos">Títulos a receber ({titulos.length})</TabsTrigger>
            <TabsTrigger value="equipamentos">
              {/* O aviso da lista também aqui, para quem já está dentro da posição. */}
              {equipamentos.some((e) => e.semConsumo) && (
                <Wrench
                  className="size-3.5 text-amber-600 dark:text-amber-400"
                  aria-label="Equipamento sem consumo de aplicáveis em 30 dias"
                />
              )}
              Equipamentos ({equipamentosNoCliente})
            </TabsTrigger>
            <TabsTrigger value="mix">Mix de produtos ({mix.length})</TabsTrigger>
            <TabsTrigger value="sugestao">Sugestão ({sugestaoCalculada?.itens.length ?? 0})</TabsTrigger>
            <TabsTrigger value="historico">Histórico de atendimento</TabsTrigger>
            {podeVerPosicao && <TabsTrigger value="emails">E-mails</TabsTrigger>}
            <TabsTrigger value="mapa">Mapa</TabsTrigger>
            {podeLiberarDesconto && (
              <TabsTrigger value="liberacoes">
                Liberação de desconto ({liberacoesPendentes.data?.length ?? 0})
              </TabsTrigger>
            )}
          </TabsList>
        </div>

        <TabsContent
          value="dados"
          className={rolagemAba ? `space-y-4 ${rolagemAba} md:gap-4` : "space-y-4"}
        >
          {dadosDoCliente}
        </TabsContent>

        <TabsContent value="notas" className={rolagemAba}>
          <TabelaNotas
            notas={notasOrdenadas}
            busca={notaSearch}
            onBuscaChange={setNotaSearch}
            tipo={notaTipo}
            onTipoChange={setNotaTipo}
            sortBy={notaSortBy}
            sortOrder={notaSortOrder}
            onToggleSort={(k) => toggleSort(k, notaSortBy, setNotaSortBy, setNotaSortOrder)}
            onSelecionar={setNotaSelecionadaId}
            mensagemVazio="Nenhuma nota encontrada."
            anos={anosNotas}
            ano={notaAno}
            onAnoChange={setNotaAno}
          />
        </TabsContent>

        <TabsContent value="devolucoes" className={rolagemAba}>
          <TabelaDevolucoes
            devolucoes={devolucoesOrdenadas}
            busca={devolucaoSearch}
            onBuscaChange={setDevolucaoSearch}
            sortBy={devolucaoSortBy}
            sortOrder={devolucaoSortOrder}
            onToggleSort={(k) =>
              toggleSort(k, devolucaoSortBy, setDevolucaoSortBy, setDevolucaoSortOrder)
            }
            onSelecionar={setDevolucaoSelecionadaId}
            anos={anosDevolucoes}
            ano={devolucaoAno}
            onAnoChange={setDevolucaoAno}
          />
        </TabsContent>

        <TabsContent value="titulos" className={rolagemAba}>
          <Card className="min-h-0">
            <CardContent className="flex min-h-0 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:max-w-xs">
                  <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por número..."
                    className="pl-8"
                    value={tituloSearch}
                    onChange={(e) => setTituloSearch(e.target.value)}
                  />
                </div>
                <Select
                  value={tituloSituacao}
                  onValueChange={(v) => setTituloSituacao(v as TituloSituacaoFiltro)}
                >
                  <SelectTrigger className="w-40 max-sm:flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    <SelectItem value="aberto">Em aberto</SelectItem>
                    <SelectItem value="vencido">Vencidos</SelectItem>
                    <SelectItem value="baixado">Baixados</SelectItem>
                  </SelectContent>
                </Select>
                <FiltroAno anos={anosTitulos} valor={tituloAno} onChange={setTituloAno} />
                {emailCobranca && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto gap-1.5"
                  disabled={enviandoCobranca || !titulos.some((t) => t.status === "vencido")}
                  title={
                    titulos.some((t) => t.status === "vencido")
                      ? "Envia os títulos vencidos, com boletos atualizados e DANFEs, para o e-mail do cadastro do cliente"
                      : "Este cliente não tem títulos vencidos"
                  }
                  onClick={() =>
                    void enviarEmail(
                      `/documentos-email/cobranca/${id}`,
                      undefined,
                      `Enviar a cobrança dos ${titulos.filter((t) => t.status === "vencido").length} título(s) vencido(s), com boletos atualizados e DANFEs, por e-mail?`,
                    )
                  }
                >
                  {enviandoCobranca ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
                  Enviar cobrança por e-mail
                </Button>
                )}
                {smsCobranca && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={enviandoCobrancaSms || !titulos.some((t) => t.status === "vencido")}
                  title="Envia a quantidade e o total dos títulos vencidos para o celular do cadastro do cliente"
                  onClick={() =>
                    void enviarSms(
                      `/sms/cobranca/${id}`,
                      undefined,
                      `Enviar por SMS a cobrança dos ${titulos.filter((t) => t.status === "vencido").length} título(s) vencido(s)?`,
                    )
                  }
                >
                  {enviandoCobrancaSms ? <Loader2 className="size-4 animate-spin" /> : <MessageSquareText className="size-4" />}
                  Cobrança por SMS
                </Button>
                )}
              </div>

              {titulosOrdenados.length > 0 && (
                <CartoesPorAno
                  itens={titulosPagina.itens}
                  data={(t) => t.vencimento}
                  resumo={resumoTitulos}
                  chave={(t) => t.id}
                  aoAbrir={(t) => setTituloSelecionadoId(t.id)}
                >
                  {(t) => (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-medium">
                            {t.prefixo && `${t.prefixo}-`}
                            {t.numero}
                            {t.parcela && `/${t.parcela}`}
                          </span>
                          <TituloStatusBadge status={t.status} />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Vence {dataBr(t.vencimento)}
                          {t.vencimentoEfetivo && t.vencimentoEfetivo !== t.vencimento
                            ? ` (dia útil ${dataBr(t.vencimentoEfetivo)})`
                            : ""}
                        </p>
                        {t.dtBaixa ? (
                          <p className="text-xs text-muted-foreground">Baixa {dataBr(t.dtBaixa)}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="text-sm font-semibold tabular-nums">{moeda(t.valor)}</span>
                        {t.saldo !== t.valor ? (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            saldo {moeda(t.saldo)}
                          </span>
                        ) : null}
                        <SegundaViaTitulo
                          tituloId={t.id}
                          numero={t.numero}
                          temBoleto={t.temBoleto}
                          status={t.status}
                        />
                      </div>
                    </div>
                  )}
                </CartoesPorAno>
              )}
              {titulosOrdenados.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum título encontrado.</p>
              ) : (
                <div className="min-h-0 flex-1 overflow-auto rounded-lg border max-md:hidden [&>[data-slot=table-container]]:overflow-visible">
                  <Table>
                    <TableHeader className="sticky top-0 z-10 bg-card">
                      <TableRow>
                        <SortableTableHead
                          label="Título"
                          active={tituloSortBy === "numero"}
                          order={tituloSortOrder}
                          onClick={() =>
                            toggleSort("numero", tituloSortBy, setTituloSortBy, setTituloSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Vencimento"
                          active={tituloSortBy === "vencimento"}
                          order={tituloSortOrder}
                          onClick={() =>
                            toggleSort("vencimento", tituloSortBy, setTituloSortBy, setTituloSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Valor"
                          className="text-right"
                          active={tituloSortBy === "valor"}
                          order={tituloSortOrder}
                          onClick={() =>
                            toggleSort("valor", tituloSortBy, setTituloSortBy, setTituloSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Saldo"
                          className="text-right"
                          active={tituloSortBy === "saldo"}
                          order={tituloSortOrder}
                          onClick={() =>
                            toggleSort("saldo", tituloSortBy, setTituloSortBy, setTituloSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Status"
                          active={tituloSortBy === "status"}
                          order={tituloSortOrder}
                          onClick={() =>
                            toggleSort("status", tituloSortBy, setTituloSortBy, setTituloSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Data de baixa"
                          active={tituloSortBy === "dtBaixa"}
                          order={tituloSortOrder}
                          onClick={() =>
                            toggleSort("dtBaixa", tituloSortBy, setTituloSortBy, setTituloSortOrder)
                          }
                        />
                        <TableHead className="w-16 text-right">Boleto</TableHead>
                      </TableRow>
                    </TableHeader>
                    <CorpoPorAno
                      itens={titulosPagina.itens}
                      data={(t) => t.vencimento}
                      colunas={7}
                      resumo={resumoTitulos}
                      chave={(t) => t.id}
                    >
                      {(t) => (
                        <TableRow
                          className="cursor-pointer"
                          onClick={() => setTituloSelecionadoId(t.id)}
                        >
                          <TableCell className="font-mono font-medium">
                            {t.prefixo && `${t.prefixo}-`}
                            {t.numero}
                            {t.parcela && `/${t.parcela}`}
                          </TableCell>
                          <TableCell>{dataBr(t.vencimento)}{t.vencimentoEfetivo && t.vencimentoEfetivo !== t.vencimento && <p className="text-xs text-muted-foreground">Dia útil: {dataBr(t.vencimentoEfetivo)}</p>}</TableCell>
                          <TableCell className="text-right">{moeda(t.valor)}</TableCell>
                          <TableCell className="text-right">{moeda(t.saldo)}</TableCell>
                          <TableCell>
                            <TituloStatusBadge status={t.status} />
                          </TableCell>
                          <TableCell>{dataBr(t.dtBaixa)}</TableCell>
                          <TableCell className="text-right">
                            <SegundaViaTitulo
                              tituloId={t.id}
                              numero={t.numero}
                              temBoleto={t.temBoleto}
                              status={t.status}
                            />
                          </TableCell>
                        </TableRow>
                      )}
                    </CorpoPorAno>
                  </Table>
                </div>
              )}
              {titulosOrdenados.length > 0 && <Paginacao {...titulosPagina.paginacao} />}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="historico" className={rolagemAba}>
          <HistoricoAtendimento clienteId={id} />
        </TabsContent>

        {podeVerPosicao && (
          <TabsContent value="emails" className={rolagemAba}>
            <PosicaoClienteEmails clienteId={id} />
          </TabsContent>
        )}

        <TabsContent value="mapa" className={rolagemAba}>
          <PosicaoClienteMapa cliente={cliente} />
        </TabsContent>

        {podeLiberarDesconto && (
          <TabsContent value="liberacoes" className={rolagemAba}>
            <LiberacoesDesconto clienteId={id} />
          </TabsContent>
        )}

        <TabsContent value="equipamentos" className={rolagemAba}>
          <TabelaEquipamentos
            clienteId={id}
            equipamentos={equipamentos}
            onAbrirNota={(tipo, notaId) =>
              tipo === "remessa" ? setNotaSelecionadaId(notaId) : setDevolucaoSelecionadaId(notaId)
            }
          />
        </TabsContent>

        <TabsContent value="mix" className={rolagemAba}>
          <Card className="min-h-0">
            <CardContent className="flex min-h-0 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:max-w-xs">
                <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar por código ou descrição..."
                  className="pl-8"
                  value={mixSearch}
                  onChange={(e) => setMixSearch(e.target.value)}
                />
              </div>
              <Select
                value={mixSituacao}
                onValueChange={(v) => setMixSituacao(v as typeof mixSituacao)}
              >
                <SelectTrigger className="w-40 max-sm:flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas as situações</SelectItem>
                  <SelectItem value="ativos">Só ativos</SelectItem>
                  <SelectItem value="inativos">Só inativos</SelectItem>
                </SelectContent>
              </Select>
              </div>

              {mixOrdenado.length > 0 && (
                <div className="min-h-0 flex-1 overflow-auto rounded-lg border md:hidden">
                  {mixPagina.itens.map((m) => (
                    <div
                      key={m.produtoId}
                      role="button"
                      tabIndex={0}
                      onClick={() => setProdutoSelecionadoId(m.produtoId)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setProdutoSelecionadoId(m.produtoId);
                        }
                      }}
                      className="cursor-pointer space-y-1 border-b px-3 py-3 last:border-b-0 active:bg-muted/60"
                    >
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 text-sm font-medium break-words">
                          {m.descricao}
                          {m.unidade && <span className="text-xs text-muted-foreground"> ({m.unidade})</span>}
                        </p>
                        <StatusDot active={m.ativo} />
                      </div>
                      <p className="font-mono text-xs text-muted-foreground">{m.codigoErp}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                        <span>Últ. preço {moeda(m.ultimoPrecoUnitario)}</span>
                        <span>Desc. {percentual(m.ultimoDesconto)}</span>
                        <span>Tabela {moeda(m.precoTabela)}</span>
                        <span>Últ. compra {dataBr(m.ultimaCompra)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {mixOrdenado.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p>
              ) : (
                <div className="min-h-0 flex-1 overflow-auto rounded-lg border max-md:hidden [&>[data-slot=table-container]]:overflow-visible">
                  <Table className="table-fixed [&_td]:overflow-hidden [&_td]:text-ellipsis [&_th]:overflow-hidden" style={colunasMix.estiloTabela}>
                    <TableHeader className="sticky top-0 z-10 bg-card">
                      <TableRow>
                        <SortableTableHead
                          label="Código"
                          style={{ width: colunasMix.larguras.codigo }}
                          alca={colunasMix.alca("codigo")}
                          active={mixSortBy === "codigoErp"}
                          order={mixSortOrder}
                          onClick={() => toggleSort("codigoErp", mixSortBy, setMixSortBy, setMixSortOrder)}
                        />
                        <SortableTableHead
                          label="Produto"
                          style={{ width: colunasMix.larguras.produto }}
                          alca={colunasMix.alca("produto")}
                          active={mixSortBy === "descricao"}
                          order={mixSortOrder}
                          onClick={() => toggleSort("descricao", mixSortBy, setMixSortBy, setMixSortOrder)}
                        />
                        <SortableTableHead
                          label="Últ. preço unit."
                          style={{ width: colunasMix.larguras.preco }}
                          alca={colunasMix.alca("preco")}
                          className="text-right"
                          active={mixSortBy === "ultimoPrecoUnitario"}
                          order={mixSortOrder}
                          onClick={() =>
                            toggleSort("ultimoPrecoUnitario", mixSortBy, setMixSortBy, setMixSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Últ. desconto"
                          style={{ width: colunasMix.larguras.desconto }}
                          alca={colunasMix.alca("desconto")}
                          className="text-right"
                          active={mixSortBy === "ultimoDesconto"}
                          order={mixSortOrder}
                          onClick={() =>
                            toggleSort("ultimoDesconto", mixSortBy, setMixSortBy, setMixSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Preço de tabela"
                          style={{ width: colunasMix.larguras.tabela }}
                          alca={colunasMix.alca("tabela")}
                          className="text-right"
                          active={mixSortBy === "precoTabela"}
                          order={mixSortOrder}
                          onClick={() =>
                            toggleSort("precoTabela", mixSortBy, setMixSortBy, setMixSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Última compra"
                          style={{ width: colunasMix.larguras.compra }}
                          alca={colunasMix.alca("compra")}
                          active={mixSortBy === "ultimaCompra"}
                          order={mixSortOrder}
                          onClick={() =>
                            toggleSort("ultimaCompra", mixSortBy, setMixSortBy, setMixSortOrder)
                          }
                        />
                        <SortableTableHead
                          label="Situação"
                          style={{ width: colunasMix.larguras.situacao }}
                          alca={colunasMix.alca("situacao")}
                          active={mixSortBy === "ativo"}
                          order={mixSortOrder}
                          onClick={() => toggleSort("ativo", mixSortBy, setMixSortBy, setMixSortOrder)}
                        />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {mixPagina.itens.map((m) => (
                        <TableRow
                          key={m.produtoId}
                          className="cursor-pointer"
                          onClick={() => setProdutoSelecionadoId(m.produtoId)}
                        >
                          <TableCell className="font-mono text-xs">{m.codigoErp}</TableCell>
                          {/* Quebra linha: descrição longa aparece inteira (16/11/2026). */}
                          <TableCell className="min-w-64 whitespace-normal break-words">
                            {m.descricao}
                            {m.unidade && <span className="text-xs text-muted-foreground"> ({m.unidade})</span>}
                          </TableCell>
                          <TableCell className="text-right">{moeda(m.ultimoPrecoUnitario)}</TableCell>
                          <TableCell className="text-right">{percentual(m.ultimoDesconto)}</TableCell>
                          <TableCell className="text-right">{moeda(m.precoTabela)}</TableCell>
                          <TableCell>{dataBr(m.ultimaCompra)}</TableCell>
                          <TableCell>
                            <StatusDot active={m.ativo} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {mixOrdenado.length > 0 && <Paginacao {...mixPagina.paginacao} />}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sugestao" className={rolagemAba}>
          <Card>
            <CardContent>
              <SugestaoCompraCalculadaTabela
                data={sugestaoCalculada}
                isLoading={sugestaoLoading}
                isError={sugestaoError}
                onCalcular={() => calcularSugestao.mutate()}
                calculando={calcularSugestao.isPending}
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <NotaSaidaSheet
        id={notaSelecionadaId}
        onOpenChange={(o) => !o && setNotaSelecionadaId(null)}
        onSelecionarProduto={setProdutoSelecionadoId}
      />
      <NotaEntradaSheet
        id={devolucaoSelecionadaId}
        onOpenChange={(o) => !o && setDevolucaoSelecionadaId(null)}
        onSelecionarProduto={setProdutoSelecionadoId}
      />
      <TituloReceberSheet
        id={tituloSelecionadoId}
        onOpenChange={(o) => !o && setTituloSelecionadoId(null)}
      />
      <ProdutoSheet
        id={produtoSelecionadoId}
        onOpenChange={(o) => !o && setProdutoSelecionadoId(null)}
      />
    </div>
  );
}
