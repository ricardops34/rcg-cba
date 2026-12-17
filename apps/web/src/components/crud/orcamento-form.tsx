"use client";

import { useEffect, useRef, useState } from "react";
import { useFieldArray, useForm, type FieldErrors } from "react-hook-form";
import { resolverZod } from "@/lib/resolver-zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  autorizacaoDescontoSituacao,
  calcularComissaoItem,
  orcamentoCreateSchema,
  orcamentoUpdateSchema,
  SITUACAO_INTEGRACAO_ROTULO,
  situacaoIntegracaoOrcamento,
  type Cliente,
  type CondicaoPagamento,
  type Oportunidade,
  type Lead,
  type LeadSugestao,
  type Orcamento,
  type OrcamentoConfig,
  type OrcamentoCreate,
  type OrcamentoUpdate,
  type PosicaoCliente,
  type PosicaoClienteMix,
  type RegraParaCalculo,
  type Produto,
  type SituacaoIntegracaoOrcamento,
  type StatusOrcamento,
  type SugestaoCompraCalculada,
  type SugestaoCompraCalculadaItem,
  numeroOrcamento,
} from "@plataforma/contracts";
import { useResourceMutations } from "@/hooks/use-resource";
import { apiDownload, apiFetch, ApiError } from "@/lib/api-client";
import {
  dataCivilBr,
  dataCivilParaInput as dateToInput,
  inputParaDataCivil as inputToDate,
} from "@/lib/data";
import { regraDescontoLabel } from "@/lib/regra-desconto";
import { tratarErroErp } from "@plataforma/contracts";
import { useAuthStore } from "@/stores/auth-store";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import {
  SITUACAO_INTEGRACAO_VISUAL,
  STATUS_ORCAMENTO,
  STATUS_ORCAMENTO_LABEL,
} from "@/components/crud/orcamento-status";
import { ClienteCombobox } from "@/components/crud/cliente-combobox";
import { ProdutoCombobox } from "@/components/crud/produto-combobox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { useOrcamentoJanelaStore } from "@/stores/orcamento-janela-store";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusDot } from "@/components/crud/status-dot";
import {
  SortableTableHead,
  TableHeadRedimensionavel,
} from "@/components/crud/sortable-table-head";
import { useLargurasColunas } from "@/components/crud/larguras-colunas";
import { OrcamentoTimeline } from "@/components/crud/orcamento-timeline";
import { OrcamentoCotarFrete } from "@/components/crud/orcamento-cotar-frete";
import { OrcamentoEntregas } from "@/components/crud/orcamento-entregas";
import { datasDoPedido, OrcamentoDatasErp } from "@/components/crud/orcamento-datas-erp";
import { OrcamentoTrilhaEntrega } from "@/components/crud/orcamento-trilha-entrega";
import { OrcamentoHistorico } from "@/components/crud/orcamento-historico";
import {
  OrcamentoHistoricoDesconto,
  ultimoEvento,
  useHistoricoDesconto,
} from "@/components/crud/orcamento-historico-desconto";
import {
  CircleCheck,
  Copy,
  FileDown,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { moeda } from "@/lib/formato";

/**
 * Par date<->input do campo Data de retorno, que é datetime-local (a hora vai
 * pro vencimento da Atividade de acompanhamento gerada pelo backend, então
 * aparece no horário certo na Agenda). Formata com os getters locais de
 * propósito: `toISOString()` converteria pra UTC e deslocaria a hora exibida.
 */
const dateTimeToInput = (v: unknown) => {
  if (!v) return "";
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const inputToDateTime = (v: unknown) => (v === "" || v == null ? null : new Date(v as string));
const percentual = (v: number | null | undefined) =>
  v != null ? `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—";
const numero = (v: number | null | undefined) =>
  v != null ? v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "—";
const dataBr = dataCivilBr;
const dataHoraBr = (v: string | null | undefined) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR");
};

// O que cada situação quer dizer, no quadro da aba "Aprovação e integração".
const SITUACAO_INTEGRACAO_DESCRICAO: Record<SituacaoIntegracaoOrcamento, string> = {
  nao_enviado: "O orçamento só é enviado ao ERP depois de aprovado.",
  aguardando: "Disponível para o ERP importar; o pedido aparece aqui depois do vínculo.",
  erro_integracao:
    "O ERP recusou gerar o pedido e não tenta de novo. Use “Copiar” para gerar um novo orçamento corrigido.",
  pendente: "Pedido recebido no ERP.",
  liberado: "Pedido liberado no ERP.",
  bloqueado_credito: "Pedido recebido no ERP e com bloqueio de crédito.",
  bloqueado_estoque: "Pedido recebido no ERP e com bloqueio de estoque.",
  bloqueado_desconto: "Pedido recebido no ERP e com bloqueio de desconto.",
  faturado_parcial:
    "Pedido em faturamento no ERP. Veja abaixo, item a item, o que já foi faturado e o saldo.",
  faturado: "Pedido faturado no ERP.",
  cancelado:
    "O pedido foi excluído ou encerrado por eliminação de resíduo no ERP. Use “Copiar” para gerar um novo orçamento.",
};

/**
 * Situação do orçamento perante o ERP, pra aba "Aprovação e integração" —
 * a mesma do ícone da listagem de Orçamentos (situacaoIntegracaoOrcamento).
 */
function situacaoIntegracao(orcamento: Orcamento) {
  const situacao = situacaoIntegracaoOrcamento(orcamento);
  const visual = SITUACAO_INTEGRACAO_VISUAL[situacao];
  let titulo = SITUACAO_INTEGRACAO_ROTULO[situacao];
  if (orcamento.comQuebra) titulo += " — com quebra";
  let descricao = SITUACAO_INTEGRACAO_DESCRICAO[situacao];
  if (orcamento.comQuebra) {
    descricao += " O pedido foi alterado no ERP em relação ao orçamento aprovado.";
  }
  return { icone: visual.icone, classe: visual.classe, titulo, descricao, situacao };
}

// Meio centavo absorve o arredondamento do C6_PRCVEN — o mesmo critério da
// quebra no servidor (pedido-tem-quebra.ts).
const TOLERANCIA_PRECO = 0.005;

/**
 * Orçamento x pedido no ERP, item a item, para apontar as diferenças: item
 * retirado ou incluído no ERP, quantidade ou preço alterados, e quanto já foi
 * faturado de cada um. Casamento pela chave do SC6, gravada no vínculo.
 */
function diferencasPedido(orcamento: Orcamento) {
  const doPedido = new Map(
    (orcamento.itensErp ?? []).map((item) => [item.chave.trim(), item] as const),
  );
  const linhas = orcamento.itens.map((item) => {
    const chave = item.chave?.trim() ?? "";
    const erp = chave ? doPedido.get(chave) : undefined;
    if (erp) doPedido.delete(chave);
    const diferencas: string[] = [];
    if (!erp) diferencas.push("Retirado no ERP");
    else {
      if (erp.quantidade !== item.quantidade) diferencas.push("Quantidade alterada");
      if (Math.abs(erp.vlrUnitario - item.vlrUnitario) > TOLERANCIA_PRECO) {
        diferencas.push("Preço alterado");
      }
    }
    return {
      chave: item.id,
      produto: `${item.produto.codigoErp} — ${item.produto.descricao}`,
      qtdOrcamento: item.quantidade as number | null,
      precoOrcamento: item.vlrUnitario as number | null,
      qtdPedido: erp?.quantidade ?? null,
      precoPedido: erp?.vlrUnitario ?? null,
      faturado: erp?.quantidadeEntregue ?? null,
      diferencas,
    };
  });
  // O que sobrou do pedido não veio do orçamento: incluído no ERP. O produto
  // só é conhecido pela chave (filial-código).
  for (const erp of doPedido.values()) {
    linhas.push({
      chave: erp.chave,
      produto: erp.produtoChave.split("-").pop() ?? erp.produtoChave,
      qtdOrcamento: null,
      precoOrcamento: null,
      qtdPedido: erp.quantidade,
      precoPedido: erp.vlrUnitario,
      faturado: erp.quantidadeEntregue,
      diferencas: ["Incluído no ERP"],
    });
  }
  return linhas;
}

/**
 * Input mascarado no padrão "dígitos viram centavos" (ex.: digitar 4600 exibe
 * "46,00") — usado nas colunas Preço e Desconto (%) da tabela de itens, pra
 * não mostrar o valor cru sem separador decimal.
 */
function MaskedNumberInput({
  value,
  onChange,
  suffix,
  className,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
  className?: string;
  disabled?: boolean;
}) {
  // Enquanto o campo está em edição, mostra o que foi digitado, e não o valor
  // que volta do formulário: no Desconto (%) o valor volta recalculado a partir
  // do preço arredondado em centavos (digita 0,05 e volta 0,07, por exemplo),
  // e o dígito seguinte entrava sobre o número errado. Ao sair do campo, volta
  // a mostrar o valor do formulário.
  const [digitado, setDigitado] = useState<number | null>(null);
  const display = (digitado ?? value ?? 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (
    <Input
      type="text"
      inputMode="decimal"
      className={className}
      disabled={disabled}
      value={suffix ? `${display}${suffix}` : display}
      onChange={(e) => {
        const digitos = e.target.value.replace(/\D/g, "");
        const novo = digitos ? Number(digitos) / 100 : 0;
        setDigitado(novo);
        onChange(novo);
      }}
      onBlur={() => setDigitado(null)}
    />
  );
}

/**
 * Quantidade da linha de item: descarta tudo que não for dígito, porque
 * quantidade de orçamento é inteira (o schema em contracts também barra
 * fracionário). Campo vazio guarda 0 no formulário — o zod recusa no submit —
 * e volta a aparecer vazio, pra dar pra apagar e digitar outro número.
 */
function QuantidadeInput({
  value,
  onChange,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  className?: string;
}) {
  return (
    <Input
      type="text"
      inputMode="numeric"
      className={className}
      aria-invalid={!value}
      value={value ? String(value) : ""}
      onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "")) || 0)}
    />
  );
}

/** Info local (não vai pro submit) de cada linha de item, pra render das colunas Preço tabela/Desconto/Estoque. */
interface TabelaPrecoDoCliente {
  tabelaPrecoId: string | null;
  tabela: { id: string; descricao: string } | null;
  podeAlterar: boolean;
  opcoes: { id: string; descricao: string }[];
}

interface LinhaInfo {
  vlrTabela: number | null;
  saldoEstoque: number | null;
  /** Regra aplicável ao produto (tabela de preço > produto > categoria > padrão). */
  regra?: RegraAplicavel | null;
  /** "código — descrição" do produto, só pra identificar a linha na aba Advertências. */
  produtoLabel?: string | null;
}

/**
 * Advertência de uma linha de item: `critico` pinta a linha de vermelho (e o
 * ícone no início dela), `aviso` fica em âmbar. Nada aqui bloqueia a gravação
 * — exceto desconto acima do limite quando o parâmetro
 * DESCONTO_ACIMA_LIMITE_BLOQUEIA da empresa está ligado, e aí quem recusa é o
 * servidor.
 */
interface Advertencia {
  nivel: "critico" | "aviso";
  titulo: string;
  detalhe: string;
}

/**
 * Fração do saldo que, se for tudo o que sobra depois do item, já rende o
 * aviso de "estoque baixo" — é o "próximo de zero" da aba Advertências.
 */
const ESTOQUE_BAIXO_RESTANTE = 0.1;

/**
 * Escala do desconto da linha, medida contra o "% Desc Máximo" da regra. Cada
 * degrau acende um sinal mais forte que o anterior:
 *
 * | Desconto                          | Sinal                              |
 * |-----------------------------------|------------------------------------|
 * | negativo (preço acima da tabela)  | ícone azul                         |
 * | de zero até metade do máximo      | ícone verde                        |
 * | ≥ metade do máximo                | ícone amarelo                      |
 * | ≥ 80% do máximo                   | ícone vermelho                     |
 * | ≥ 90% do máximo                   | ícone e números da linha vermelhos |
 * | ≥ o máximo da regra               | + linha inteira destacada          |
 * | ≥ o "% Desc Autorizado"           | ícone preto, linha destacada       |
 *
 * Os degraus intermediários são só sinalização. Do máximo em diante o
 * orçamento passa a exigir autorização de desconto (ver `travadoPorDesconto`).
 */
type ChaveNivelDesconto =
  | "acima-tabela"
  | "normal"
  | "atencao"
  | "alto"
  | "muito-alto"
  | "no-maximo"
  | "faixa-aprovacao";

interface NivelDesconto {
  chave: ChaveNivelDesconto;
  /** Classe de cor do ícone da linha. */
  corIcone: string;
  /** Números da linha em vermelho. */
  textoVermelho: boolean;
  /** Linha inteira destacada em vermelho. */
  linhaDestacada: boolean;
  legenda: string;
}

const NIVEL_SEM_REGRA: NivelDesconto = {
  chave: "normal",
  corIcone: "text-success",
  textoVermelho: false,
  linhaDestacada: false,
  legenda: "Sem regra de desconto aplicável a este produto",
};

function nivelDoDesconto(
  desconto: number | null,
  regra: RegraAplicavel | null,
): NivelDesconto | null {
  // Sem preço de tabela não há desconto conhecido — nada a sinalizar.
  if (desconto == null) return null;
  if (desconto < 0) {
    return {
      chave: "acima-tabela",
      corIcone: "text-blue-600 dark:text-blue-400",
      textoVermelho: false,
      linhaDestacada: false,
      legenda: "Preço acima da tabela (desconto negativo)",
    };
  }
  if (!regra) return NIVEL_SEM_REGRA;

  const maximo = regra.percDescontoMaximo;
  const autorizado = regra.percDescontoAutorizado;
  // A faixa de aprovação só existe quando o cadastro prevê um teto autorizado
  // acima do máximo — é o degrau em que a venda só sai com liberação.
  if (autorizado > maximo && desconto >= autorizado) {
    return {
      chave: "faixa-aprovacao",
      corIcone: "text-foreground",
      textoVermelho: true,
      linhaDestacada: true,
      legenda: `Desconto na faixa de aprovação da regra (a partir de ${percentual(autorizado)})`,
    };
  }
  if (desconto > 0 && desconto >= maximo) {
    return {
      chave: "no-maximo",
      corIcone: "text-destructive",
      textoVermelho: true,
      linhaDestacada: true,
      legenda: `Desconto igual ou acima do máximo da regra (${percentual(maximo)})`,
    };
  }
  if (maximo > 0 && desconto >= maximo * 0.9) {
    return {
      chave: "muito-alto",
      corIcone: "text-destructive",
      textoVermelho: true,
      linhaDestacada: false,
      legenda: `Desconto em 90% ou mais do máximo da regra (${percentual(maximo)})`,
    };
  }
  if (maximo > 0 && desconto >= maximo * 0.8) {
    return {
      chave: "alto",
      corIcone: "text-destructive",
      textoVermelho: false,
      linhaDestacada: false,
      legenda: `Desconto em 80% ou mais do máximo da regra (${percentual(maximo)})`,
    };
  }
  if (maximo > 0 && desconto >= maximo * 0.5) {
    return {
      chave: "atencao",
      corIcone: "text-amber-500",
      textoVermelho: false,
      linhaDestacada: false,
      legenda: `Desconto na metade ou mais do máximo da regra (${percentual(maximo)})`,
    };
  }
  return {
    chave: "normal",
    corIcone: "text-success",
    textoVermelho: false,
    linhaDestacada: false,
    legenda:
      desconto === 0
        ? "Venda sem desconto"
        : `Desconto dentro do previsto pela regra (máximo ${percentual(maximo)})`,
  };
}

/**
 * Advertências da linha: desconto acima do limite da regra e situação de
 * estoque (zerado, insuficiente pro que foi pedido, ou perto de zerar).
 * Compartilhada entre o ícone da linha na aba Itens e a aba Advertências,
 * pra as duas dizerem exatamente a mesma coisa.
 */
function advertenciasDaLinha(
  regra: RegraAplicavel | null,
  desconto: number | null,
  nivel: NivelDesconto | null,
  quantidade: number,
  saldoEstoque: number | null,
): Advertencia[] {
  const lista: Advertencia[] = [];
  const daRegra = regra ? ` da regra ${regraDescontoLabel(regra)}` : "";
  // Do "atenção" (metade do máximo) para cima o desconto vira advertência
  // listada; abaixo disso o ícone verde/azul da linha já diz o suficiente.
  if (nivel && nivel.chave !== "normal" && nivel.chave !== "acima-tabela") {
    const trava =
      nivel.chave === "no-maximo" || nivel.chave === "faixa-aprovacao";
    lista.push({
      nivel: trava ? "critico" : "aviso",
      titulo:
        nivel.chave === "faixa-aprovacao"
          ? "Desconto na faixa de aprovação"
          : nivel.chave === "no-maximo"
            ? "Desconto igual ou acima do máximo"
            : "Desconto se aproximando do máximo",
      detalhe:
        `Desconto de ${percentual(desconto)}${daRegra} — ${nivel.legenda.toLowerCase()}.` +
        (trava ? " PDF e efetivação exigem autorização de desconto." : ""),
    });
  }
  if (saldoEstoque != null) {
    if (saldoEstoque <= 0) {
      lista.push({
        nivel: "critico",
        titulo: "Produto sem estoque",
        detalhe: `Saldo disponível de ${numero(saldoEstoque)} — o item foi lançado sem estoque para atender.`,
      });
    } else if (saldoEstoque < quantidade) {
      lista.push({
        nivel: "critico",
        titulo: "Estoque insuficiente",
        detalhe: `Quantidade pedida (${numero(quantidade)}) maior que o saldo disponível (${numero(saldoEstoque)}).`,
      });
    } else if (saldoEstoque - quantidade <= saldoEstoque * ESTOQUE_BAIXO_RESTANTE) {
      lista.push({
        nivel: "aviso",
        titulo: "Estoque próximo de zero",
        detalhe: `Sobram ${numero(saldoEstoque - quantidade)} de saldo depois deste item (disponível hoje: ${numero(saldoEstoque)}).`,
      });
    }
  }
  return lista;
}

/** Resumo da regra que /orcamentos/preco-produto devolve, pro cálculo na tela. */
type RegraAplicavel = RegraParaCalculo & {
  id: string;
  codigoErp: string | null;
  descricao: string;
};

/** Resposta de /orcamentos/preco-produto. */
interface PrecoProdutoResposta {
  vlrTabela: number | null;
  ultimoPreco: number | null;
  saldoEstoque: number;
  regraDesconto: RegraAplicavel | null;
}

/** Colunas ordenáveis da aba Mix (ordenação client-side, ver `mixVisivel`). */
type MixSortKey =
  | "codigoErp"
  | "descricao"
  | "ultimaCompra"
  | "ultimoPrecoUnitario"
  | "ultimoDesconto"
  | "precoTabela"
  | "ativo";

/**
 * Comparador de duas linhas do mix já na direção pedida. Valor nulo vai
 * sempre pro fim, nas duas direções — "sem última compra"/"sem preço" não
 * deve disputar o topo da lista ao inverter a ordenação.
 */
function compararMix(
  a: PosicaoClienteMix,
  b: PosicaoClienteMix,
  key: MixSortKey,
  order: "asc" | "desc",
): number {
  const sinal = order === "asc" ? 1 : -1;
  if (key === "codigoErp" || key === "descricao") {
    return a[key].localeCompare(b[key], "pt-BR") * sinal;
  }
  if (key === "ativo") {
    return (Number(a.ativo) - Number(b.ativo)) * sinal;
  }
  const valor = (m: PosicaoClienteMix) =>
    key === "ultimaCompra" ? (m.ultimaCompra ? new Date(m.ultimaCompra).getTime() : null) : m[key];
  const va = valor(a);
  const vb = valor(b);
  if (va == null && vb == null) return 0;
  if (va == null) return 1;
  if (vb == null) return -1;
  return (va - vb) * sinal;
}

/**
 * Corpo do formulário de orçamento (cartão + campos) — usado na janela
 * flutuante (`OrcamentoJanela`, em components/crud/orcamento-janela.tsx) e no
 * painel do atendimento de WhatsApp.
 */
const TEXTO_ADVERTENCIAS = "Pontos de atenção do orçamento: situação do cliente (títulos vencidos, cadastro bloqueado), desconto no limite da regra e situação de estoque (sem saldo, saldo menor que a quantidade pedida ou saldo prestes a zerar). Salvar continua liberado em todos os casos. O desconto igual ou acima do máximo trava a proposta em PDF e a efetivação até haver autorização; o total abaixo do valor mínimo da condição de pagamento trava PDF, envio ao cliente e efetivação até ser corrigido.";

/** Os ícones da escala de desconto — a mesma cor que aparece no ícone de cada linha da aba Itens. */
function LegendaDescontos() {
  return (
    <>
      <span className="flex items-center gap-1.5">
        <Info className="size-3.5 text-blue-600 dark:text-blue-400" />
        Preço acima da tabela
      </span>
      <span className="flex items-center gap-1.5">
        <CircleCheck className="size-3.5 text-success" />
        Até metade do máximo
      </span>
      <span className="flex items-center gap-1.5">
        <TriangleAlert className="size-3.5 text-amber-500" />≥ 50% do máximo
      </span>
      <span className="flex items-center gap-1.5">
        <TriangleAlert className="size-3.5 text-destructive" />≥ 80% do máximo
      </span>
      <span className="flex items-center gap-1.5 text-destructive">
        <TriangleAlert className="size-3.5" />≥ 90% do máximo
      </span>
      <span className="flex items-center gap-1.5 rounded bg-destructive/10 px-1.5 text-destructive">
        <TriangleAlert className="size-3.5" />≥ o máximo (trava PDF/efetivação)
      </span>
      <span className="flex items-center gap-1.5 rounded bg-destructive/10 px-1.5">
        <TriangleAlert className="size-3.5 text-foreground" />
        Faixa de aprovação
      </span>

    </>
  );
}

/** Uma advertência, com o detalhe inteiro: é aqui, na aba Advertências, que ele mora. */
function AdvertenciaLinha({
  titulo,
  detalhe,
  corTitulo,
  corIcone,
}: {
  titulo: string;
  detalhe: string;
  corTitulo: string;
  corIcone: string;
}) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <TriangleAlert className={`mt-0.5 size-3.5 shrink-0 ${corIcone}`} />
      <span>
        <span className={`font-medium ${corTitulo}`}>{titulo}</span> — {detalhe}
      </span>
    </li>
  );
}

export function OrcamentoFormContent({
  orcamento,
  clienteIdPadrao,
  leadIdPadrao,
  iniciarCopia = false,
  abaInicial,
  onClose,
  onEstado,
}: {
  orcamento?: Orcamento;
  /** Pré-seleciona o cliente ao criar (ex.: "Incluir Orçamento" na Posição de Cliente). */
  clienteIdPadrao?: string | null;
  /** Cria para um lead (`?lead=`): preenche o interessado e liga o orçamento. */
  leadIdPadrao?: string | null;
  /** Abre já em modo cópia ("Copiar" no menu da listagem). */
  iniciarCopia?: boolean;
  /**
   * Aba aberta ao entrar (`?aba=` da URL). O aviso de desconto pendente abre
   * em "integracao" — Aprovação e integração —, que só existe em orçamento
   * gravado; fora disso cai na aba Orçamento.
   */
  abaInicial?: string | null;
  /** Chamado ao cancelar ou depois de salvar com sucesso. */
  onClose: () => void;
  /**
   * Avisa quantos itens o orçamento tem e se há alteração não salva — é o que
   * a janela flutuante mostra no carrinho e o que decide perguntar antes de
   * fechar, trocar de orçamento ou sair do sistema. Precisa ser estável.
   */
  onEstado?: (estado: { itens: number; alterado: boolean }) => void;
}) {
  const { create, update } = useResourceMutations<OrcamentoCreate, OrcamentoUpdate>("orcamentos");
  const queryClient = useQueryClient();
  const [infoPorLinha, setInfoPorLinha] = useState<(LinhaInfo | null)[]>(
    orcamento
      ? orcamento.itens.map((i) => ({
          vlrTabela: i.vlrTabela,
          saldoEstoque: null,
          produtoLabel: `${i.produto.codigoErp} — ${i.produto.descricao}`,
        }))
      : [],
  );

  const vendedoresEscopoQuery = useVendedoresEscopo();
  const opcoesVendedor = vendedoresEscopoQuery.data?.data ?? [];

  const orcamentoConfigQuery = useQuery({
    queryKey: ["orcamento-config"],
    queryFn: () => apiFetch<OrcamentoConfig>("/orcamento-config"),
  });

  const condicoesQuery = useQuery({
    // Só as habilitadas para o orçamento (Cadastros > Condições de pagamento,
    // 17/11/2026); a do cliente e a já gravada entram abaixo.
    queryKey: ["condicoes-pagamento", "select", "orcamento"],
    queryFn: () =>
      apiFetch<{ data: CondicaoPagamento[] }>("/condicoes-pagamento", {
        query: { pageSize: 100, ativo: true, usadoOrcamento: true },
      }),
  });
  const opcoesCondicao = condicoesQuery.data?.data ?? [];


  const schema = orcamento ? orcamentoUpdateSchema : orcamentoCreateSchema;
  const empty: OrcamentoCreate = {
    clienteId: "",
    prospectNome: "",
    prospectDocumento: "",
    prospectTelefone: "",
    prospectEmail: "",
    prospectMunicipio: "",
    prospectUf: "",
    vendedorId: "",
    oportunidadeId: null,
    condicaoPagamentoId: null,
    tabelaPrecoId: null,
    titulo: "",
    status: "rascunho",
    dataValidade: null,
    dataRetorno: null,
    observacao: "",
    pedidoCompraCliente: "",
    ativo: true,
    itens: [],
  };
  const form = useForm<OrcamentoCreate>({
    resolver: resolverZod(schema as typeof orcamentoCreateSchema),
    defaultValues: orcamento
      ? {
          clienteId: orcamento.clienteId,
          leadId: orcamento.leadId ?? null,
          prospectNome: orcamento.prospectNome ?? "",
          prospectDocumento: orcamento.prospectDocumento ?? "",
          prospectTelefone: orcamento.prospectTelefone ?? "",
          prospectEmail: orcamento.prospectEmail ?? "",
          prospectMunicipio: orcamento.prospectMunicipio ?? "",
          prospectUf: orcamento.prospectUf ?? "",
          vendedorId: orcamento.vendedorId,
          oportunidadeId: orcamento.oportunidadeId,
          condicaoPagamentoId: orcamento.condicaoPagamentoId,
          tabelaPrecoId: orcamento.tabelaPrecoId ?? null,
          titulo: orcamento.titulo,
          status: orcamento.status,
          dataValidade: orcamento.dataValidade ? new Date(orcamento.dataValidade) : null,
          dataRetorno: orcamento.dataRetorno ? new Date(orcamento.dataRetorno) : null,
          observacao: orcamento.observacao ?? "",
          pedidoCompraCliente: orcamento.pedidoCompraCliente ?? "",
          ativo: orcamento.ativo,
          itens: orcamento.itens.map((i) => ({
            produtoId: i.produtoId,
            quantidade: i.quantidade,
            vlrUnitario: i.vlrUnitario,
          })),
        }
      : empty,
  });

  const linhas = useFieldArray({ control: form.control, name: "itens" });
  // Alteração não salva, para a janela: o que a pessoa digitou ou escolheu
  // (evento "change"; preenchimento automático não conta) e item incluído ou
  // removido. Salvar zera os dois.
  const [alteradoPeloUsuario, setAlteradoPeloUsuario] = useState(false);
  const [itensAoSalvar, setItensAoSalvar] = useState(linhas.fields.length);
  useEffect(() => {
    if (!onEstado) return;
    const assinatura = form.watch((_valores, info) => {
      if (info.type === "change") setAlteradoPeloUsuario(true);
    });
    return () => assinatura.unsubscribe();
  }, [form, onEstado]);
  useEffect(() => {
    onEstado?.({
      itens: linhas.fields.length,
      alterado: alteradoPeloUsuario || linhas.fields.length !== itensAoSalvar,
    });
  }, [onEstado, linhas.fields.length, alteradoPeloUsuario, itensAoSalvar]);
  const clienteId = form.watch("clienteId");
  // Orçamento para quem ainda não é cliente: os dados do interessado são
  // digitados aqui mesmo, sem cadastro. Não vai para o ERP nem é efetivado.
  const [avulso, setAvulso] = useState(!!orcamento && !orcamento.clienteId);
  const prospectNome = form.watch("prospectNome") ?? "";
  const prospectMunicipio = form.watch("prospectMunicipio") ?? "";
  const prospectUf = form.watch("prospectUf") ?? "";
  // Com cliente ou avulso o orçamento pode receber itens e consultar preço.
  const podeOrcar = !!clienteId || avulso;
  // Quem o preço considera: o cliente, ou a praça informada do interessado.
  const quemConsulta = clienteId
    ? { clienteId }
    : { municipio: prospectMunicipio || undefined, uf: prospectUf || undefined };
  const alternarAvulso = (ligado: boolean) => {
    setAvulso(ligado);
    if (ligado) {
      form.setValue("clienteId", null);
    } else {
      form.setValue("clienteId", "");
      for (const campo of [
        "prospectNome",
        "prospectDocumento",
        "prospectTelefone",
        "prospectEmail",
        "prospectMunicipio",
        "prospectUf",
      ] as const) {
        form.setValue(campo, "");
      }
    }
  };
  const vendedorId = form.watch("vendedorId");
  const status = form.watch("status");
  // % base de comissão do vendedor escolhido — entra no cálculo por linha.
  const vendedorSelecionado = opcoesVendedor.find((v) => v.id === vendedorId);
  // Valores de comissão são restritos (o perfil Vendedor não vê) — a API já
  // devolve nulo pra quem não pode, e aqui a coluna some junto.
  const podeVerComissao = useAuthStore((s) => s.hasPermission)("comissao", "visualizar");
  // Quem aprova orçamento é quem libera desconto acima do máximo da regra
  // (segunda etapa da autorização).
  const podeAutorizarDesconto = useAuthStore((s) => s.hasPermission)(
    "orcamentos",
    "aprovar",
  );

  /**
   * Registro já gravado: o que veio por prop (edição) ou o que acabou de ser
   * salvo aqui pelo "Salvar" (sem fechar). É ele que libera PDF, Histórico e
   * Aprovação/integração — e que faz o próximo salvamento virar uma alteração
   * em vez de cadastrar um segundo orçamento.
   */
  const [salvoNaSessao, setSalvoNaSessao] = useState<Orcamento | null>(null);
  /**
   * Modo cópia: o formulário volta a se comportar como cadastro novo (mesmo
   * cliente/itens, validade reiniciada), sem tocar no orçamento de origem.
   */
  const [copiando, setCopiando] = useState(false);
  const registro = copiando ? null : (salvoNaSessao ?? orcamento ?? null);

  // Aprovado e vencido são imutáveis — o servidor já recusa a alteração
  // (ConflictException), isso aqui só trava a UI pra não deixar tentar. Vencido
  // também não pode ser efetivado; o caminho é copiar.
  // `somenteVisualizar`: orçamento de outro vendedor em cliente da carteira —
  // visível pelo histórico do cliente, alterável só pelo time do vendedor dele.
  const bloqueado =
    registro?.status === "aprovado" ||
    registro?.status === "expirado" ||
    !!registro?.somenteVisualizar;

  // Ao criar vindo de um lead (?lead= na URL: Leads, Mapa de Leads): o
  // interessado é o lead — ou o cliente dele, se já virou cliente — e o
  // orçamento fica ligado ao lead (conta como atendimento no histórico).
  const leadPadraoQuery = useQuery({
    queryKey: ["leads", leadIdPadrao],
    queryFn: () => apiFetch<Lead>(`/leads/${leadIdPadrao}`),
    enabled: !orcamento && !!leadIdPadrao,
  });
  const [leadPadraoAplicado, setLeadPadraoAplicado] = useState(false);
  useEffect(() => {
    const lead = leadPadraoQuery.data;
    if (orcamento || leadPadraoAplicado || !lead) return;
    setLeadPadraoAplicado(true);
    form.setValue("leadId", lead.id);
    if (lead.vendedorId) form.setValue("vendedorId", lead.vendedorId);
    if (lead.clienteId) {
      form.setValue("clienteId", lead.clienteId);
      return;
    }
    setAvulso(true);
    form.setValue("clienteId", null);
    form.setValue(
      "prospectNome",
      lead.razaoSocial || lead.empresaInformada || lead.nomeFantasia || lead.nome || "",
    );
    form.setValue("prospectDocumento", lead.cnpj ?? lead.documento ?? "");
    form.setValue("prospectTelefone", lead.telefone ?? "");
    form.setValue("prospectEmail", lead.email ?? "");
    form.setValue("prospectMunicipio", lead.municipio ?? "");
    form.setValue("prospectUf", lead.uf ?? "");
  }, [orcamento, leadPadraoAplicado, leadPadraoQuery.data, form]);

  // Ao criar vindo de "Incluir Orçamento" (Posição de Cliente ou ?clienteId=
  // na URL), pré-seleciona o cliente informado — só na primeira carga.
  const [clientePadraoAplicado, setClientePadraoAplicado] = useState(false);
  useEffect(() => {
    if (!orcamento && !clientePadraoAplicado && clienteIdPadrao) {
      form.setValue("clienteId", clienteIdPadrao);
      setClientePadraoAplicado(true);
    }
  }, [orcamento, clientePadraoAplicado, clienteIdPadrao, form]);

  // Ao criar, sugere "Válido até" = hoje + diasValidade do parâmetro de
  // sistema (Administração > Parâmetros) — só na primeira carga, o vendedor pode
  // ajustar a data livremente depois.
  const [validadePadraoAplicada, setValidadePadraoAplicada] = useState(false);
  // Aba aberta: o ícone de aviso do item leva à aba Advertências.
  const [aba, setAba] = useState(() =>
    abaInicial === "integracao" && orcamento && !iniciarCopia ? "integracao" : "orcamento",
  );
  const diasValidade = orcamentoConfigQuery.data?.diasValidade;
  useEffect(() => {
    if (!orcamento && !validadePadraoAplicada && diasValidade != null) {
      const data = new Date();
      data.setDate(data.getDate() + diasValidade);
      form.setValue("dataValidade", data);
      setValidadePadraoAplicada(true);
    }
  }, [orcamento, validadePadraoAplicada, diasValidade, form]);

  // Ao criar, sugere "Data de retorno" = "Válido até", acompanhando essa data
  // enquanto o vendedor não mexer manualmente no campo de retorno.
  const [retornoTocado, setRetornoTocado] = useState(false);
  const dataValidadeAtual = form.watch("dataValidade");
  const dataRetornoAtual = form.watch("dataRetorno");
  // O retorno é um dia e uma hora: o padrão é o dia da validade, às 09:00 (e
  // não à meia-noite, que ficaria fora de qualquer expediente). O servidor
  // ainda leva ao próximo momento de expediente de quem vai ligar.
  useEffect(() => {
    if (!orcamento && !retornoTocado) {
      form.setValue(
        "dataRetorno",
        dataValidadeAtual ? inputToDateTime(`${dateToInput(dataValidadeAtual)}T09:00`) : null,
      );
    }
  }, [orcamento, retornoTocado, dataValidadeAtual, form]);
  // O retorno não pode passar da validade (vale até o fim do dia dela).
  const retornoAlemDaValidade =
    !!dataRetornoAtual &&
    !!dataValidadeAtual &&
    dateTimeToInput(dataRetornoAtual).slice(0, 10) > dateToInput(dataValidadeAtual);

  // Cadastro completo do cliente escolhido (mesma queryKey do ClienteCombobox,
  // reaproveita o cache) — fonte dos padrões de Título/Condição de pagamento
  // abaixo (só ao criar) e dos dados de cliente do PDF (só ao editar).
  const clienteSelecionadoQuery = useQuery({
    queryKey: ["clientes", clienteId],
    queryFn: () =>
      apiFetch<Cliente>(`/clientes/${clienteId}`, { query: { paraOrcamento: true } }),
    enabled: !!clienteId,
  });

  /**
   * O vendedor do orçamento é o vendedor cadastrado no cliente — não é uma
   * escolha do usuário. O campo fica somente leitura na tela e o servidor
   * reimpõe a mesma regra ao gravar (ver OrcamentosService.create/update).
   * Trocar o cliente traz o vendedor do novo cadastro junto; na edição, o
   * vendedor já gravado só é substituído se o cliente mudar — assim reabrir
   * um orçamento antigo não o transfere caso a carteira tenha mudado desde
   * então.
   *
   * Cliente sem vendedor cadastrado é a única exceção: aí o campo é liberado
   * (e cai no vendedor do usuário logado, abaixo), senão não haveria como
   * orçar.
   */
  const vendedorDoCliente = clienteSelecionadoQuery.data?.vendedorId ?? null;
  const cadastroVendedorCliente = clienteSelecionadoQuery.data?.vendedor;
  const nomeVendedorDoCliente =
    cadastroVendedorCliente?.nomeReduzido ||
    cadastroVendedorCliente?.nome ||
    opcoesVendedor.find((v) => v.id === vendedorDoCliente)?.nomeReduzido ||
    opcoesVendedor.find((v) => v.id === vendedorDoCliente)?.nome ||
    "—";
  // Vendedor do cliente excluído, inativo ou desligado não responde mais pela
  // carteira: aí (e só aí, ou sem vendedor) a troca é liberada — a mesma
  // regra de OrcamentosService.vendedorDoOrcamento.
  const vendedorDoClienteInvalido =
    !!vendedorDoCliente &&
    !!cadastroVendedorCliente &&
    (cadastroVendedorCliente.ativo === false ||
      !!cadastroVendedorCliente.desligado ||
      !!cadastroVendedorCliente.deletedAt);

  const meuVendedorId = vendedoresEscopoQuery.data?.meuVendedorId;
  // Avulso que já era avulso, na edição: fica o vendedor gravado (quem edita
  // não toma o orçamento para si). Avulso novo: o vendedor de quem usa o
  // sistema. Cliente com vendedor válido: o da carteira.
  const avulsoGravado = !!orcamento && !copiando && !orcamento.clienteId && avulso;
  const vendedorTravado: string | null = clienteId
    ? vendedorDoClienteInvalido
      ? null
      : vendedorDoCliente
    : avulso
      ? avulsoGravado
        ? (orcamento?.vendedorId ?? null)
        : (meuVendedorId ?? null)
      : null;
  const nomeVendedorTravado =
    vendedorTravado && vendedorTravado === vendedorDoCliente
      ? nomeVendedorDoCliente
      : opcoesVendedor.find((v) => v.id === vendedorTravado)?.nomeReduzido ||
        opcoesVendedor.find((v) => v.id === vendedorTravado)?.nome ||
        orcamento?.vendedor?.nomeReduzido ||
        orcamento?.vendedor?.nome ||
        "—";
  useEffect(() => {
    if (!vendedorTravado) return;
    if (form.getValues("vendedorId") === vendedorTravado) return;
    form.setValue("vendedorId", vendedorTravado);
    // A oportunidade é filtrada por vendedor — a anterior não vale mais.
    form.setValue("oportunidadeId", null);
  }, [vendedorTravado, form]);

  // Enquanto não houver cliente escolhido (criação pelo menu, sem
  // ?clienteId=), sugere o próprio vendedor do usuário logado, se houver
  // vínculo — só na primeira carga; o vendedor do cliente assume depois.
  const [vendedorPadraoAplicado, setVendedorPadraoAplicado] = useState(false);
  // Quem tem vendedor próprio e está num cliente de outro vendedor recebe o
  // aviso de que está atendendo a carteira alheia.
  const atendendoOutraCarteira =
    !!clienteId && !!meuVendedorId && !!vendedorTravado && meuVendedorId !== vendedorTravado;
  useEffect(() => {
    if (orcamento || vendedorPadraoAplicado || clienteIdPadrao) return;
    // Cliente já escolhido: o vendedor é o dele, nunca o do usuário logado
    // (vale também para quem atende outras carteiras).
    if (clienteId) return;
    if (!meuVendedorId) return;
    form.setValue("vendedorId", meuVendedorId);
    setVendedorPadraoAplicado(true);
  }, [orcamento, vendedorPadraoAplicado, clienteIdPadrao, clienteId, meuVendedorId, form]);

  // O título é montado a partir do cliente e **não aparece na tela**: ele
  // serve para nomear o orçamento na Agenda e no histórico do cliente, não
  // para o vendedor escrever. Na edição, o título já gravado é mantido — um
  // orçamento antigo não deve ser renomeado por ser reaberto.
  const nomeClienteSelecionado =
    clienteSelecionadoQuery.data?.nomeFantasia || clienteSelecionadoQuery.data?.razaoSocial;
  useEffect(() => {
    if (!orcamento && nomeClienteSelecionado) {
      form.setValue("titulo", `Orçamento Cliente ${nomeClienteSelecionado}`);
    }
  }, [orcamento, nomeClienteSelecionado, form]);
  useEffect(() => {
    if (!orcamento && avulso && prospectNome.trim()) {
      form.setValue("titulo", `Orçamento ${prospectNome.trim()}`);
    }
  }, [orcamento, avulso, prospectNome, form]);

  // Ao criar, sugere "Condição de pagamento" = a cadastrada no cliente,
  // acompanhando o cliente escolhido enquanto o vendedor não mexer
  // manualmente no campo.
  const [condicaoPagamentoTocada, setCondicaoPagamentoTocada] = useState(false);
  const condicaoPagamentoDoCliente = clienteSelecionadoQuery.data?.condicaoPagamentoId;
  useEffect(() => {
    if (!orcamento && !condicaoPagamentoTocada && clienteSelecionadoQuery.data) {
      form.setValue("condicaoPagamentoId", condicaoPagamentoDoCliente ?? null);
    }
  }, [orcamento, condicaoPagamentoTocada, clienteSelecionadoQuery.data, condicaoPagamentoDoCliente, form]);

  // A lista de condições só traz as ativas e exige permissão de cadastro: soma a
  // condição do cadastro do cliente, para o campo não ficar em branco quando
  // ela está inativa ou o vendedor não enxerga a lista.
  // O mesmo vale para a condição já gravada no orçamento, que pode ter sido
  // desabilitada depois — o campo não pode aparecer vazio ao editar.
  const condicaoDoCliente = clienteSelecionadoQuery.data?.condicaoPagamento;
  const condicaoGravada = orcamento?.condicaoPagamento;
  type OpcaoCondicao = {
    id: string;
    codigoErp?: string | null;
    descricao: string;
    acrescimoFinanceiro?: number | null;
    valorMinimo?: number | null;
  };
  const opcoesCondicaoComCliente = [condicaoGravada, condicaoDoCliente].reduce<
    OpcaoCondicao[]
  >(
    (lista, extra) =>
      extra && !lista.some((c) => c.id === extra.id)
        ? [
            {
              id: extra.id,
              codigoErp: extra.codigoErp,
              descricao: extra.descricao,
              acrescimoFinanceiro: extra.acrescimoFinanceiro,
              valorMinimo: extra.valorMinimo,
            },
            ...lista,
          ]
        : lista,
    opcoesCondicao,
  );
  // "código - descrição (acréscimo, mínimo)" — decisão do usuário, 2026-11-19.
  const rotuloCondicao = (c: OpcaoCondicao) => {
    const extras = [
      c.acrescimoFinanceiro ? `+${percentual(c.acrescimoFinanceiro)}` : null,
      c.valorMinimo ? `mín. ${moeda(c.valorMinimo)}` : null,
    ].filter(Boolean);
    const base = c.codigoErp ? `${c.codigoErp} - ${c.descricao}` : c.descricao;
    return extras.length ? `${base} (${extras.join(", ")})` : base;
  };

  // Tabela de preços: começa a do cadastro do cliente; só dá para trocar se o
  // parâmetro ORCAMENTO_ALTERA_TABELA_PRECO permitir (o servidor também barra).
  const tabelaClienteQuery = useQuery({
    queryKey: ["orcamentos", "tabela-preco-cliente", clienteId, prospectMunicipio, prospectUf],
    queryFn: () =>
      apiFetch<TabelaPrecoDoCliente>("/orcamentos/tabela-preco-cliente", { query: quemConsulta }),
    enabled: podeOrcar,
  });
  const tabelaCliente = tabelaClienteQuery.data;
  const podeAlterarTabela = tabelaCliente?.podeAlterar ?? false;
  const tabelaPrecoId = form.watch("tabelaPrecoId") ?? null;
  const tabelaAplicadaPara = useRef<string | null>(null);
  const chaveTabela = clienteId || `avulso:${prospectUf}:${prospectMunicipio}`;
  useEffect(() => {
    if (!tabelaCliente || tabelaAplicadaPara.current === chaveTabela) return;
    tabelaAplicadaPara.current = chaveTabela;
    // Edição do mesmo cliente mantém a tabela gravada (se houver). No avulso,
    // trocar a praça refaz a tabela só enquanto o orçamento não foi gravado.
    const mesmoCliente =
      orcamento && !copiando && (clienteId ? clienteId === orcamento.clienteId : !orcamento.clienteId);
    if (mesmoCliente && form.getValues("tabelaPrecoId")) return;
    form.setValue("tabelaPrecoId", tabelaCliente.tabelaPrecoId);
  }, [tabelaCliente, chaveTabela, clienteId, orcamento, copiando, form]);
  const opcoesTabela = [
    ...(tabelaCliente?.tabela ? [tabelaCliente.tabela] : []),
    ...(tabelaCliente?.opcoes ?? []),
  ].filter((t, i, arr) => arr.findIndex((x) => x.id === t.id) === i);
  // Só manda a tabela escolhida ao servidor quando a troca é permitida.
  const consultaTabela = () => (podeAlterarTabela && tabelaPrecoId ? { tabelaPrecoId } : {});

  // Ao editar, busca o saldo de estoque dos itens já salvos — só na primeira
  // carga (preco-produto não é chamado de novo pra vlrTabela/vlrUnitario,
  // que já vêm salvos no orçamento, só pro saldo de estoque atual).
  const [estoquePadraoAplicado, setEstoquePadraoAplicado] = useState(false);
  useEffect(() => {
    if (!orcamento || estoquePadraoAplicado) return;
    setEstoquePadraoAplicado(true);
    orcamento.itens.forEach((item, index) => {
      apiFetch<PrecoProdutoResposta>("/orcamentos/preco-produto", {
        query: orcamento.clienteId
          ? { clienteId: orcamento.clienteId, produtoId: item.produtoId }
          : {
              municipio: orcamento.prospectMunicipio ?? undefined,
              uf: orcamento.prospectUf ?? undefined,
              produtoId: item.produtoId,
            },
      })
        .then((resp) => {
          setInfoPorLinha((arr) =>
            arr.map((v, i) =>
              i === index
                ? {
                    ...(v ?? { vlrTabela: null }),
                    saldoEstoque: resp.saldoEstoque,
                    regra: resp.regraDesconto,
                  }
                : v,
            ),
          );
        })
        .catch(() => {
          // Sem saldo disponível — coluna Estoque fica em branco pra essa linha.
        });
    });
  }, [orcamento, estoquePadraoAplicado]);

  /**
   * Posição do cliente (mesma rota da tela Posição de Cliente): traz o resumo
   * de compras, os títulos em aberto e o cadastro com o bloqueio. É daqui que
   * saem o sinalizador de título ao lado do cliente e as advertências que não
   * dependem dos itens. A rota exige posicao-cliente.visualizar — sem essa
   * permissão a consulta falha e o formulário simplesmente não mostra esses
   * avisos, em vez de quebrar.
   */
  const posicaoQuery = useQuery({
    queryKey: ["clientes", clienteId, "posicao"],
    queryFn: () => apiFetch<PosicaoCliente>(`/clientes/${clienteId}/posicao`),
    enabled: !!clienteId,
    retry: false,
  });
  const posicao = posicaoQuery.data;

  const itensAtuais = form.watch("itens");
  const totalCalculado = itensAtuais.reduce(
    (acc, it) => acc + (it.quantidade || 0) * (it.vlrUnitario || 0),
    0,
  );

  // Acréscimo financeiro da condição de pagamento soma sobre o total dos
  // itens. Valor mínimo: salvar continua liberado, com advertência (decisão
  // do usuário, 2026-11-19); PDF, envio ao cliente e efetivação ficam travados
  // (2026-12-02) — o servidor recusa de todo jeito (valor-minimo-condicao.ts).
  const condicaoSelecionadaId = form.watch("condicaoPagamentoId");
  const condicaoSelecionada = opcoesCondicaoComCliente.find(
    (c) => c.id === condicaoSelecionadaId,
  );
  const percAcrescimoCondicao = condicaoSelecionada?.acrescimoFinanceiro || 0;
  const vlrAcrescimoCondicao = percAcrescimoCondicao
    ? Math.round(totalCalculado * (percAcrescimoCondicao / 100) * 100) / 100
    : 0;
  const totalComAcrescimo = totalCalculado + vlrAcrescimoCondicao;
  const abaixoDoMinimo = Boolean(
    condicaoSelecionada?.valorMinimo &&
      totalComAcrescimo < condicaoSelecionada.valorMinimo,
  );
  // Sem condição o ERP recusa o pedido: salvar pode, efetivar e enviar não
  // (2026-12-17). O servidor recusa de todo jeito. Avulso não vai ao ERP.
  const semCondicao = !avulso && !condicaoSelecionadaId;

  /**
   * Números derivados de cada linha (desconto praticado, prévia da comissão e
   * advertências), calculados uma vez só e consumidos pela tabela de Itens e
   * pela aba Advertências — as duas mostram o mesmo resultado.
   *
   * A comissão usa a mesma função do servidor (calculo-comissao, nos
   * contratos), então o número exibido é o que vai ser gravado.
   */
  const linhasCalculadas = itensAtuais.map((item, index) => {
    const info = infoPorLinha[index] ?? null;
    const vlrTabela = info?.vlrTabela ?? null;
    const vlrUnitario = item?.vlrUnitario || 0;
    const quantidade = item?.quantidade || 0;
    const desconto =
      vlrTabela != null && vlrTabela > 0 ? ((vlrTabela - vlrUnitario) / vlrTabela) * 100 : null;
    const regra = info?.regra ?? null;
    const comissao = calcularComissaoItem(
      regra,
      desconto,
      vendedorSelecionado?.percComissao ?? null,
    );
    const nivel = nivelDoDesconto(desconto, regra);
    const advertencias = advertenciasDaLinha(
      regra,
      desconto,
      nivel,
      quantidade,
      info?.saldoEstoque ?? null,
    );
    return {
      info,
      vlrTabela,
      vlrUnitario,
      quantidade,
      desconto,
      regra,
      comissao,
      nivel,
      advertencias,
      temCritico: advertencias.some((a) => a.nivel === "critico"),
    };
  });
  /**
   * Advertências que são do cliente, não de um item: títulos vencidos e
   * cadastro bloqueado. Nenhuma das duas impede salvar, gerar PDF ou efetivar
   * — são informação para o vendedor decidir.
   */
  const advertenciasDoCliente: Advertencia[] = [];
  const titulosVencidos = posicao?.titulos.filter((t) => t.status === "vencido") ?? [];
  if (posicao && posicao.resumo.totalTitulosVencido > 0) {
    advertenciasDoCliente.push({
      nivel: "critico",
      titulo: "Cliente com títulos vencidos",
      detalhe:
        `${moeda(posicao.resumo.totalTitulosVencido)} vencidos em ` +
        `${titulosVencidos.length} ${titulosVencidos.length === 1 ? "título" : "títulos"}` +
        (posicao.resumo.totalTitulosAberto > 0
          ? `, de ${moeda(posicao.resumo.totalTitulosAberto)} em aberto.`
          : "."),
    });
  }
  const dataBloqueioCliente = clienteSelecionadoQuery.data?.dataBloqueio ?? null;
  if (dataBloqueioCliente) {
    advertenciasDoCliente.push({
      nivel: "critico",
      titulo: "Cliente bloqueado",
      detalhe:
        `Bloqueado em ${dataBr(String(dataBloqueioCliente))}.` +
        (clienteSelecionadoQuery.data?.observacaoBloqueio
          ? ` Motivo: ${clienteSelecionadoQuery.data.observacaoBloqueio}`
          : ""),
    });
  }

  const textoAbaixoDoMinimo = `Total de ${moeda(totalComAcrescimo)} abaixo do mínimo de ${moeda(condicaoSelecionada?.valorMinimo)} da condição de pagamento. Pode salvar, mas PDF, envio ao cliente e efetivação ficam bloqueados até o total alcançar o mínimo ou a condição ser trocada.`;

  const totalAdvertencias =
    linhasCalculadas.reduce((n, l) => n + l.advertencias.length, 0) +
    advertenciasDoCliente.length +
    (abaixoDoMinimo ? 1 : 0);

  /**
   * Situação do cliente nos títulos em aberto, no mesmo código de cores da
   * Posição de Cliente: vermelho = vencido, azul = vence em até 7 dias, verde
   * = em aberto e não vencido. Sem título em aberto, não mostra nada.
   */
  const indicadorTitulo = (() => {
    if (!posicao) return null;
    const abertos = posicao.titulos.filter((t) => t.status !== "baixado");
    if (abertos.length === 0) return null;
    if (abertos.some((t) => t.status === "vencido")) {
      return { cor: "text-destructive", legenda: "Cliente tem título vencido" };
    }
    const seteDias = Date.now() + 7 * 24 * 60 * 60 * 1000;
    if (
      abertos.some((t) => t.vencimento && new Date(t.vencimento).getTime() <= seteDias)
    ) {
      return {
        cor: "text-blue-600 dark:text-blue-400",
        legenda: "Cliente tem título vencendo nos próximos 7 dias",
      };
    }
    return { cor: "text-success", legenda: "Cliente tem título em aberto, não vencido" };
  })();

  /**
   * Trava do desconto: linha que alcançou ou passou o "% Desc Máximo" da regra
   * exige autorização antes de gerar a proposta em PDF ou efetivar (aprovar).
   * A prévia aqui usa o mesmo cálculo do servidor — que é quem recusa de fato,
   * pelas rotas.
   */
  const exigeAutorizacao = linhasCalculadas.some((l) => l.comissao.acimaDoMaximo);
  const situacaoAutorizacao = registro
    ? autorizacaoDescontoSituacao(registro)
    : "nao_solicitada";
  const travadoPorDesconto = exigeAutorizacao && situacaoAutorizacao !== "autorizada";
  // Quem decidiu e por quê, para o aviso do topo (o histórico completo fica na
  // aba Aprovação e integração).
  const historicoDesconto = useHistoricoDesconto(registro?.id, exigeAutorizacao).data;
  const quemEPorque = (evento: "solicitada" | "autorizada" | "recusada") => {
    const e = ultimoEvento(historicoDesconto, evento);
    if (!e) return "";
    return `${e.por ? ` por ${e.por}` : ""}${e.justificativa ? ` — “${e.justificativa}”` : ""}`;
  };

  // Oportunidades do vendedor escolhido — só as ativas, mesmo critério do form de Atividade.
  const oportunidadesQuery = useQuery({
    queryKey: ["oportunidades", "select", vendedorId],
    queryFn: () =>
      apiFetch<{ data: Oportunidade[] }>("/oportunidades", {
        query: { vendedorId, pageSize: 100, ativo: true },
      }),
    enabled: !!vendedorId,
  });
  const opcoesOportunidade = oportunidadesQuery.data?.data ?? [];

  // Mix de produtos já comprados pelo cliente — alimenta a aba "Mix" (adicionar
  // ao orçamento) e a coluna "Última venda" da aba Itens. `paraOrcamento`:
  // segue o escopo do orçamento — vendedor que atende outras carteiras orça
  // cliente fora da própria carteira e precisa ver o mix dele.
  const mixQuery = useQuery({
    queryKey: ["clientes", clienteId, "mix"],
    queryFn: () =>
      apiFetch<PosicaoClienteMix[]>(`/clientes/${clienteId}/mix?paraOrcamento=true`),
    enabled: !!clienteId,
  });
  const mix = mixQuery.data ?? [];
  const mixPorProduto = new Map(mix.map((m) => [m.produtoId, m]));

  // Sugestão de compra já calculada para o cliente — mesma leitura da aba
  // Sugestão da Posição de Cliente (mesma queryKey, reaproveita o cache).
  // A aba é para todo vendedor descobrir o que oferecer ao cliente: basta ter
  // acesso ao orçamento, sem a tela de Sugestão de compra (Gerencial).
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const podeVerSugestao =
    hasPermission("sugestao-compra", "visualizar") ||
    hasPermission("orcamentos", "visualizar");
  // Busca e ordenação da aba Sugestão, no cliente como as do Mix.
  const [sugestaoBusca, setSugestaoBusca] = useState("");
  const [sugestaoSort, setSugestaoSort] = useState<{
    campo: "codigoErp" | "descricao" | "precoTabelaCliente" | "motivo" | null;
    ordem: "asc" | "desc";
  }>({ campo: null, ordem: "asc" });
  const ordenarSugestao = (campo: NonNullable<typeof sugestaoSort.campo>) =>
    setSugestaoSort((atual) =>
      atual.campo === campo
        ? { campo, ordem: atual.ordem === "asc" ? "desc" : "asc" }
        : { campo, ordem: "asc" },
    );
  const sugestaoQuery = useQuery({
    queryKey: ["sugestao-compra", "calculada", clienteId],
    queryFn: () =>
      apiFetch<SugestaoCompraCalculada>(
        `/sugestao-compra/cliente/${clienteId}/calculada?paraOrcamento=true`,
      ),
    enabled: !!clienteId && podeVerSugestao,
  });
  // Orçamento avulso de um lead: não há cliente, mas há o CNAE do lead — a
  // sugestão é a mesma da ficha dele, calculada na hora (07/12/2026).
  const leadIdSugestao = !clienteId && avulso ? (form.watch("leadId") ?? null) : null;
  const sugestaoLeadQuery = useQuery({
    queryKey: ["lead-sugestao", leadIdSugestao],
    queryFn: () => apiFetch<LeadSugestao>(`/leads/${leadIdSugestao}/sugestao`),
    enabled: !!leadIdSugestao && podeVerSugestao,
    staleTime: 10 * 60_000,
  });
  const sugestaoAtual = leadIdSugestao ? sugestaoLeadQuery : sugestaoQuery;
  const temAlvoSugestao = !!clienteId || !!leadIdSugestao;
  const sugestoes: SugestaoCompraCalculadaItem[] = sugestaoAtual.data?.itens ?? [];
  // "Calcular agora" quando a aba está vazia (04/12/2026): a sugestão vem do
  // lote, e cliente que ficou fora dele (CNAE novo, lote não rodado) deixava
  // a aba vazia sem saída para o vendedor. Mesma regra e mesmo endpoint da
  // aba da Posição de Cliente: quem acessa a Posição (ou tem
  // sugestao-compra.cadastrar) calcula para um cliente da própria carteira.
  const podeCalcularSugestao =
    hasPermission("sugestao-compra", "cadastrar") ||
    hasPermission("posicao-cliente", "visualizar");
  const calcularSugestao = useMutation({
    mutationFn: () =>
      apiFetch<{ sugestoesGravadas: number; aviso?: string | null }>(
        `/sugestao-compra/cliente/${clienteId}/gerar`,
        { method: "POST", body: {} },
      ),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({
        queryKey: ["sugestao-compra", "calculada", clienteId],
      });
      if (r.aviso) toast.info(r.aviso);
      else if (r.sugestoesGravadas === 0)
        toast.info("O cálculo não encontrou produto para sugerir a este cliente.");
      else toast.success(`${r.sugestoesGravadas} sugestão(ões) calculada(s)`);
    },
    onError: (e) =>
      toast.error(e instanceof ApiError ? e.message : "Não foi possível calcular a sugestão"),
  });
  const termoSugestao = sugestaoBusca.trim().toLowerCase();
  const sugestoesVisiveis = sugestoes
    .filter(
      (s) =>
        !termoSugestao ||
        s.codigoErp.toLowerCase().includes(termoSugestao) ||
        s.descricao.toLowerCase().includes(termoSugestao) ||
        (s.motivo ?? "").toLowerCase().includes(termoSugestao),
    )
    .sort((a, b) => {
      const campo = sugestaoSort.campo;
      if (!campo) return 0;
      const va = a[campo];
      const vb = b[campo];
      // Vazio sempre por último, nas duas direções.
      if (va == null || va === "") return vb == null || vb === "" ? 0 : 1;
      if (vb == null || vb === "") return -1;
      const c =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : String(va).localeCompare(String(vb), "pt-BR", { numeric: true });
      return sugestaoSort.ordem === "asc" ? c : -c;
    });

  const integracao = registro ? situacaoIntegracao(registro) : null;
  const diferencas = registro?.itensErp ? diferencasPedido(registro) : null;

  // Proposta em PDF — só pra orçamento já salvo: os itens só carregam produto
  // (código/descrição/unidade) e total consolidado depois de gravados.
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const baixarPdf = async () => {
    if (!registro) return;
    if (travadoPorDesconto) {
      toast.error(
        "Desconto igual ou acima do máximo da regra — é preciso autorizar antes de gerar o PDF",
      );
      return;
    }
    if (abaixoDoMinimo) {
      toast.error("Total abaixo do valor mínimo da condição de pagamento — não é possível gerar o PDF");
      return;
    }
    setGerandoPdf(true);
    try {
      // O arquivo é montado no servidor (era no navegador, com jsPDF): é o
      // mesmo PDF que a conversa do WhatsApp anexa, e a rota já registra a
      // emissão no histórico do orçamento/cliente.
      await apiDownload(
        `/orcamentos/${registro.id}/pdf`,
        `orcamento-${numeroOrcamento(registro)}.pdf`,
      );
      void queryClient.invalidateQueries({ queryKey: ["atividades"] });
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Não foi possível gerar o PDF do orçamento",
      );
    } finally {
      setGerandoPdf(false);
    }
  };

  /**
   * Autorização de desconto em duas etapas: o vendedor solicita (abre a
   * pendência na agenda do supervisor) e quem tem permissão de aprovar libera.
   * Enquanto não houver liberação, PDF e efetivação ficam travados.
   */
  const [acaoAutorizacao, setAcaoAutorizacao] = useState(false);
  // Liberar exige justificativa: o superior escreve o motivo num diálogo.
  const [liberandoDesconto, setLiberandoDesconto] = useState<"solicitar" | "autorizar" | "recusar" | null>(null);
  // Pedido aberto logo depois de salvar (ver salvar): o diálogo explica que o
  // orçamento já foi gravado e, se era "Salvar e fechar", fecha ao terminar —
  // pedindo ou não.
  const [pedidoAposSalvar, setPedidoAposSalvar] = useState<{ fechar: boolean } | null>(null);
  const fecharDialogoDesconto = () => {
    setLiberandoDesconto(null);
    setJustificativaDesconto("");
    if (pedidoAposSalvar?.fechar) onClose();
    setPedidoAposSalvar(null);
  };
  const [justificativaDesconto, setJustificativaDesconto] = useState("");
  const chamarAutorizacao = async (
    rota: "solicitar-autorizacao-desconto" | "autorizar-desconto" | "recusar-desconto",
    justificativa?: string,
  ) => {
    if (!registro) return;
    setAcaoAutorizacao(true);
    try {
      const atualizado = await apiFetch<Orcamento>(`/orcamentos/${registro.id}/${rota}`, {
        method: "POST",
        ...(justificativa ? { body: { justificativa } } : {}),
      });
      setSalvoNaSessao(atualizado);
      fecharDialogoDesconto();
      void queryClient.invalidateQueries({ queryKey: ["atividades"] });
      void queryClient.invalidateQueries({ queryKey: ["orcamentos"] });
      toast.success(
        rota === "autorizar-desconto"
          ? "Desconto autorizado — PDF e efetivação liberados"
          : rota === "recusar-desconto"
            ? "Desconto recusado — o vendedor foi avisado"
            : "Autorização solicitada ao supervisor",
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Não foi possível concluir a ação",
      );
    } finally {
      setAcaoAutorizacao(false);
    }
  };

  /**
   * Recusado pelo ERP, sem pedido: o vendedor reabre o orçamento (volta a
   * rascunho), corrige e efetiva de novo — ele volta à fila do ERP com o
   * mesmo número. O servidor confere tudo de novo (reabrirAposErroErp).
   */
  const podeReabrirErroErp =
    !!registro &&
    registro.status === "aprovado" &&
    !!registro.erroIntegracao &&
    !registro.codigoErp &&
    !registro.situacaoErp &&
    registro.origem !== "erp" &&
    !registro.somenteVisualizar &&
    hasPermission("orcamentos", "editar");
  const [reabrindo, setReabrindo] = useState(false);
  const reabrirErroErp = async () => {
    if (!registro) return;
    setReabrindo(true);
    try {
      const atualizado = await apiFetch<Orcamento>(`/orcamentos/${registro.id}/reabrir`, {
        method: "POST",
      });
      setSalvoNaSessao(atualizado);
      form.setValue("status", atualizado.status);
      setAba("orcamento");
      void queryClient.invalidateQueries({ queryKey: ["atividades"] });
      void queryClient.invalidateQueries({ queryKey: ["orcamentos"] });
      toast.success("Orçamento reaberto — corrija, salve e efetive de novo para reenviar ao ERP");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Não foi possível reabrir o orçamento");
    } finally {
      setReabrindo(false);
    }
  };

  // Busca/ordenação da aba Mix acontecem no cliente: a rota devolve o mix
  // inteiro de uma vez (sem paginação), então não vale ida ao servidor.
  const [mixBusca, setMixBusca] = useState("");
  const [mixSortBy, setMixSortBy] = useState<MixSortKey>("ultimaCompra");
  const [mixSortOrder, setMixSortOrder] = useState<"asc" | "desc">("desc");
  const ordenarMix = (key: MixSortKey) => {
    if (mixSortBy !== key) {
      setMixSortBy(key);
      setMixSortOrder("asc");
    } else {
      setMixSortOrder(mixSortOrder === "asc" ? "desc" : "asc");
    }
  };
  const [mixSituacao, setMixSituacao] = useState<"todos" | "ativos" | "inativos">("todos");
  const termoMix = mixBusca.trim().toLowerCase();
  const mixVisivel = [...mix]
    .filter(
      (m) =>
        (mixSituacao === "todos" || m.ativo === (mixSituacao === "ativos")) &&
        (!termoMix ||
          m.codigoErp.toLowerCase().includes(termoMix) ||
          m.descricao.toLowerCase().includes(termoMix)),
    )
    .sort((a, b) => compararMix(a, b, mixSortBy, mixSortOrder));
  // Larguras arrastáveis das tabelas de Mix e Sugestão, lembradas no navegador
  // (16/11/2026).
  const colunasMix = useLargurasColunas("orcamento:mix:larguras", {
    acao: 44,
    codigo: 100,
    descricao: 320,
    compra: 120,
    preco: 110,
    desconto: 110,
    tabela: 110,
    situacao: 100,
  });
  const colunasSugestao = useLargurasColunas("orcamento:sugestao:larguras", {
    acao: 44,
    codigo: 100,
    descricao: 300,
    tabela: 120,
    motivo: 320,
  });

  const adicionarItem = () => {
    linhas.append({ produtoId: "", quantidade: 1, vlrUnitario: 0 });
    setInfoPorLinha((arr) => [...arr, null]);
  };
  const removerItem = (index: number) => {
    linhas.remove(index);
    setInfoPorLinha((arr) => arr.filter((_, i) => i !== index));
  };

  /** Editar o desconto (%) recalcula o preço unitário a partir do preço de tabela. */
  const aplicarDesconto = (index: number, percentual: number) => {
    const vlrTabela = infoPorLinha[index]?.vlrTabela;
    if (vlrTabela == null) return;
    const novoPreco = Math.round(vlrTabela * (1 - percentual / 100) * 100) / 100;
    form.setValue(`itens.${index}.vlrUnitario`, novoPreco);
  };

  /**
   * Item de orçamento precisa de preço maior que zero na tabela do orçamento
   * (decisão do usuário, 01/12/2026). O seletor já só lista produto com preço;
   * Mix e Sugestão passam por aqui, e o servidor recusa o que escapar.
   */
  const temPreco = (vlrTabela: number | null | undefined): vlrTabela is number =>
    vlrTabela != null && vlrTabela > 0;
  const avisarSemPreco = (rotulo: string) =>
    toast.error(`${rotulo} não tem preço na tabela do orçamento — não pode entrar no orçamento.`);

  // Trocou a tabela: refaz o preço de todas as linhas por ela.
  const trocarTabela = async (novaId: string) => {
    form.setValue("tabelaPrecoId", novaId);
    const itens = form.getValues("itens");
    if (!podeOrcar || itens.length === 0) return;
    const respostas = await Promise.all(
      itens.map((i) =>
        apiFetch<PrecoProdutoResposta>("/orcamentos/preco-produto", {
          query: { ...quemConsulta, produtoId: i.produtoId, tabelaPrecoId: novaId },
        }).catch(() => null),
      ),
    );
    let semPreco = 0;
    respostas.forEach((resp, idx) => {
      if (temPreco(resp?.vlrTabela)) {
        form.setValue(`itens.${idx}.vlrUnitario`, resp.vlrTabela);
      } else {
        // Sem preço na tabela nova: zera a linha, e o vendedor remove o item
        // (o servidor não grava orçamento com item sem preço).
        form.setValue(`itens.${idx}.vlrUnitario`, 0);
        semPreco++;
      }
    });
    setInfoPorLinha((arr) =>
      arr.map((v, i) =>
        v
          ? {
              ...v,
              vlrTabela: respostas[i]?.vlrTabela ?? null,
              regra: respostas[i]?.regraDesconto ?? v.regra,
            }
          : v,
      ),
    );
    if (semPreco > 0) {
      toast.error(
        `${semPreco} ${semPreco === 1 ? "item não tem" : "itens não têm"} preço na tabela escolhida — remova ${semPreco === 1 ? "o item" : "os itens"} para salvar.`,
      );
    } else {
      toast.success("Preços refeitos pela tabela escolhida");
    }
  };

  const onSelecionarProduto = async (index: number, produto: Produto | null) => {
    if (!produto) return;
    const produtoLabel = `${produto.codigoErp} — ${produto.descricao}`;
    if (!podeOrcar) {
      form.setValue(`itens.${index}.produtoId`, produto.id);
      return;
    }
    let resp: PrecoProdutoResposta;
    try {
      resp = await apiFetch<PrecoProdutoResposta>("/orcamentos/preco-produto", {
        query: { ...quemConsulta, produtoId: produto.id, ...consultaTabela() },
      });
    } catch {
      toast.error(`Não foi possível consultar o preço de ${produtoLabel}.`);
      return;
    }
    if (!temPreco(resp.vlrTabela)) {
      avisarSemPreco(produtoLabel);
      return;
    }
    form.setValue(`itens.${index}.produtoId`, produto.id);
    form.setValue(`itens.${index}.vlrUnitario`, resp.vlrTabela);
    setInfoPorLinha((arr) =>
      arr.map((v, i) =>
        i === index
          ? {
              vlrTabela: resp.vlrTabela,
              saldoEstoque: resp.saldoEstoque,
              regra: resp.regraDesconto,
              produtoLabel,
            }
          : v,
      ),
    );
  };

  /**
   * Adiciona um item a partir da aba Mix, respeitando o % da última venda:
   * reaplica o desconto praticado na última compra (ultimoDesconto) sobre o
   * preço de tabela vigente hoje. Sem preço na tabela, não entra.
   */
  const adicionarDoMix = (produto: PosicaoClienteMix) =>
    adicionarProduto({
      produtoId: produto.produtoId,
      codigoErp: produto.codigoErp,
      descricao: produto.descricao,
      ultimoDesconto: produto.ultimoDesconto,
    });

  /**
   * Item vindo da Sugestão de compra: o cliente nunca comprou o produto, então
   * não há desconto anterior a reaplicar — entra pelo preço da tabela.
   */
  const adicionarDaSugestao = (item: SugestaoCompraCalculadaItem) =>
    adicionarProduto({
      produtoId: item.produtoId,
      codigoErp: item.codigoErp,
      descricao: item.descricao,
      ultimoDesconto: null,
    });

  /**
   * Consulta o preço na tabela do orçamento **antes** de incluir a linha: sem
   * preço maior que zero, o item não entra.
   */
  const adicionarProduto = async (produto: {
    produtoId: string;
    codigoErp: string;
    descricao: string;
    ultimoDesconto: number | null;
  }) => {
    if (itensAtuais.some((it) => it.produtoId === produto.produtoId)) {
      toast.info("Produto já está nos itens do orçamento");
      return;
    }
    const produtoLabel = `${produto.codigoErp} — ${produto.descricao}`;
    if (!podeOrcar) {
      toast.error("Escolha o cliente antes de adicionar itens.");
      return;
    }
    let resp: PrecoProdutoResposta;
    try {
      resp = await apiFetch<PrecoProdutoResposta>("/orcamentos/preco-produto", {
        query: { ...quemConsulta, produtoId: produto.produtoId, ...consultaTabela() },
      });
    } catch {
      toast.error(`Não foi possível consultar o preço de ${produtoLabel}.`);
      return;
    }
    if (!temPreco(resp.vlrTabela)) {
      avisarSemPreco(produtoLabel);
      return;
    }
    const vlrTabela = resp.vlrTabela;
    const vlrUnitario =
      produto.ultimoDesconto != null
        ? Math.round(vlrTabela * (1 - produto.ultimoDesconto / 100) * 100) / 100
        : vlrTabela;
    linhas.append({ produtoId: produto.produtoId, quantidade: 1, vlrUnitario });
    setInfoPorLinha((arr) => [
      ...arr,
      {
        vlrTabela,
        saldoEstoque: resp.saldoEstoque,
        regra: resp.regraDesconto,
        produtoLabel,
      },
    ]);
    toast.success("Item adicionado ao orçamento");
  };

  /**
   * Grava o orçamento e, quando `fechar` é false, permanece no formulário com
   * o registro recém-salvo — é o que permite cadastrar e emitir o PDF / abrir
   * as abas de Histórico e Integração sem sair da tela.
   *
   * A resposta do POST/PATCH é o próprio orçamento (com itens e total já
   * consolidados pelo servidor); useResourceMutations não é tipado no retorno,
   * daí o cast.
   */
  const salvar = async (values: OrcamentoCreate, fechar: boolean) => {
    if (retornoAlemDaValidade) {
      toast.error("A data de retorno não pode ser posterior à validade do orçamento.");
      return;
    }
    try {
      const salvo = registro
        ? ((await update.mutateAsync({ id: registro.id, input: values })) as Orcamento)
        : ((await create.mutateAsync(values)) as Orcamento);
      setSalvoNaSessao(salvo);
      setCopiando(false);
      setAlteradoPeloUsuario(false);
      setItensAoSalvar(values.itens.length);
      // A data de retorno gera/atualiza uma Atividade de acompanhamento no
      // backend — sem invalidar, a aba Histórico e a Agenda ficariam com o
      // cache anterior.
      void queryClient.invalidateQueries({ queryKey: ["atividades"] });
      toast.success(registro ? "Orçamento atualizado" : "Orçamento cadastrado");
      if (abaixoDoMinimo) toast.warning(textoAbaixoDoMinimo, { duration: 10000 });
      // Desconto acima do máximo ainda sem pedido: já oferece o pedido de
      // liberação aqui, em vez de o vendedor ter de voltar ao orçamento para
      // justificar. Quem pode autorizar não precisa pedir; recusado também
      // pergunta de novo, porque o pedido anterior foi encerrado.
      const precisaPedir =
        exigeAutorizacao &&
        !podeAutorizarDesconto &&
        salvo.status !== "aprovado" &&
        autorizacaoDescontoSituacao(salvo) === "nao_solicitada";
      if (precisaPedir) {
        setPedidoAposSalvar({ fechar });
        setLiberandoDesconto("solicitar");
        return;
      }
      if (fechar) onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erro ao salvar orçamento");
    }
  };

  /**
   * Clicar em Salvar sem passar na validação não fazia nada: o formulário só
   * marcava os campos, e os erros de item (quantidade, produto) não têm onde
   * aparecer na tabela — dava a impressão de botão travado. Aqui o motivo vira
   * um aviso na tela, dizendo qual linha está impedindo.
   */
  const avisarInvalido = (erros: FieldErrors<OrcamentoCreate>) => {
    const itensComErro = Array.isArray(erros.itens)
      ? erros.itens
          .map((erro, i) => (erro ? i + 1 : null))
          .filter((i): i is number => i !== null)
      : [];
    if (itensComErro.length > 0) {
      toast.error(
        `Revise ${itensComErro.length === 1 ? "o item" : "os itens"} ${itensComErro.join(", ")} ` +
          "da aba Itens: produto e quantidade (número inteiro maior que zero) são obrigatórios.",
      );
      return;
    }
    const primeiro = Object.values(erros).find(
      (e) => e && typeof e === "object" && "message" in e && e.message,
    ) as { message?: string } | undefined;
    toast.error(primeiro?.message ?? "Revise os campos destacados antes de salvar.");
  };

  /**
   * Copia o orçamento para um novo cadastro: mantém cliente, vendedor e itens
   * já carregados no formulário, reinicia a validade (hoje + diasValidade do
   * parâmetro de sistema) e volta o status pra rascunho. É o caminho para
   * reaproveitar um orçamento vencido, que não pode mais ser alterado.
   */
  const copiar = () => {
    setCopiando(true);
    setSalvoNaSessao(null);
    form.setValue("status", "rascunho");
    // A ordem de compra é de um pedido só: o novo orçamento começa sem ela.
    form.setValue("pedidoCompraCliente", "");
    if (diasValidade != null) {
      const validade = new Date();
      validade.setDate(validade.getDate() + diasValidade);
      form.setValue("dataValidade", validade);
      if (!retornoTocado) {
        form.setValue("dataRetorno", inputToDateTime(`${dateToInput(validade)}T09:00`));
      }
    }
    toast.info("Cópia iniciada — revise os dados e salve para gerar um novo orçamento.");
  };

  // "Copiar" no menu da listagem: abre direto na cópia, o mesmo caminho do
  // botão. Uma vez só — salvar a cópia não pode disparar outra.
  const copiaIniciada = useRef(false);
  useEffect(() => {
    if (!iniciarCopia || !orcamento || copiaIniciada.current) return;
    copiaIniciada.current = true;
    copiar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iniciarCopia, orcamento]);

  /**
   * Tudo o que uma linha de item precisa para ser desenhada — o mesmo cálculo
   * serve à tabela (computador) e ao cartão (celular).
   */
  const dadosLinha = (index: number) => {
    const calc = linhasCalculadas[index];
    const info = calc?.info ?? infoPorLinha[index] ?? null;
    const produtoId = itensAtuais[index]?.produtoId;
    const quantidade = calc?.quantidade ?? 0;
    const vlrUnitario = calc?.vlrUnitario ?? 0;
    const vlrTabela = calc?.vlrTabela ?? null;
    const desconto = calc?.desconto ?? null;
    const mixInfo = produtoId ? mixPorProduto.get(produtoId) : undefined;
    const ultimaVenda = mixInfo?.ultimaCompra ?? null;
    const ultimoPreco = mixInfo?.ultimoPrecoUnitario ?? null;
    const regraDaLinha = calc?.regra ?? null;
    const comissao = calc?.comissao;
    const advertencias = calc?.advertencias ?? [];
    const nivel = calc?.nivel ?? null;
    // A escala do desconto manda no ícone; um problema
    // crítico de estoque puxa para vermelho quando a
    // escala estaria em verde/azul/amarelo — o único
    // sinal mais forte que o vermelho é o preto da faixa
    // de aprovação.
    const corSinal =
      nivel?.chave === "faixa-aprovacao"
        ? nivel.corIcone
        : calc?.temCritico
          ? "text-destructive"
          : (nivel?.corIcone ??
            (advertencias.length > 0 ? "text-amber-500" : null));
    const IconeSinal =
      nivel?.chave === "normal"
        ? CircleCheck
        : nivel?.chave === "acima-tabela"
          ? Info
          : TriangleAlert;
    const textoVermelho =
      nivel?.textoVermelho === true ? "text-destructive" : "";
    return {
      calc,
      info,
      produtoId,
      quantidade,
      vlrUnitario,
      vlrTabela,
      desconto,
      mixInfo,
      ultimaVenda,
      ultimoPreco,
      regraDaLinha,
      comissao,
      advertencias,
      nivel,
      corSinal,
      IconeSinal,
      textoVermelho,
    };
  };

  return (
    <Card>
      <form
        id="orcamento-form"
        data-tour="orcamento-form"
        onSubmit={form.handleSubmit((v) => salvar(v, true), avisarInvalido)}
        noValidate
      >
        <CardContent>
          {/* Recusado pelo ERP: o motivo, já traduzido, e o caminho para
              corrigir sem precisar copiar. */}
          {bloqueado && registro?.erroIntegracao && !registro.codigoErp && !registro.situacaoErp && registro.origem !== "erp" && !registro.somenteVisualizar ? (
            <div className="mb-3 space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
              <p className="font-medium text-destructive">
                Recusado pelo ERP: {tratarErroErp(registro.erroIntegracao).resumo}
              </p>
              <p className="text-muted-foreground">
                {podeReabrirErroErp
                  ? "Reabra o orçamento para corrigir e efetivar de novo — ele volta para o ERP com o mesmo número. Ou use “Copiar” para gerar um novo."
                  : "Use “Copiar” para gerar um novo. O retorno completo está na aba “Aprovação e integração”."}
              </p>
              {podeReabrirErroErp && (
                <Button
                  type="button"
                  size="sm"
                  disabled={reabrindo}
                  onClick={() => void reabrirErroErp()}
                >
                  <RotateCcw className="size-3.5" />
                  {reabrindo ? "Reabrindo..." : "Reabrir para correção"}
                </Button>
              )}
            </div>
          ) : bloqueado && (
            <p data-tour="orcamento-bloqueio" className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
              {registro?.somenteVisualizar
                ? "Orçamento de outro vendedor para um cliente da sua carteira — só para consulta. Use “Copiar” para gerar um novo a partir dele."
                : registro?.origem === "erp"
                ? "Pedido digitado no ERP — histórico, só para acompanhar. A situação e as notas vêm do ERP. Use “Copiar” para gerar um novo orçamento a partir dele."
                : registro?.status === "expirado"
                ? "Orçamento vencido — não pode ser alterado nem efetivado. Use “Copiar” para gerar um novo com a validade reiniciada."
                : registro?.situacaoErp === "cancelado"
                  ? "Pedido cancelado no ERP — o orçamento não pode mais ser alterado. Use “Copiar” para gerar um novo."
                  : registro?.erroIntegracao && !registro.codigoErp
                    ? "Recusado pelo ERP — o orçamento não pode mais ser alterado. Veja o motivo na aba “Aprovação e integração” e use “Copiar” para gerar um novo."
                    : "Orçamento aprovado — não pode mais ser alterado."}
            </p>
          )}

          {registro && <OrcamentoTrilhaEntrega key={registro.id} registro={registro} />}

          {/* Efetivado para cliente cadastrado na plataforma que o ERP ainda
              não importou: o pedido espera fora da fila (decisão de 21/11/2026). */}
          {registro?.status === "aprovado" &&
            !registro.codigoErp &&
            registro.cliente &&
            !registro.cliente.chave && (
              <p className="mb-3 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-700 dark:text-sky-400">
                Efetivado — aguardando o ERP cadastrar o cliente. O pedido segue para o ERP assim
                que o cadastro do cliente for enviado e o ERP devolver o código.
              </p>
            )}

          {/* Trava do desconto acima do máximo: o vendedor continua salvando,
              mas PDF e efetivação só depois da autorização. */}
          {exigeAutorizacao && (
            <div
              data-tour="orcamento-autorizacao"
              className={`mb-3 flex flex-col gap-2 rounded-lg border px-3 py-2 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 ${
                situacaoAutorizacao === "autorizada"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "border-destructive/40 bg-destructive/10 text-destructive"
              }`}
            >
              {/* Ícone e texto juntos; os botões descem para a linha de baixo no celular. */}
              <div className="flex min-w-0 flex-1 items-start gap-2">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 flex-1">
                {situacaoAutorizacao === "autorizada"
                  ? `Desconto autorizado em ${dataHoraBr(registro?.descontoAutorizadoEm ?? null)}${quemEPorque("autorizada")}. PDF e efetivação liberados.`
                  : situacaoAutorizacao === "pendente"
                    ? `Autorização solicitada em ${dataHoraBr(registro?.descontoSolicitadoEm ?? null)}${quemEPorque("solicitada")}. Aguardando liberação — PDF e efetivação seguem bloqueados.`
                    : registro?.descontoRecusaMotivo
                      ? `Desconto recusado em ${dataHoraBr(registro.descontoRecusadoEm ?? null)}${ultimoEvento(historicoDesconto, "recusada")?.por ? ` por ${ultimoEvento(historicoDesconto, "recusada")?.por}` : ""}: ${registro.descontoRecusaMotivo}`
                      : "Há item com desconto igual ou acima do máximo da regra. PDF e efetivação ficam bloqueados até a autorização."}
              </span>
              </div>
              {registro && situacaoAutorizacao === "nao_solicitada" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={acaoAutorizacao}
                  onClick={() => setLiberandoDesconto("solicitar")}
                >
                  Solicitar autorização
                </Button>
              )}
              {registro && situacaoAutorizacao !== "autorizada" && podeAutorizarDesconto && (
                <Button
                  type="button"
                  size="sm"
                  disabled={acaoAutorizacao}
                  onClick={() => setLiberandoDesconto("autorizar")}
                >
                  Autorizar desconto
                </Button>
              )}
              {/* Mesma condição do Autorizar: quem pode liberar pode recusar,
                  com ou sem pedido do vendedor. */}
              {registro && situacaoAutorizacao !== "autorizada" && podeAutorizarDesconto && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={acaoAutorizacao}
                  onClick={() => setLiberandoDesconto("recusar")}
                >
                  Recusar
                </Button>
              )}
              {!registro && (
                <span className="text-xs opacity-90">
                  Salve o orçamento para solicitar a autorização.
                </span>
              )}
            </div>
          )}
          {/* Aprovado/vencido: a trava (fieldset disabled) fica só no que
              edita — Orçamento, Itens e o "adicionar" do Mix. Envolver as
              abas inteiras desativava também os botões das abas, e não dava
              nem para consultar os itens. */}
          <Tabs value={aba} onValueChange={setAba}>
            {/* No celular as abas quebram em linhas: rolando para o lado (o
                padrão do TabsList, com a barra escondida) parecia que só
                existiam as primeiras. */}
            <TabsList
              data-tour="orcamento-abas"
              className="max-sm:h-auto! max-sm:w-full max-sm:flex-wrap max-sm:gap-0.5 max-sm:*:h-7!"
            >
              <TabsTrigger value="orcamento">Orçamento</TabsTrigger>
              <TabsTrigger data-tour="orcamento-itens" value="itens">Itens ({linhas.fields.length})</TabsTrigger>
              <TabsTrigger data-tour="orcamento-mix" value="mix">Mix de produtos ({mix.length})</TabsTrigger>
              {podeVerSugestao && (
                <TabsTrigger value="sugestao">Sugestão ({sugestoes.length})</TabsTrigger>
              )}
              <TabsTrigger data-tour="orcamento-advertencias" value="advertencias">
                <span className="flex items-center gap-1.5">
                  {totalAdvertencias > 0 && (
                    <TriangleAlert
                      className={`size-3.5 ${
                        linhasCalculadas.some((l) => l.temCritico)
                          ? "text-destructive"
                          : "text-amber-500"
                      }`}
                    />
                  )}
                  Advertências ({totalAdvertencias})
                </span>
              </TabsTrigger>
              {/* O histórico é do cliente, então já vale antes de gravar. Já
                  aprovação/integração só existe depois (status, codigoErp e
                  auditoria vêm do servidor). */}
              {(registro || clienteId) && <TabsTrigger data-tour="orcamento-historico" value="historico">Histórico</TabsTrigger>}
              {registro && <TabsTrigger data-tour="orcamento-integracao" value="integracao">Aprovação e integração</TabsTrigger>}
            </TabsList>

            <TabsContent value="orcamento" asChild>
            <fieldset disabled={bloqueado} className="m-0 min-w-0 space-y-4 border-0 p-0 pt-3">
            <FieldGroup>
            {/* O título não é campo de tela: ele existe para nomear o
                orçamento na Agenda e no histórico do cliente, e é montado a
                partir do cliente escolhido (ver o efeito que o preenche).
                Pedir para o vendedor digitá-lo só criava um rótulo a mais
                para preencher. O erro continua visível caso o servidor recuse
                — sem o campo, ninguém entenderia a recusa. */}
            {form.formState.errors.titulo ? (
              <FieldError errors={[form.formState.errors.titulo]} />
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field data-tour="orcamento-cliente" data-invalid={!!form.formState.errors.clienteId}>
                <FieldLabel htmlFor="clienteId">
                  Cliente
                  {/* Mesmo sinalizador de título da Posição de Cliente — a cor
                      diz a pior situação entre os títulos em aberto. */}
                  {indicadorTitulo && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className={`ml-1 font-bold ${indicadorTitulo.cor}`}>$</span>
                      </TooltipTrigger>
                      <TooltipContent>{indicadorTitulo.legenda}</TooltipContent>
                    </Tooltip>
                  )}
                </FieldLabel>
                {avulso ? (
                  <Input
                    id="prospectNome"
                    placeholder="Nome ou razão social do interessado"
                    maxLength={150}
                    {...form.register("prospectNome")}
                  />
                ) : (
                  <ClienteCombobox
                    value={form.watch("clienteId") || null}
                    onChange={(id) => form.setValue("clienteId", id ?? "")}
                    disabled={!orcamento && !!clienteIdPadrao}
                    paraOrcamento
                  />
                )}
                <FieldError errors={[form.formState.errors.clienteId]} />
                {/* Troca de modo só antes de gravar: um orçamento já feito para
                    um cliente não volta a ser avulso, e o avulso só ganha cliente
                    na edição, escolhendo-o aqui. */}
                {!clienteIdPadrao && (
                  <label className="mt-1 flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox
                      checked={avulso}
                      onCheckedChange={(v) => alternarAvulso(v === true)}
                    />
                    Não é cliente (orçamento avulso)
                  </label>
                )}
                {/* Orçamento de lead: para efetivar, o lead vira cliente — e
                    este orçamento passa ao cliente sozinho ao salvar o cadastro. */}
                {avulso && form.watch("leadId") && (
                  <a
                    href={`/cadastros/clientes/novo?lead=${form.watch("leadId")}`}
                    className="mt-1 inline-block text-sm font-medium text-primary hover:underline"
                  >
                    Transformar o lead em cliente (para efetivar)
                  </a>
                )}
              </Field>
              {/* Regra do vendedor (decisão de 2026-11-16, espelhada em
                  OrcamentosService.vendedorDoOrcamento):
                  - cliente com vendedor válido → o da carteira, bloqueado;
                  - cliente sem vendedor ou com vendedor inválido/bloqueado →
                    liberado para escolher;
                  - não cliente (avulso) → o vendedor de quem usa o sistema.
                  Bloqueado é seletor desabilitado, não texto solto: quem
                  atende outra carteira precisa ver de cara quem é o vendedor. */}
              <Field data-tour="orcamento-vendedor" data-invalid={!!form.formState.errors.vendedorId}>
                <FieldLabel htmlFor="vendedorId">Vendedor</FieldLabel>
                {vendedorTravado ? (
                  <>
                    <Select value={vendedorTravado} disabled>
                      <SelectTrigger id="vendedorId" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={vendedorTravado}>{nomeVendedorTravado}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FieldDescription>
                      {!clienteId ? (
                        "Orçamento para não cliente fica com o vendedor de quem está atendendo."
                      ) : atendendoOutraCarteira ? (
                        <>
                          Você está atendendo um cliente da carteira de{" "}
                          <strong>{nomeVendedorTravado}</strong> — o orçamento fica nessa
                          carteira e o vendedor não pode ser trocado.
                        </>
                      ) : (
                        "Vendedor da carteira do cliente — não pode ser trocado."
                      )}
                    </FieldDescription>
                  </>
                ) : (
                  <>
                    <Select
                      value={vendedorId || undefined}
                      onValueChange={(v) => {
                        form.setValue("vendedorId", v);
                        form.setValue("oportunidadeId", null);
                      }}
                    >
                      <SelectTrigger id="vendedorId" className="w-full">
                        <SelectValue
                          placeholder={podeOrcar ? "Selecione o vendedor" : "Escolha um cliente primeiro"}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {opcoesVendedor.map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            {v.nomeReduzido || v.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {clienteId && (
                      <FieldDescription>
                        {vendedorDoClienteInvalido ? (
                          <>
                            O vendedor do cadastro do cliente (<strong>{nomeVendedorDoCliente}</strong>)
                            está inativo ou bloqueado — selecione o responsável.
                          </>
                        ) : (
                          "Cliente sem vendedor cadastrado — selecione o responsável."
                        )}
                      </FieldDescription>
                    )}
                  </>
                )}
                <FieldError errors={[form.formState.errors.vendedorId]} />
              </Field>
            </div>

            {avulso && (
              <div className="space-y-2 rounded-lg border border-dashed px-3 py-3">
                <p className="text-xs text-muted-foreground">
                  Dados do interessado — ficam só neste orçamento. Escolha a tabela de preços adequada
                  a ele no campo &quot;Tabela de preços&quot;. Para aprovar, desmarque &quot;Não é cliente
                  (orçamento avulso)&quot; e selecione o cliente no cadastro.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="prospectDocumento">CPF/CNPJ</FieldLabel>
                    <Input id="prospectDocumento" maxLength={20} {...form.register("prospectDocumento")} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="prospectTelefone">Telefone</FieldLabel>
                    <Input id="prospectTelefone" maxLength={30} {...form.register("prospectTelefone")} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="prospectEmail">E-mail</FieldLabel>
                    <Input id="prospectEmail" type="email" maxLength={150} {...form.register("prospectEmail")} />
                  </Field>
                  <div className="grid grid-cols-[1fr_5rem] gap-3">
                    <Field>
                      <FieldLabel htmlFor="prospectMunicipio">Município</FieldLabel>
                      <Input id="prospectMunicipio" maxLength={80} {...form.register("prospectMunicipio")} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="prospectUf">UF</FieldLabel>
                      <Input id="prospectUf" maxLength={2} className="uppercase" {...form.register("prospectUf")} />
                    </Field>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="oportunidadeId">Oportunidade</FieldLabel>
                <Select
                  value={form.watch("oportunidadeId") ?? "none"}
                  onValueChange={(v) => form.setValue("oportunidadeId", v === "none" ? null : v)}
                  disabled={!vendedorId}
                >
                  <SelectTrigger id="oportunidadeId" className="w-full">
                    <SelectValue
                      placeholder={vendedorId ? "Sem oportunidade" : "Escolha um vendedor primeiro"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem oportunidade</SelectItem>
                    {opcoesOportunidade.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.titulo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel data-tour="orcamento-pagamento" htmlFor="condicaoPagamentoId">Condição de pagamento</FieldLabel>
                <Select
                  value={form.watch("condicaoPagamentoId") ?? "none"}
                  onValueChange={(v) => {
                    // O Select dispara uma troca vazia ao receber o valor antes de as
                    // opções existirem; sem isto ela apagava a condição sugerida.
                    if (!v) return;
                    setCondicaoPagamentoTocada(true);
                    form.setValue("condicaoPagamentoId", v === "none" ? null : v);
                  }}
                >
                  <SelectTrigger id="condicaoPagamentoId" className="w-full">
                    <SelectValue placeholder="Sem condição" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem condição</SelectItem>
                    {opcoesCondicaoComCliente.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {rotuloCondicao(c)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {semCondicao && (
                  <p className="text-xs text-destructive">
                    Obrigatória para efetivar ou enviar ao cliente.
                  </p>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="tabelaPrecoId">Tabela de preços</FieldLabel>
                <Select
                  value={tabelaPrecoId ?? "none"}
                  onValueChange={(v) => {
                    if (v) void trocarTabela(v);
                  }}
                  disabled={!podeAlterarTabela || bloqueado}
                >
                  <SelectTrigger id="tabelaPrecoId" className="w-full">
                    <SelectValue placeholder={podeOrcar ? "Sem tabela de preços" : "Escolha um cliente primeiro"} />
                  </SelectTrigger>
                  <SelectContent>
                    {opcoesTabela.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.descricao}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div data-tour="orcamento-prazos" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="status">Status</FieldLabel>
                <Select
                  value={status}
                  onValueChange={(v) => form.setValue("status", v as StatusOrcamento)}
                >
                  <SelectTrigger id="status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_ORCAMENTO.map((s) => (
                      <SelectItem
                        key={s.value}
                        value={s.value}
                        // Efetivar exige a autorização do desconto; o servidor
                        // recusa de todo jeito, aqui a opção nem fica clicável.
                        // Abaixo do mínimo da condição, nem efetivar nem marcar
                        // como enviado (o que já estava enviado continua).
                        disabled={
                          (s.value === "aprovado" && (travadoPorDesconto || abaixoDoMinimo || semCondicao)) ||
                          (s.value === "enviado" &&
                            (abaixoDoMinimo || semCondicao) &&
                            registro?.status !== "enviado")
                        }
                      >
                        {s.label}
                        {(s.value === "aprovado" || s.value === "enviado") && semCondicao
                          ? " (informe a condição de pagamento)"
                          : (s.value === "aprovado" || s.value === "enviado") && abaixoDoMinimo
                          ? " (abaixo do mínimo)"
                          : s.value === "aprovado" && travadoPorDesconto
                            ? " (requer autorização)"
                            : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="dataValidade">Válido até</FieldLabel>
                <Input
                  id="dataValidade"
                  type="date"
                  value={dateToInput(form.watch("dataValidade"))}
                  onChange={(e) => form.setValue("dataValidade", inputToDate(e.target.value))}
                />
                <p className="text-xs text-muted-foreground">Ao salvar, validade em feriado ou fim de semana passa para o próximo dia útil.</p>
              </Field>
              <Field>
                <FieldLabel htmlFor="dataRetorno">Data e hora de retorno</FieldLabel>
                <Input
                  id="dataRetorno"
                  type="datetime-local"
                  aria-invalid={retornoAlemDaValidade}
                  max={dataValidadeAtual ? `${dateToInput(dataValidadeAtual)}T23:59` : undefined}
                  value={dateTimeToInput(form.watch("dataRetorno"))}
                  onChange={(e) => {
                    setRetornoTocado(true);
                    form.setValue("dataRetorno", inputToDateTime(e.target.value));
                  }}
                />
                {retornoAlemDaValidade ? (
                  <p role="alert" className="text-xs text-destructive">
                    O retorno não pode ser depois da validade ({dateToInput(dataValidadeAtual).split("-").reverse().join("/")}). Escolha uma data até lá.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Ao salvar, cria o lembrete na Agenda. Se cair em feriado, fim de semana ou fora do seu
                    expediente, passa para o próximo momento útil — sempre até a validade.
                  </p>
                )}
              </Field>
            </div>

            {/* Ordem/pedido de compra do cliente (2026-11-16): vai para o pedido no
                ERP — C6_PEDCLI, que tem 9 caracteres, e o texto no C5_XOBSVEN. */}
            <Field data-invalid={!!form.formState.errors.pedidoCompraCliente} className="sm:max-w-xs">
              <FieldLabel htmlFor="pedidoCompraCliente">Ordem/Pedido de compra do cliente</FieldLabel>
              <Input
                id="pedidoCompraCliente"
                maxLength={9}
                autoComplete="off"
                placeholder="Só quando o cliente exigir"
                {...form.register("pedidoCompraCliente")}
              />
              <FieldDescription>Até 9 caracteres. Vai para o pedido no ERP.</FieldDescription>
              <FieldError errors={[form.formState.errors.pedidoCompraCliente]} />
            </Field>

            <Field>
              <FieldLabel htmlFor="observacao">Observação</FieldLabel>
              <Textarea id="observacao" rows={3} {...form.register("observacao")} />
            </Field>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={form.watch("ativo")}
                onCheckedChange={(v) => form.setValue("ativo", v === true)}
              />
              Orçamento ativo
            </label>

            <Field>
              <FieldLabel>Total</FieldLabel>
              {vlrAcrescimoCondicao ? (
                <div className="space-y-0.5">
                  <div className="text-xs text-muted-foreground">
                    Subtotal: {moeda(totalCalculado)} · Acréscimo financeiro (
                    {percentual(percAcrescimoCondicao)}): {moeda(vlrAcrescimoCondicao)}
                  </div>
                  <div className="text-lg font-semibold">{moeda(totalComAcrescimo)}</div>
                </div>
              ) : (
                <div className="text-lg font-semibold">{moeda(totalCalculado)}</div>
              )}
              {abaixoDoMinimo && (
                <p className="mt-1 flex items-start gap-1.5 text-xs text-destructive">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                  {textoAbaixoDoMinimo}
                </p>
              )}
            </Field>

            </FieldGroup>
            </fieldset>
            </TabsContent>

            <TabsContent value="itens" asChild>
            <fieldset disabled={bloqueado} className="m-0 min-w-0 space-y-2 border-0 p-0 pt-3">
                  <div className="flex items-center justify-between">
                    <FieldLabel>Itens</FieldLabel>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!podeOrcar}
                      onClick={adicionarItem}
                    >
                      <Plus className="size-3.5" />
                      Adicionar item
                    </Button>
                  </div>

                  {!podeOrcar && (
                    <p className="text-sm text-muted-foreground">Selecione um cliente primeiro.</p>
                  )}
                  {podeOrcar && linhas.fields.length === 0 && (
                    <p className="text-sm text-muted-foreground">Nenhum item adicionado.</p>
                  )}

                  {linhas.fields.length > 0 && (
                    <div className="hidden md:block">
                    <Table className="text-xs">
                      <TableHeader>
                        <TableRow>
                          {/* Coluna do sinalizador de advertência da linha. */}
                          <TableHead className="w-7 px-1" />
                          <TableHead className="px-1.5">Produto</TableHead>
                          <TableHead className="px-1.5 text-right">Estoque</TableHead>
                          <TableHead className="px-1.5 text-right">Qtd.</TableHead>
                          <TableHead className="px-1.5 text-right">Preço</TableHead>
                          <TableHead className="px-1.5 text-right">Total</TableHead>
                          <TableHead className="px-1.5 text-right">Últ. preço</TableHead>
                          <TableHead className="px-1.5 text-right">Desc.</TableHead>
                          <TableHead className="px-1.5 text-right">Últ. desc.</TableHead>
                          <TableHead className="px-1.5">Últ. venda</TableHead>
                          {podeVerComissao && (
                            <TableHead className="px-1.5 text-right">% Comis.</TableHead>
                          )}
                          <TableHead className="px-1.5">Regra desc.</TableHead>
                          <TableHead className="px-1.5 text-right">Pç. tabela</TableHead>
                          <TableHead className="w-7 px-1" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {linhas.fields.map((linha, index) => {
                          const {
                            info,
                            produtoId,
                            quantidade,
                            vlrUnitario,
                            vlrTabela,
                            desconto,
                            mixInfo,
                            ultimaVenda,
                            ultimoPreco,
                            regraDaLinha,
                            comissao,
                            advertencias,
                            nivel,
                            corSinal,
                            IconeSinal,
                            textoVermelho,
                            calc,
                          } = dadosLinha(index);
                          return (
                            <TableRow
                              key={linha.id}
                              // Linha destacada em vermelho a partir do máximo
                              // da regra, e também quando o item foi lançado
                              // sem saldo para atender.
                              className={
                                nivel?.linhaDestacada || calc?.temCritico
                                  ? "bg-destructive/10 hover:bg-destructive/15"
                                  : undefined
                              }
                            >
                              {/* O texto só no hover do ícone; o detalhe
                                  completo fica na aba Advertências. */}
                              <TableCell className="px-1">
                                {corSinal && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <IconeSinal className={`size-3.5 shrink-0 ${corSinal}`} />
                                    </TooltipTrigger>
                                    <TooltipContent className="max-w-72">
                                      <ul className="space-y-1">
                                        {nivel && <li>{nivel.legenda}</li>}
                                        {advertencias.map((a) => (
                                          <li key={a.titulo}>
                                            <span className="font-medium">{a.titulo}</span> —{" "}
                                            {a.detalhe}
                                          </li>
                                        ))}
                                      </ul>
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </TableCell>
                              <TableCell className="min-w-36 px-1.5">
                                <ProdutoCombobox
                                  mostrarSaldo
                                  apenasCategoriaAtiva
                                  exigirPreco
                                  tabelaPreco={tabelaPrecoId}
                                  value={produtoId || null}
                                  onChange={(produto) => onSelecionarProduto(index, produto)}
                                />
                              </TableCell>
                              <TableCell className="px-1.5 text-right text-muted-foreground">
                                {numero(info?.saldoEstoque)}
                              </TableCell>
                              <TableCell className="px-1.5 text-right">
                                <QuantidadeInput
                                  className="w-14 text-right"
                                  value={quantidade}
                                  onChange={(v) => form.setValue(`itens.${index}.quantidade`, v)}
                                />
                              </TableCell>
                              <TableCell className="px-1.5 text-right">
                                <MaskedNumberInput
                                  className={`w-20 text-right ${textoVermelho}`}
                                  value={vlrUnitario}
                                  onChange={(v) => form.setValue(`itens.${index}.vlrUnitario`, v)}
                                />
                              </TableCell>
                              <TableCell
                                className={`px-1.5 text-right font-medium ${textoVermelho}`}
                              >
                                {moeda(quantidade * vlrUnitario)}
                              </TableCell>
                              <TableCell className="px-1.5 text-right text-muted-foreground">
                                {moeda(ultimoPreco)}
                              </TableCell>
                              <TableCell className="px-1.5 text-right">
                                <MaskedNumberInput
                                  className={`w-[4.5rem] text-right ${textoVermelho}`}
                                  disabled={vlrTabela == null}
                                  value={desconto ?? 0}
                                  onChange={(v) => aplicarDesconto(index, v)}
                                />
                              </TableCell>
                              <TableCell className="px-1.5 text-right text-muted-foreground">
                                {percentual(mixInfo?.ultimoDesconto ?? null)}
                              </TableCell>
                              <TableCell className="px-1.5 text-muted-foreground">
                                {dataBr(ultimaVenda)}
                              </TableCell>
                              {/* Comissão e regra são calculadas pelo servidor;
                                  aqui é a prévia. O alerta de desconto acima do
                                  limite virou o ícone no início da linha. */}
                              {podeVerComissao && (
                                <TableCell className="px-1.5 text-right text-muted-foreground">
                                  {percentual(comissao?.percComissao ?? null)}
                                </TableCell>
                              )}
                              <TableCell className="px-1.5 text-xs text-muted-foreground">
                                {regraDescontoLabel(regraDaLinha)}
                              </TableCell>
                              <TableCell className="px-1.5 text-right text-muted-foreground">
                                {moeda(vlrTabela)}
                              </TableCell>
                              <TableCell className="px-1">
                                <Button aria-label="Remover"
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-7"
                                  onClick={() => removerItem(index)}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                    </div>
                  )}

                  {/* Celular: um cartão por item, no lugar da tabela de 14
                      colunas. Os campos que o vendedor edita (produto,
                      quantidade, preço, desconto) vêm primeiro; o resto é
                      consulta e fica em "Detalhes". */}
                  {linhas.fields.length > 0 && (
                    <div className="space-y-3 md:hidden">
                      {linhas.fields.map((linha, index) => {
                        const {
                          info,
                          produtoId,
                          quantidade,
                          vlrUnitario,
                          vlrTabela,
                          desconto,
                          mixInfo,
                          ultimaVenda,
                          ultimoPreco,
                          regraDaLinha,
                          comissao,
                          advertencias,
                          nivel,
                          calc,
                          corSinal,
                          IconeSinal,
                          textoVermelho,
                        } = dadosLinha(index);
                        return (
                          <div
                            key={linha.id}
                            className={`space-y-3 rounded-lg border p-3 text-sm ${
                              nivel?.linhaDestacada || calc?.temCritico
                                ? "border-destructive/40 bg-destructive/10"
                                : "bg-card"
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <div className="min-w-0 flex-1">
                                <ProdutoCombobox
                                  mostrarSaldo
                                  apenasCategoriaAtiva
                                  exigirPreco
                                  tabelaPreco={tabelaPrecoId}
                                  value={produtoId || null}
                                  onChange={(produto) => onSelecionarProduto(index, produto)}
                                />
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-9 shrink-0"
                                aria-label="Remover item"
                                onClick={() => removerItem(index)}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                              <label className="space-y-1">
                                <span className="text-xs text-muted-foreground">Qtd.</span>
                                <QuantidadeInput
                                  className="w-full text-right"
                                  value={quantidade}
                                  onChange={(v) => form.setValue(`itens.${index}.quantidade`, v)}
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-xs text-muted-foreground">Preço</span>
                                <MaskedNumberInput
                                  className={`w-full text-right ${textoVermelho}`}
                                  value={vlrUnitario}
                                  onChange={(v) => form.setValue(`itens.${index}.vlrUnitario`, v)}
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="text-xs text-muted-foreground">Desc. %</span>
                                <MaskedNumberInput
                                  className={`w-full text-right ${textoVermelho}`}
                                  disabled={vlrTabela == null}
                                  value={desconto ?? 0}
                                  onChange={(v) => aplicarDesconto(index, v)}
                                />
                              </label>
                            </div>

                            <div className="flex items-center justify-between">
                              <span className="text-xs text-muted-foreground">Total do item</span>
                              <span className={`font-semibold ${textoVermelho}`}>
                                {moeda(quantidade * vlrUnitario)}
                              </span>
                            </div>

                            {/* No computador o aviso é um tooltip no ícone; no toque não há hover.
                                Aqui fica só o ícone, na cor da gravidade: o texto longo mora na
                                aba Advertências, e o toque leva até lá. */}
                            {corSinal && (nivel || advertencias.length > 0) && (
                              <button
                                type="button"
                                onClick={() => setAba("advertencias")}
                                className={`flex items-center gap-1.5 text-xs font-medium ${corSinal}`}
                              >
                                <IconeSinal className="size-4 shrink-0" />
                                {advertencias.length > 0
                                  ? `${advertencias.length} ${advertencias.length === 1 ? "advertência" : "advertências"} — ver detalhes`
                                  : "Ver detalhes"}
                              </button>
                            )}

                            <details className="text-xs">
                              <summary className="cursor-pointer text-muted-foreground">Detalhes</summary>
                              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                                <dt className="text-muted-foreground">Estoque</dt>
                                <dd className="text-right">{numero(info?.saldoEstoque)}</dd>
                                <dt className="text-muted-foreground">Preço de tabela</dt>
                                <dd className="text-right">{moeda(vlrTabela)}</dd>
                                <dt className="text-muted-foreground">Último preço</dt>
                                <dd className="text-right">{moeda(ultimoPreco)}</dd>
                                <dt className="text-muted-foreground">Último desconto</dt>
                                <dd className="text-right">{percentual(mixInfo?.ultimoDesconto ?? null)}</dd>
                                <dt className="text-muted-foreground">Última venda</dt>
                                <dd className="text-right">{dataBr(ultimaVenda)}</dd>
                                {podeVerComissao && (
                                  <>
                                    <dt className="text-muted-foreground">% Comissão</dt>
                                    <dd className="text-right">{percentual(comissao?.percComissao ?? null)}</dd>
                                  </>
                                )}
                                <dt className="text-muted-foreground">Regra de desconto</dt>
                                <dd className="text-right">{regraDescontoLabel(regraDaLinha)}</dd>
                              </dl>
                            </details>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {linhas.fields.length > 0 && (
                    <div className="flex justify-end border-t border-border/70 pt-2 text-sm font-medium">
                      Total: {moeda(totalComAcrescimo)}
                    </div>
                  )}
                </fieldset>
                </TabsContent>

                <TabsContent value="advertencias" className="space-y-3 pt-3">
                  {/* Celular: o texto de apoio fica recolhido — era a primeira coisa na aba, e empurrava as advertências para baixo. */}
                  <details className="rounded-lg border border-border/70 px-3 py-2 text-xs text-muted-foreground md:hidden">
                    <summary className="cursor-pointer font-medium">Como ler esta aba</summary>
                    <p className="mt-1.5">{TEXTO_ADVERTENCIAS}</p>
                  </details>
                  <p className="hidden text-sm text-muted-foreground md:block">{TEXTO_ADVERTENCIAS}</p>

                  {/* Legenda da escala de desconto — a mesma cor que aparece
                      no ícone de cada linha da aba Itens. */}
                  <div className="hidden flex-wrap gap-x-4 gap-y-1.5 rounded-lg border border-border/70 px-3 py-2 text-xs md:flex">
                    <LegendaDescontos />
                  </div>
                  <details className="rounded-lg border border-border/70 px-3 py-2 text-xs md:hidden">
                    <summary className="cursor-pointer font-medium text-muted-foreground">Legenda dos ícones</summary>
                    <div className="mt-2 flex flex-col gap-1.5">
                      <LegendaDescontos />
                    </div>
                  </details>

                  {totalAdvertencias === 0 && (
                    <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
                      Nenhuma advertência neste orçamento.
                    </p>
                  )}

                  {abaixoDoMinimo && (
                    <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5">
                      <p className="text-sm font-medium">Condição de pagamento</p>
                      <ul className="space-y-1.5">
                        <AdvertenciaLinha
                          titulo="Total abaixo do valor mínimo"
                          detalhe={textoAbaixoDoMinimo}
                          corTitulo="text-destructive"
                          corIcone="text-destructive"
                        />
                      </ul>
                    </div>
                  )}

                  {/* Advertências do cliente (títulos vencidos, bloqueio) vêm
                      primeiro: são o pano de fundo do negócio inteiro, não de
                      uma linha. Nenhuma delas trava nada. */}
                  {advertenciasDoCliente.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5">
                      <p className="text-sm font-medium">
                        {clienteSelecionadoQuery.data?.nomeFantasia ||
                          clienteSelecionadoQuery.data?.razaoSocial ||
                          "Cliente"}
                      </p>
                      <ul className="space-y-1.5">
                        {advertenciasDoCliente.map((a) => (
                          <AdvertenciaLinha
                            key={a.titulo}
                            titulo={a.titulo}
                            detalhe={a.detalhe}
                            corTitulo="text-destructive"
                            corIcone="text-destructive"
                          />
                        ))}
                      </ul>
                    </div>
                  )}

                  {linhasCalculadas.map((l, index) =>
                    l.advertencias.length === 0 ? null : (
                      <div
                        key={linhas.fields[index]?.id ?? index}
                        className={`space-y-1.5 rounded-lg border px-3 py-2 md:space-y-2 md:py-2.5 ${
                          l.temCritico
                            ? "border-destructive/40 bg-destructive/5"
                            : "border-amber-500/30 bg-amber-500/5"
                        }`}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <p className="text-sm font-medium">
                            {l.info?.produtoLabel ?? `Item ${index + 1}`}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Qtd. {numero(l.quantidade)} × {moeda(l.vlrUnitario)} ={" "}
                            {moeda(l.quantidade * l.vlrUnitario)}
                          </p>
                        </div>
                        <div className="hidden flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground md:flex">
                          <span>Preço de tabela: {moeda(l.vlrTabela)}</span>
                          <span>Desconto: {percentual(l.desconto)}</span>
                          <span>Estoque: {numero(l.info?.saldoEstoque)}</span>
                          <span>Regra: {regraDescontoLabel(l.regra)}</span>
                        </div>
                        <ul className="space-y-1.5">
                          {l.advertencias.map((a) => (
                            <AdvertenciaLinha
                              key={a.titulo}
                              titulo={a.titulo}
                              detalhe={a.detalhe}
                              corTitulo={
                                a.nivel === "critico"
                                  ? "text-destructive"
                                  : "text-amber-700 dark:text-amber-400"
                              }
                              corIcone={a.nivel === "critico" ? "text-destructive" : "text-amber-500"}
                            />
                          ))}
                        </ul>
                      </div>
                    ),
                  )}
                </TabsContent>

                <TabsContent value="mix" className="space-y-2 pt-3">
                  {!clienteId && (
                    <p className="text-sm text-muted-foreground">Selecione um cliente primeiro.</p>
                  )}
                  {clienteId && mixQuery.isLoading && (
                    <p className="text-sm text-muted-foreground">Carregando mix de produtos...</p>
                  )}
                  {clienteId && !mixQuery.isLoading && mix.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Cliente ainda não comprou nenhum produto.
                    </p>
                  )}
                  {mix.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        placeholder="Buscar produto por código ou descrição..."
                        value={mixBusca}
                        onChange={(e) => setMixBusca(e.target.value)}
                        className="max-w-sm"
                      />
                      <Select
                        value={mixSituacao}
                        onValueChange={(v) => setMixSituacao(v as typeof mixSituacao)}
                      >
                        <SelectTrigger className="w-40">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="todos">Todas as situações</SelectItem>
                          <SelectItem value="ativos">Só ativos</SelectItem>
                          <SelectItem value="inativos">Só inativos</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  {mix.length > 0 && mixVisivel.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Nenhum produto do mix corresponde à busca.
                    </p>
                  )}
                  {mixVisivel.length > 0 && (
                    <Table className="table-fixed [&_td]:overflow-hidden [&_td]:text-ellipsis [&_th]:overflow-hidden" style={colunasMix.estiloTabela}>
                      <TableHeader>
                        <TableRow>
                          <TableHeadRedimensionavel
                            style={{ width: colunasMix.larguras.acao }}
                            alca={colunasMix.alca("acao")}
                          />
                          <SortableTableHead
                            label="Código"
                            style={{ width: colunasMix.larguras.codigo }}
                            alca={colunasMix.alca("codigo")}
                            active={mixSortBy === "codigoErp"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("codigoErp")}
                          />
                          <SortableTableHead
                            label="Descrição"
                            style={{ width: colunasMix.larguras.descricao }}
                            alca={colunasMix.alca("descricao")}
                            active={mixSortBy === "descricao"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("descricao")}
                          />
                          <SortableTableHead
                            label="Última compra"
                            style={{ width: colunasMix.larguras.compra }}
                            alca={colunasMix.alca("compra")}
                            active={mixSortBy === "ultimaCompra"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("ultimaCompra")}
                          />
                          <SortableTableHead
                            label="Últ. preço"
                            style={{ width: colunasMix.larguras.preco }}
                            alca={colunasMix.alca("preco")}
                            className="text-right"
                            active={mixSortBy === "ultimoPrecoUnitario"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("ultimoPrecoUnitario")}
                          />
                          <SortableTableHead
                            label="Últ. desconto"
                            style={{ width: colunasMix.larguras.desconto }}
                            alca={colunasMix.alca("desconto")}
                            className="text-right"
                            active={mixSortBy === "ultimoDesconto"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("ultimoDesconto")}
                          />
                          <SortableTableHead
                            label="Preço tabela"
                            style={{ width: colunasMix.larguras.tabela }}
                            alca={colunasMix.alca("tabela")}
                            className="text-right"
                            active={mixSortBy === "precoTabela"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("precoTabela")}
                          />
                          <SortableTableHead
                            label="Situação"
                            style={{ width: colunasMix.larguras.situacao }}
                            alca={colunasMix.alca("situacao")}
                            active={mixSortBy === "ativo"}
                            order={mixSortOrder}
                            onClick={() => ordenarMix("ativo")}
                          />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {mixVisivel.map((m) => {
                          const jaAdicionado = itensAtuais.some((it) => it.produtoId === m.produtoId);
                          return (
                            <TableRow key={m.produtoId}>
                              <TableCell>
                                {m.ativo && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-7"
                                    disabled={jaAdicionado || bloqueado}
                                    title={jaAdicionado ? "Adicionado" : "Adicionar"}
                                    onClick={() => adicionarDoMix(m)}
                                  >
                                    <Plus className="size-3.5" />
                                  </Button>
                                )}
                              </TableCell>
                              <TableCell>{m.codigoErp}</TableCell>
                              <TableCell className="min-w-56 whitespace-normal break-words">
                                {m.descricao}
                              </TableCell>
                              <TableCell className="text-muted-foreground">
                                {dataBr(m.ultimaCompra)}
                              </TableCell>
                              <TableCell className="text-right">{moeda(m.ultimoPrecoUnitario)}</TableCell>
                              <TableCell className="text-right">{percentual(m.ultimoDesconto)}</TableCell>
                              <TableCell className="text-right">{moeda(m.precoTabela)}</TableCell>
                              <TableCell>
                                <StatusDot active={m.ativo} showLabel={false} offColor="danger" />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {podeVerSugestao && (
                  <TabsContent value="sugestao" className="space-y-2 pt-3">
                    {!temAlvoSugestao && (
                      <p className="text-sm text-muted-foreground">Selecione um cliente primeiro.</p>
                    )}
                    {temAlvoSugestao && sugestaoAtual.isLoading && (
                      <p className="text-sm text-muted-foreground">Carregando sugestão de compra...</p>
                    )}
                    {temAlvoSugestao && sugestaoAtual.isError && (
                      <p className="text-sm text-muted-foreground">
                        Não foi possível carregar a sugestão deste {leadIdSugestao ? "lead" : "cliente"}.
                      </p>
                    )}
                    {temAlvoSugestao && sugestaoAtual.isSuccess && sugestoes.length === 0 && (
                      <div className="space-y-2">
                        {/* O motivo de verdade (sem CNAE, CPF, ainda não calculada) vem da API. */}
                        <p className="text-sm text-muted-foreground">
                          {sugestaoAtual.data?.aviso ??
                            "Nenhuma sugestão calculada para este cliente ainda."}
                        </p>
                        {clienteId && podeCalcularSugestao && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => calcularSugestao.mutate()}
                            disabled={calcularSugestao.isPending}
                          >
                            {calcularSugestao.isPending ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <RefreshCw className="size-4" />
                            )}
                            Calcular agora
                          </Button>
                        )}
                      </div>
                    )}
                    {sugestoes.length > 0 && (
                      <Input
                        placeholder="Buscar por código, descrição ou motivo..."
                        value={sugestaoBusca}
                        onChange={(e) => setSugestaoBusca(e.target.value)}
                        className="max-w-sm"
                      />
                    )}
                    {sugestoes.length > 0 && sugestoesVisiveis.length === 0 && (
                      <p className="text-sm text-muted-foreground">
                        Nenhuma sugestão corresponde à busca.
                      </p>
                    )}
                    {sugestoesVisiveis.length > 0 && (
                      <Table className="table-fixed [&_td]:overflow-hidden [&_td]:text-ellipsis [&_th]:overflow-hidden" style={colunasSugestao.estiloTabela}>
                        <TableHeader>
                          <TableRow>
                            <TableHeadRedimensionavel
                              style={{ width: colunasSugestao.larguras.acao }}
                              alca={colunasSugestao.alca("acao")}
                            />
                            <SortableTableHead
                              label="Produto"
                              active={sugestaoSort.campo === "codigoErp"}
                              order={sugestaoSort.ordem}
                              onClick={() => ordenarSugestao("codigoErp")}
                              style={{ width: colunasSugestao.larguras.codigo }}
                              alca={colunasSugestao.alca("codigo")}
                            />
                            <SortableTableHead
                              label="Descrição"
                              active={sugestaoSort.campo === "descricao"}
                              order={sugestaoSort.ordem}
                              onClick={() => ordenarSugestao("descricao")}
                              style={{ width: colunasSugestao.larguras.descricao }}
                              alca={colunasSugestao.alca("descricao")}
                            />
                            <SortableTableHead
                              label="Preço tabela"
                              className="text-right"
                              active={sugestaoSort.campo === "precoTabelaCliente"}
                              order={sugestaoSort.ordem}
                              onClick={() => ordenarSugestao("precoTabelaCliente")}
                              style={{ width: colunasSugestao.larguras.tabela }}
                              alca={colunasSugestao.alca("tabela")}
                            />
                            <SortableTableHead
                              label="Motivo da sugestão"
                              active={sugestaoSort.campo === "motivo"}
                              order={sugestaoSort.ordem}
                              onClick={() => ordenarSugestao("motivo")}
                              style={{ width: colunasSugestao.larguras.motivo }}
                              alca={colunasSugestao.alca("motivo")}
                            />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sugestoesVisiveis.map((s) => {
                            const jaAdicionado = itensAtuais.some((it) => it.produtoId === s.produtoId);
                            return (
                              <TableRow key={s.produtoId}>
                                <TableCell>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-7"
                                    disabled={jaAdicionado || bloqueado}
                                    title={jaAdicionado ? "Adicionado" : "Adicionar"}
                                    onClick={() => adicionarDaSugestao(s)}
                                  >
                                    <Plus className="size-3.5" />
                                  </Button>
                                </TableCell>
                                <TableCell>{s.codigoErp}</TableCell>
                                <TableCell className="min-w-56 whitespace-normal break-words">
                                  {s.descricao}
                                </TableCell>
                                <TableCell className="text-right">
                                  {s.precoTabelaCliente != null ? (
                                    moeda(s.precoTabelaCliente)
                                  ) : (
                                    <span
                                      className="text-muted-foreground"
                                      title="Produto fora da tabela de preço do cliente — entra com valor zero."
                                    >
                                      Sem preço
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="min-w-56 whitespace-normal text-muted-foreground">
                                  {s.motivo ?? "—"}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    )}
                  </TabsContent>
                )}

            {(registro || clienteId) && (
              <TabsContent value="historico" className="space-y-4 pt-3">
                {/* Primeiro o orçamento (completo, com quem fez); depois o
                    contexto do cliente. Orçamento de interessado sem cadastro
                    só tem a primeira parte. */}
                {registro && (
                  <section className="space-y-2">
                    <h3 className="text-sm font-medium">Histórico deste orçamento</h3>
                    <OrcamentoHistorico orcamentoId={registro.id} />
                  </section>
                )}
                {clienteId && (
                  <section className="space-y-2">
                    <h3 className="text-sm font-medium">Atendimentos do cliente</h3>
                    <p className="text-sm text-muted-foreground">
                      Tudo que aconteceu com este cliente até chegar neste orçamento.
                    </p>
                    <OrcamentoTimeline clienteId={clienteId} orcamentoId={registro?.id} />
                  </section>
                )}
              </TabsContent>
            )}

            {registro && integracao && (
              <TabsContent value="integracao" className="space-y-4 pt-3">
                <div
                  className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 ${integracao.classe}`}
                >
                  <integracao.icone className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{integracao.titulo}</p>
                    <p className="text-sm opacity-90">{integracao.descricao}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Nº do orçamento</FieldLabel>
                    <div className="text-sm">{numeroOrcamento(registro)}</div>
                  </Field>
                  <Field>
                    <FieldLabel>Status do orçamento</FieldLabel>
                    <div className="text-sm">{STATUS_ORCAMENTO_LABEL[registro.status]}</div>
                  </Field>
                  <Field>
                    <FieldLabel>Pedido no ERP</FieldLabel>
                    <div className="text-sm">
                      {registro.codigoErp ?? "— (ainda não integrado)"}
                    </div>
                  </Field>
                  {registro.clienteDecididoEm && (
                    <Field>
                      <FieldLabel>Resposta do cliente</FieldLabel>
                      <div className="text-sm">
                        {registro.clienteDecisao === "recusado" ? "Recusado" : "Aprovado"}{" "}
                        {registro.clienteDecisaoCanal === "link"
                          ? "pelo link"
                          : registro.clienteDecisaoCanal === "portal"
                            ? "pelo portal do cliente"
                            : "no sistema"}{" "}
                        em {dataHoraBr(registro.clienteDecididoEm)}
                        {registro.clienteDecisaoObservacao && (
                          <span className="block text-muted-foreground">
                            Motivo: {registro.clienteDecisaoObservacao}
                          </span>
                        )}
                      </div>
                    </Field>
                  )}
                  {datasDoPedido(registro).length > 0 && (
                    <Field className="sm:col-span-2">
                      <FieldLabel>Datas do envio ao ERP</FieldLabel>
                      <div className="rounded-lg border px-3 py-2 text-sm sm:max-w-md">
                        <OrcamentoDatasErp orcamento={registro} />
                      </div>
                    </Field>
                  )}
                  <Field>
                    <FieldLabel>Criado em</FieldLabel>
                    <div className="text-sm">{dataHoraBr(registro.createdAt)}</div>
                  </Field>
                  <Field>
                    <FieldLabel>Última alteração</FieldLabel>
                    <div className="text-sm">{dataHoraBr(registro.updatedAt)}</div>
                  </Field>
                </div>

                {integracao.situacao === "erro_integracao" && registro.erroIntegracao && (
                  <Field>
                    <FieldLabel>
                      Motivo da recusa no ERP
                      {registro.erroIntegracaoEm ? ` (${dataHoraBr(registro.erroIntegracaoEm)})` : ""}
                    </FieldLabel>
                    {(() => {
                      const erro = tratarErroErp(registro.erroIntegracao);
                      return (
                        <div className="space-y-1.5 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
                          <p className="font-medium text-destructive">{erro.resumo}</p>
                          {erro.acao && <p>{erro.acao}</p>}
                          {/* O texto cru fica à mão para o suporte do ERP. */}
                          {(erro.acao || erro.resumo !== erro.original) && (
                            <details className="text-xs text-muted-foreground">
                              <summary className="cursor-pointer">
                                Retorno completo do ERP{erro.codigo ? ` (${erro.codigo})` : ""}
                              </summary>
                              <p className="mt-1 whitespace-pre-wrap break-words">{erro.original}</p>
                            </details>
                          )}
                          {podeReabrirErroErp && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={reabrindo}
                              onClick={() => void reabrirErroErp()}
                            >
                              <RotateCcw className="size-3.5" />
                              {reabrindo ? "Reabrindo..." : "Reabrir para correção"}
                            </Button>
                          )}
                        </div>
                      );
                    })()}
                  </Field>
                )}

                {diferencas && diferencas.length > 0 && (
                  <Field>
                    <FieldLabel>Orçamento x pedido no ERP</FieldLabel>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Produto</TableHead>
                          <TableHead className="text-right">Qtd orçamento</TableHead>
                          <TableHead className="text-right">Qtd pedido</TableHead>
                          <TableHead className="text-right">Faturado</TableHead>
                          <TableHead className="text-right">Saldo</TableHead>
                          <TableHead className="text-right">Preço orçamento</TableHead>
                          <TableHead className="text-right">Preço pedido</TableHead>
                          <TableHead>Diferença</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {diferencas.map((linha) => (
                          <TableRow key={linha.chave}>
                            <TableCell>{linha.produto}</TableCell>
                            <TableCell className="text-right">{numero(linha.qtdOrcamento)}</TableCell>
                            <TableCell className="text-right">{numero(linha.qtdPedido)}</TableCell>
                            <TableCell className="text-right">{numero(linha.faturado)}</TableCell>
                            <TableCell className="text-right">
                              {linha.qtdPedido != null && linha.faturado != null
                                ? numero(Math.max(linha.qtdPedido - linha.faturado, 0))
                                : "—"}
                            </TableCell>
                            <TableCell className="text-right">{moeda(linha.precoOrcamento)}</TableCell>
                            <TableCell className="text-right">{moeda(linha.precoPedido)}</TableCell>
                            <TableCell
                              className={
                                linha.diferencas.length > 0
                                  ? "text-amber-700 dark:text-amber-400"
                                  : "text-muted-foreground"
                              }
                            >
                              {linha.diferencas.length > 0 ? linha.diferencas.join(", ") : "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Field>
                )}

                {registro.notasErp && registro.notasErp.length > 0 && (
                  <Field>
                    <FieldLabel>Notas fiscais do pedido</FieldLabel>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Número</TableHead>
                          <TableHead>Série</TableHead>
                          <TableHead>Emissão</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {registro.notasErp.map((nota) => (
                          <TableRow key={`${nota.serie}-${nota.numero}`}>
                            <TableCell>{nota.numero}</TableCell>
                            <TableCell>{nota.serie || "—"}</TableCell>
                            <TableCell>{dataBr(nota.emissao)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Field>
                )}

                <OrcamentoEntregas
                  orcamentoId={registro.id}
                  temNotas={!!registro.notasErp?.length}
                  transportadoraPedido={registro.transportadoraNome}
                />

                <OrcamentoHistoricoDesconto orcamentoId={registro.id} />

                <p className="text-sm text-muted-foreground">
                  Só orçamentos aprovados ficam disponíveis para o ERP importar. Depois de importar,
                  o ERP vincula o registro e acompanha aqui a situação do pedido: liberação,
                  bloqueios, faturamento e exclusão.
                </p>
              </TabsContent>
            )}
          </Tabs>
        </CardContent>

        <CardFooter
          data-tour="orcamento-acoes"
          className="grid grid-cols-2 gap-2 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:border-t max-sm:bg-card max-sm:pb-[max(var(--card-spacing),env(safe-area-inset-bottom))] sm:flex sm:flex-wrap sm:justify-end"
        >
          {/* PDF só depois de salvo — precisa dos itens com produto e do total
              consolidado pelo servidor. */}
          {registro && (
            <Button
              type="button"
              variant="outline"
              className="col-span-2 sm:col-span-1 sm:mr-auto"
              disabled={gerandoPdf || travadoPorDesconto || abaixoDoMinimo}
              title={
                travadoPorDesconto
                  ? "Desconto igual ou acima do máximo da regra — autorize antes de gerar o PDF"
                  : abaixoDoMinimo
                    ? "Total abaixo do valor mínimo da condição de pagamento"
                    : undefined
              }
              onClick={() => void baixarPdf()}
            >
              <FileDown className="size-4" />
              {gerandoPdf ? "Gerando..." : "Gerar PDF"}
            </Button>
          )}
          {registro && <OrcamentoCotarFrete orcamentoId={registro.id} />}
          {/* Copiar é a saída para orçamento aprovado/vencido, que não aceita
              mais alteração — gera um novo cadastro a partir deste. */}
          {registro && (
            <Button type="button" variant="outline" onClick={copiar}>
              <Copy className="size-4" />
              Copiar
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {bloqueado ? "Voltar" : "Cancelar"}
          </Button>
          {!bloqueado && (
            <>
              {/* Salva e continua na tela — é assim que dá pra emitir o PDF e
                  abrir Histórico/Integração logo depois de cadastrar. */}
              <Button
                type="button"
                variant="secondary"
                disabled={form.formState.isSubmitting}
                onClick={form.handleSubmit((v) => salvar(v, false), avisarInvalido)}
              >
                Salvar
              </Button>
              <Button type="submit" className="col-span-2 sm:col-span-1" disabled={form.formState.isSubmitting}>
                {registro ? "Salvar e fechar" : "Cadastrar e fechar"}
              </Button>
            </>
          )}
        </CardFooter>
      </form>
    <Dialog open={liberandoDesconto !== null} onOpenChange={(o) => !o && fecharDialogoDesconto()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {liberandoDesconto === "recusar"
                ? "Recusar desconto"
                : liberandoDesconto === "solicitar"
                  ? "Solicitar autorização de desconto"
                  : "Autorizar desconto"}
            </DialogTitle>
            <DialogDescription>
              {liberandoDesconto === "recusar"
                ? "Informe o motivo da recusa. O vendedor é avisado e vê o motivo no orçamento."
                : liberandoDesconto === "solicitar"
                  ? pedidoAposSalvar
                    ? "Orçamento salvo. Há item com desconto igual ou acima do máximo da regra — PDF, link e efetivação ficam bloqueados até a liberação. Explique por que o cliente precisa deste desconto para já enviar o pedido ao supervisor."
                    : "Explique por que o cliente precisa deste desconto. O supervisor lê o texto antes de decidir."
                  : "Informe a justificativa da liberação. Ela fica registrada no histórico do orçamento."}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={4}
            maxLength={500}
            value={justificativaDesconto}
            onChange={(e) => setJustificativaDesconto(e.target.value)}
            placeholder="Justificativa"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fecharDialogoDesconto}>
              {pedidoAposSalvar ? "Agora não" : "Cancelar"}
            </Button>
            <Button
              type="button"
              disabled={acaoAutorizacao || justificativaDesconto.trim().length < 5}
              onClick={() =>
                void chamarAutorizacao(
                  liberandoDesconto === "recusar"
                    ? "recusar-desconto"
                    : liberandoDesconto === "solicitar"
                      ? "solicitar-autorizacao-desconto"
                      : "autorizar-desconto",
                  justificativaDesconto.trim(),
                )
              }
            >
              {liberandoDesconto === "recusar"
                ? "Recusar"
                : liberandoDesconto === "solicitar"
                  ? "Enviar solicitação"
                  : "Autorizar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** O que a cortina de orçamento abre: um novo para o cliente, ou um existente. */
export type OrcamentoSheetAlvo =
  | { modo: "novo"; clienteId: string }
  | { modo: "editar" | "copiar"; id: string };

/**
 * Abre o orçamento na janela flutuante (`OrcamentoJanela`) a partir das
 * cortinas da Posição de Cliente.
 *
 * Era uma cortina lateral própria; desde 2026-12-04 o orçamento abre sempre na
 * janela, que se minimiza no carrinho e sobrevive à navegação. A cortina de
 * quem chamou volta a ficar livre na hora — a lista dos orçamentos do cliente
 * segue aberta atrás, com busca e filtro.
 */
export function OrcamentoSheet({
  alvo,
  onOpenChange,
}: {
  alvo: OrcamentoSheetAlvo | null;
  onOpenChange: (open: boolean) => void;
}) {
  const abrir = useOrcamentoJanelaStore((s) => s.abrir);
  useEffect(() => {
    if (!alvo) return;
    abrir(alvo.modo === "novo" ? { modo: "novo", clienteId: alvo.clienteId } : alvo);
    onOpenChange(false);
  }, [alvo, abrir, onOpenChange]);
  return null;
}
