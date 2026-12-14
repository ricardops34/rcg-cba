import { entregaPedidoSchema, filtroEntregaSchema } from "./nota-saida";
import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import { regraDescontoVinculoFields } from "./regra-desconto";
import {
  auditFieldsSchema,
  booleanQueryParam,
  paginationQuerySchema,
  parcial,
  dataCoagida,
} from "./common";

export const statusOrcamentoSchema = z.enum([
  "rascunho",
  "enviado",
  "aprovado",
  "recusado",
  "expirado",
]);
export type StatusOrcamento = z.infer<typeof statusOrcamentoSchema>;

/**
 * Situação do pedido que o ERP gerou a partir do orçamento — gravada pela
 * integração (`PUT /integracao/pedidos`), separada do `status` comercial.
 * Ver docs/planos/2026-09-28-orcamento-situacao-erp.md.
 */
export const situacaoErpOrcamentoSchema = z.enum([
  "pendente",
  "liberado",
  "bloqueado_credito",
  "bloqueado_estoque",
  "bloqueado_desconto",
  "faturado_parcial",
  "faturado",
  "cancelado",
]);
export type SituacaoErpOrcamento = z.infer<typeof situacaoErpOrcamentoSchema>;

/**
 * Momento do pedido no ERP, gravado pela integração com a hora da plataforma:
 * o ERP recebeu (gerou o pedido), recusou, ou o pedido mudou de situação.
 */
export const eventoErpOrcamentoSchema = z.object({
  evento: z.enum(["recebido", "recusado", "situacao"]),
  em: z.string().datetime(),
  situacao: situacaoErpOrcamentoSchema.nullish(),
  pedido: z.string().nullish(),
  detalhe: z.string().nullish(),
});
export type EventoErpOrcamento = z.infer<typeof eventoErpOrcamentoSchema>;

/** Nota fiscal do pedido, como o ERP a informa. */
export const notaErpOrcamentoSchema = z.object({
  numero: z.string(),
  serie: z.string(),
  emissao: z.string().describe("Data de emissão, AAAA-MM-DD"),
});
export type NotaErpOrcamento = z.infer<typeof notaErpOrcamentoSchema>;

/** Item do pedido como o ERP mandou por último — comparado com o orçamento. */
export const itemErpOrcamentoSchema = z.object({
  chave: z.string().describe("C6_FILIAL-C6_NUM-C6_ITEM-C6_PRODUTO"),
  produtoChave: z.string(),
  quantidade: z.number(),
  vlrUnitario: z.number(),
  quantidadeEntregue: z.number(),
});
export type ItemErpOrcamento = z.infer<typeof itemErpOrcamentoSchema>;

/**
 * Onde o orçamento está em relação ao ERP, para a listagem e a aba de
 * integração lerem a mesma coisa. Além das situações gravadas pelo ERP, duas
 * saem do próprio orçamento:
 *
 * - `nao_enviado` — ainda não aprovado; o ERP não o enxerga;
 * - `aguardando` — aprovado, sem pedido ainda;
 * - `erro_integracao` — aprovado, sem pedido, e o ERP recusou a gravação.
 *
 * A marca "com quebra" (`comQuebra`) acompanha qualquer situação de pedido.
 */
export type SituacaoIntegracaoOrcamento =
  | "nao_enviado"
  | "aguardando"
  | "erro_integracao"
  | SituacaoErpOrcamento;

export const SITUACAO_INTEGRACAO_ROTULO: Record<SituacaoIntegracaoOrcamento, string> = {
  nao_enviado: "Não enviado ao ERP",
  aguardando: "Aguardando Integração",
  erro_integracao: "Erro de integração",
  pendente: "Pendente",
  liberado: "Liberado",
  bloqueado_credito: "Bloqueado Crédito",
  bloqueado_estoque: "Bloqueado Estoque",
  bloqueado_desconto: "Bloqueado Desconto",
  // "Faturando" e não "Faturado parcial" (decisão do usuário, 29/09/2026): o
  // pedido está em faturamento, e a tela aponta item a item o que falta.
  faturado_parcial: "Faturando",
  faturado: "Faturado",
  cancelado: "Cancelado",
};

export function situacaoIntegracaoOrcamento(o: {
  status: StatusOrcamento;
  chave?: string | null;
  codigoErp: string | null;
  situacaoErp: SituacaoErpOrcamento | null;
  erroIntegracao: string | null;
}): SituacaoIntegracaoOrcamento {
  if (o.situacaoErp) return o.situacaoErp;
  if (o.status !== "aprovado") return "nao_enviado";
  // Vinculado e o ERP ainda não mandou a situação: o pedido existe.
  if (o.chave || o.codigoErp) return "pendente";
  if (o.erroIntegracao) return "erro_integracao";
  return "aguardando";
}

/**
 * Só se exclui orçamento sem integração (decisão do usuário, 01/10/2026):
 * ainda não enviado ao ERP, ou recusado por ele (o pedido nunca existiu).
 * Aguardando Integração fica de fora porque o ERP pode estar gravando o pedido
 * naquele instante; com pedido no ERP, ou histórico vindo de lá, excluir
 * apagaria o acompanhamento de um pedido que existe.
 */
export function podeExcluirOrcamento(
  o: Parameters<typeof situacaoIntegracaoOrcamento>[0] & {
    origem?: OrigemVenda;
  },
): boolean {
  if (o.origem === "erp") return false;
  const situacao = situacaoIntegracaoOrcamento(o);
  return situacao === "nao_enviado" || situacao === "erro_integracao";
}

/**
 * Quem originou a venda — o executor, não o dono da carteira.
 *
 * A venda fica sempre com o vendedor que atende o cliente; supervisor,
 * gerente e administrador vendem **na carteira dele**, e o cliente pode pedir
 * sozinho pelo portal. Este campo é o que separa as quatro situações, para a
 * comissão e a leitura de desempenho não tratarem todas como iguais.
 *
 * Preenchido pelo servidor a partir de quem cria — nunca vem do formulário.
 *
 * `erp` é o pedido digitado direto no ERP, recebido como histórico pela
 * integração (docs/planos/2026-09-30-historico-pedidos-erp.md): sem número de
 * proposta, espelho do pedido, e fora do alcance do cliente.
 */
export const origemVendaSchema = z.enum([
  "vendedor",
  "superior",
  "administrador",
  "cliente",
  "erp",
]);
export type OrigemVenda = z.infer<typeof origemVendaSchema>;

export const ORIGEM_VENDA_ROTULO: Record<OrigemVenda, string> = {
  vendedor: "Vendedor",
  superior: "Superior",
  administrador: "Administração",
  cliente: "Cliente",
  erp: "ERP",
};

/**
 * Número para mostrar: o do **pedido no ERP** quando ele existe (é o número que
 * o cliente e o ERP usam) e, enquanto o orçamento não foi integrado, o da
 * proposta. O número da proposta continua gravado, mas deixa de ser o exibido
 * depois da integração (decisão do usuário, 19/10/2026).
 */
export function numeroOrcamento(o: {
  numero: number | null;
  codigoErp: string | null;
}): string {
  return o.codigoErp ? o.codigoErp : o.numero != null ? String(o.numero) : "";
}

// Linha de item — input de create/update (o server substitui o conjunto
// inteiro de itens a cada save, sem endpoint por linha, mesmo padrão de
// ObjetivoVendedorMes/categorias). vlrTabela/percDesconto/vlrDesconto/
// vlrTotal são calculados pelo server a partir da Tabela de Preço do
// cliente + vlrUnitario informado, não são input.
export const orcamentoItemLinhaSchema = z.object({
  produtoId: z.string().uuid(),
  quantidade: z.coerce
    .number()
    .int("A quantidade deve ser um número inteiro")
    .positive("Informe uma quantidade"),
  // Item sem preço não entra em orçamento (decisão do usuário, 01/12/2026).
  vlrUnitario: z.coerce
    .number()
    .positive("Item sem preço não pode entrar no orçamento"),
});

/**
 * Linha de item como o servidor a monta. Regra de desconto e comissão ficam
 * fora do schema de entrada de propósito: são somente leitura na tela e só a
 * API de integração as preenche — mas o cálculo dos itens (compartilhado
 * entre tela e integração) precisa carregá-las.
 */
export type OrcamentoItemLinha = z.infer<typeof orcamentoItemLinhaSchema> & {
  regraDescontoId?: string | null;
  percComissao?: number | null;
  /// Chave de integração do item (SC6 do pedido); nula no item que nasce na tela.
  chave?: string | null;
};

// Dados de quem ainda não é cliente, digitados no próprio orçamento. Valem
// quando não há `clienteId`; com cliente, o servidor os ignora e zera.
const prospectCampos = {
  prospectNome: z.string().trim().max(150).nullable().optional(),
  prospectDocumento: z.string().trim().max(20).nullable().optional(),
  prospectTelefone: z.string().trim().max(30).nullable().optional(),
  prospectEmail: z.string().trim().max(150).nullable().optional(),
  prospectMunicipio: z.string().trim().max(80).nullable().optional(),
  prospectUf: z.string().trim().max(2).nullable().optional(),
};

const orcamentoCreateBase = z.object({
  clienteId: z.string().uuid("Selecione um cliente").nullable().optional(),
  ...prospectCampos,
  /** Orçamento feito para um lead: conta como atendimento no histórico dele. */
  leadId: z.string().uuid().nullable().optional(),
  // O vendedor do orçamento é o cadastrado no cliente: o servidor sobrescreve
  // o que vier aqui pelo vendedor do cliente, e só usa este valor quando o
  // cliente não tem vendedor vinculado. Na edição, o vendedor gravado só muda
  // se o cliente mudar (ver OrcamentosService.create/update).
  vendedorId: z.string().uuid("Selecione um vendedor"),
  oportunidadeId: z.string().uuid().nullable().optional(),
  condicaoPagamentoId: z.string().uuid().nullable().optional(),
  // Só vale se o parâmetro ORCAMENTO_ALTERA_TABELA_PRECO permitir; senão o servidor usa a do cliente.
  tabelaPrecoId: z.string().uuid().nullable().optional(),
  titulo: z.string().trim().min(1, "Informe um título").max(150),
  status: statusOrcamentoSchema.default("rascunho"),
  dataValidade: dataCoagida().nullable().optional(),
  // Ao ser definida (na criação ou numa edição que muda o valor), gera
  // automaticamente uma Atividade de acompanhamento vinculada a este
  // orçamento — ver OrcamentosService.
  dataRetorno: dataCoagida().nullable().optional(),
  observacao: z.string().trim().max(1000).optional().or(z.literal("")),
  // Ordem/pedido de compra que o cliente exige no pedido. Vai para o C6_PEDCLI
  // do ERP, que tem 9 caracteres — por isso o limite aqui.
  pedidoCompraCliente: z
    .string()
    .trim()
    .max(9, "No máximo 9 caracteres (tamanho do campo no ERP)")
    .nullable()
    .optional()
    .or(z.literal("")),
  ativo: z.boolean().default(true),
  itens: z.array(orcamentoItemLinhaSchema).default([]),
});
export const orcamentoCreateSchema = orcamentoCreateBase.refine(
  (o) => !!o.clienteId || !!o.prospectNome?.trim(),
  {
    message: "Selecione um cliente ou informe o nome do interessado",
    path: ["clienteId"],
  },
);
export type OrcamentoCreate = z.infer<typeof orcamentoCreateSchema>;

// Liberação de desconto acima do máximo da regra: a justificativa é obrigatória.
export const orcamentoAutorizarDescontoSchema = z.object({
  justificativa: z
    .string()
    .trim()
    .min(5, "Informe a justificativa da liberação")
    .max(500),
});
export type OrcamentoAutorizarDesconto = z.infer<
  typeof orcamentoAutorizarDescontoSchema
>;

export const orcamentoUpdateSchema = parcial(orcamentoCreateBase);
export type OrcamentoUpdate = z.infer<typeof orcamentoUpdateSchema>;

// Item — leitura, com o produto embutido (evita um segundo fetch no form/tabela).
const orcamentoItemProdutoSchema = z.object({
  id: z.string().uuid(),
  codigoErp: z.string(),
  descricao: z.string(),
  unidade: z.string().nullable(),
  fotos: z.array(z.object({ url: z.string(), principal: z.boolean() })),
});

export const orcamentoItemSchema = z.object({
  id: z.string().uuid(),
  orcamentoId: z.string().uuid(),
  produtoId: z.string().uuid(),
  quantidade: z.number(),
  vlrTabela: z.number().nullable(),
  vlrUnitario: z.number(),
  percDesconto: z.number().nullable(),
  vlrDesconto: z.number(),
  vlrTotal: z.number(),
  produto: orcamentoItemProdutoSchema,
  // Chave do item do pedido no ERP (SC6), gravada no vínculo. Nula enquanto
  // não há pedido, ou no item que o ERP não aceitou no pedido.
  chave: z.string().nullable().optional(),
  // Percentual de comissão apurado na linha (resultado da regra de desconto).
  // Nulo = ainda não apurado — o cálculo não existe por enquanto.
  percComissao: z.number().nullable().optional(),
  ...regraDescontoVinculoFields,
});
export type OrcamentoItem = z.infer<typeof orcamentoItemSchema>;

export const orcamentoSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  // Código do orçamento no ERP — null enquanto não for vinculado (ver
  // POST /integracao/orcamentos/pendentes/{id} da API de integração).
  // Aprovado + codigoErp null = aguardando integração; codigoErp
  // preenchido = já integrado. Alimenta o ícone de acompanhamento na
  // listagem de Orçamentos.
  codigoErp: z.string().nullable(),
  // Numeração própria do CRM, sequencial por empresa e atribuída na criação —
  // é o "Nº" que o cliente vê na proposta em PDF. Não confundir com
  // codigoErp (chave do ERP, preenchida só na integração). Nulo no histórico
  // de pedidos do ERP (origem "erp") — mostrar com numeroOrcamento().
  numero: z.number().int().nullable(),
  clienteId: z.string().uuid().nullable(),
  ...prospectCampos,
  /** Lead para quem o orçamento foi feito (prospecção). */
  leadId: z.string().uuid().nullable().optional(),
  vendedorId: z.string().uuid(),
  oportunidadeId: z.string().uuid().nullable(),
  condicaoPagamentoId: z.string().uuid().nullable(),
  tabelaPrecoId: z.string().uuid().nullish(),
  titulo: z.string(),
  status: statusOrcamentoSchema,
  origem: origemVendaSchema,
  dataValidade: z.string().datetime().nullable(),
  dataRetorno: z.string().datetime().nullable(),
  observacao: z.string().nullable(),
  pedidoCompraCliente: z.string().nullable().optional(),
  vlrTotal: z.number(),
  ativo: z.boolean(),
  // Autorização de desconto (ver autorizacaoDescontoSituacao): preenchidas
  // pelas rotas de solicitar/autorizar, nunca pelo update comum.
  descontoSolicitadoEm: z.string().datetime().nullable(),
  descontoSolicitadoPor: z.string().nullable(),
  descontoAutorizadoEm: z.string().datetime().nullable(),
  descontoAutorizadoPor: z.string().nullable(),
  descontoJustificativa: z.string().nullish(),
  descontoSolicitacaoMotivo: z.string().nullish(),
  descontoRecusadoEm: z.string().datetime().nullish(),
  descontoRecusaMotivo: z.string().nullish(),
  // Calculado na listagem (não é coluna): algum item no máximo da regra ou
  // acima, em orçamento aberto. Ver situacaoDescontoOrcamento.
  exigeAutorizacaoDesconto: z.boolean().optional(),
  // Calculado (não é coluna): orçamento de vendedor fora do time de quem
  // consulta, visível porque o cliente é da carteira dele. Abre só para ver —
  // alterar e as ações seguem o vendedor do orçamento.
  somenteVisualizar: z.boolean().optional(),
  // Resposta do cliente e por onde entrou: link, portal ou sistema (vendedor na tela).
  clienteDecisao: z.string().nullish(),
  clienteDecididoEm: z.string().datetime().nullish(),
  clienteDecisaoObservacao: z.string().nullish(),
  clienteDecisaoCanal: z.string().nullish(),
  // Pedido no ERP (ver situacaoIntegracaoOrcamento): só a integração grava.
  situacaoErp: situacaoErpOrcamentoSchema.nullable(),
  situacaoErpEm: z.string().datetime().nullable(),
  comQuebra: z.boolean(),
  erroIntegracao: z.string().nullable(),
  erroIntegracaoEm: z.string().datetime().nullable(),
  notasErp: z.array(notaErpOrcamentoSchema).nullable(),
  itensErp: z.array(itemErpOrcamentoSchema).nullable(),
  // Nulo no orçamento anterior a 2026-12-14: as datas não eram gravadas.
  historicoErp: z.array(eventoErpOrcamentoSchema).nullish(),
  // Transportadora do pedido no ERP, antes de faturar.
  transportadoraNome: z.string().nullish(),
  transportadoraDocumento: z.string().nullish(),
  // Calculado na listagem (não é coluna): entrega das notas do pedido.
  entrega: entregaPedidoSchema.nullish(),
  cliente: z
    .object({
      id: z.string().uuid(),
      razaoSocial: z.string(),
      nomeFantasia: z.string().nullable(),
      /** Código do cliente (o de origem, mostrado na tela). */
      codigoErp: z.string().nullable().optional(),
      /** Chave do ERP; nula enquanto o cliente cadastrado na plataforma não chegou lá. */
      chave: z.string().nullable().optional(),
      /** Endereço: na listagem, diferencia clientes de mesmo nome. */
      endereco: z.string().nullable().optional(),
      bairro: z.string().nullable().optional(),
      municipio: z.string().nullable().optional(),
      uf: z.string().nullable().optional(),
    })
    .nullable(),
  vendedor: z.object({
    id: z.string().uuid(),
    nome: z.string(),
    nomeReduzido: z.string().nullable(),
    // Contato do vendedor no cabeçalho da proposta em PDF.
    email: z.string().nullable(),
    telefone: z.string().nullable(),
  }),
  oportunidade: z
    .object({
      id: z.string().uuid(),
      titulo: z.string(),
    })
    .nullable(),
  condicaoPagamento: z
    .object({
      id: z.string().uuid(),
      codigoErp: z.string().optional(),
      descricao: z.string(),
      acrescimoFinanceiro: z.number().nullable().optional(),
      valorMinimo: z.number().nullable().optional(),
    })
    .nullable(),
  itens: z.array(orcamentoItemSchema),
  ...auditFieldsSchema.shape,
});
export type Orcamento = z.infer<typeof orcamentoSchema>;

/**
 * Em que pé está a autorização de desconto do orçamento. Derivada dos quatro
 * campos gravados, para tela e servidor lerem a mesma coisa:
 *
 * - `nao_solicitada` — ninguém pediu ainda;
 * - `pendente` — o vendedor solicitou e o autorizador ainda não respondeu;
 * - `autorizada` — liberado; PDF e efetivação voltam a funcionar.
 *
 * Alterar itens ou preços derruba a autorização (o servidor limpa os campos no
 * update), senão daria para autorizar 15% e gravar 40% depois.
 */
export type AutorizacaoDescontoSituacao =
  "nao_solicitada" | "pendente" | "autorizada";

export function autorizacaoDescontoSituacao(o: {
  descontoSolicitadoEm: string | Date | null;
  descontoAutorizadoEm: string | Date | null;
}): AutorizacaoDescontoSituacao {
  if (o.descontoAutorizadoEm) return "autorizada";
  if (o.descontoSolicitadoEm) return "pendente";
  return "nao_solicitada";
}

/**
 * Situação do desconto como a listagem mostra e filtra — o que o
 * supervisor/gerente precisa analisar:
 *
 * - `bloqueado` — desconto no máximo da regra ou acima, ninguém pediu liberação;
 * - `aguardando` — o vendedor pediu e o superior ainda não respondeu;
 * - `recusado` — o superior recusou e o desconto continua acima do máximo;
 * - `liberado` — autorizado; PDF, link e efetivação liberados.
 *
 * `null` = orçamento sem pendência de desconto. `exige` vem do servidor
 * (`exigeAutorizacaoDesconto`).
 */
/** GET /orcamentos/:id/historico — tudo o que aconteceu, do mais recente ao mais antigo. */
export interface HistoricoOrcamentoEvento {
  id: string;
  titulo: string;
  detalhe: string | null;
  em: string;
  /** Usuário, "Cliente (portal)", "Cliente (link)" ou "Atendimento automático". */
  por: string;
  /** Atividade ainda em aberto (pedido de liberação, retorno agendado). */
  pendente: boolean;
  /**
   * Onde o dispositivo de quem agiu estava (criação, alteração, decisão,
   * desconto — desde 20/11/2026): coordenada e precisão em metros, ou o motivo
   * de não ter. Nulo nos eventos que não registram local e nos anteriores.
   */
  localizacao: {
    latitude: number | null;
    longitude: number | null;
    precisao: number | null;
    motivo: string | null;
  } | null;
}

export const LOCALIZACAO_MOTIVO_ROTULO: Record<string, string> = {
  negada: "localização negada no navegador",
  indisponivel: "localização indisponível no dispositivo",
  tempo: "o dispositivo não respondeu a tempo",
  sem_suporte: "navegador sem localização",
  nao_informada: "não informada (feito fora da tela, por integração ou atendimento automático)",
};

/** GET /orcamentos/:id/historico-desconto — cada pedido/liberação/recusa, em ordem. */
export interface HistoricoDescontoEvento {
  evento: "solicitada" | "autorizada" | "recusada";
  em: string;
  por: string | null;
  justificativa: string | null;
}

export const situacaoDescontoFiltroSchema = z.enum([
  "bloqueado",
  "aguardando",
  "recusado",
  "liberado",
]);
export type SituacaoDesconto = z.infer<typeof situacaoDescontoFiltroSchema>;

export const SITUACAO_DESCONTO_ROTULO: Record<SituacaoDesconto, string> = {
  bloqueado: "Bloqueado por desconto",
  aguardando: "Aguardando liberação",
  recusado: "Desconto recusado",
  liberado: "Desconto liberado",
};

export function situacaoDescontoOrcamento(o: {
  exigeAutorizacaoDesconto?: boolean;
  descontoSolicitadoEm: string | Date | null;
  descontoAutorizadoEm: string | Date | null;
  descontoRecusadoEm?: string | Date | null;
}): SituacaoDesconto | null {
  if (o.descontoAutorizadoEm) return "liberado";
  if (o.descontoSolicitadoEm) return "aguardando";
  if (!o.exigeAutorizacaoDesconto) return null;
  return o.descontoRecusadoEm ? "recusado" : "bloqueado";
}

export const orcamentoQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  status: statusOrcamentoSchema.optional(),
  /** Filtra por quem originou: "só o que o supervisor vendeu". */
  origem: origemVendaSchema.optional(),
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  clienteId: z.string().uuid().optional(),
  oportunidadeId: z.string().uuid().optional(),
  dataInicio: dataCoagida()
    .optional()
    .describe("Filtra createdAt >= dataInicio (uso: agenda)"),
  dataFim: dataCoagida()
    .optional()
    .describe("Filtra createdAt <= dataFim (uso: agenda)"),
  retornoInicio: dataCoagida()
    .optional()
    .describe("Filtra dataRetorno >= retornoInicio (uso: agenda no celular)"),
  retornoFim: dataCoagida()
    .optional()
    .describe("Filtra dataRetorno <= retornoFim (uso: agenda no celular)"),
  validadeInicio: dataCoagida()
    .optional()
    .describe("Filtra dataValidade >= validadeInicio"),
  validadeFim: dataCoagida()
    .optional()
    .describe("Filtra dataValidade <= validadeFim"),
  /**
   * Situação em um só filtro: **aberto** (rascunho ou enviado, dentro da
   * validade e ainda não faturado), **vencido** (expirado, ou aberto com a
   * validade já passada) e **faturado** (pedido faturado, total ou parcial, no
   * ERP).
   */
  situacao: z.enum(["aberto", "vencido", "faturado"]).optional(),
  /** Pedido faturado com alguma nota nesta situação de entrega. */
  entrega: filtroEntregaSchema.optional(),
  /** Trava de desconto — ver situacaoDescontoOrcamento. */
  desconto: situacaoDescontoFiltroSchema.optional(),
  /**
   * Recorte pelo vendedor ligado ao usuário, somado ao escopo: **minha** = só
   * os orçamentos do próprio vendedor; **equipe** = ele e toda a árvore abaixo;
   * **outras** = fora da árvore (só tem efeito para quem vê além dela —
   * Administrador ou "atende outras carteiras"). Sem vendedor ligado, ignorado.
   */
  carteira: z.enum(["minha", "equipe", "outras"]).optional(),
});
export type OrcamentoQuery = z.infer<typeof orcamentoQuerySchema>;

export const ORCAMENTO_EXAMPLE: Orcamento = {
  id: "0d1e2f3a-4b5c-4d6e-7f80-91a2b3c4d5e6",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  codigoErp: null,
  numero: 128,
  clienteId: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  oportunidadeId: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
  condicaoPagamentoId: "e1f2a3b4-5c6d-4e7f-8091-a2b3c4d5e6f7",
  titulo: "Proposta — reposição de estoque linha de limpeza",
  status: "enviado",
  origem: "vendedor",
  dataValidade: "2026-08-20T00:00:00.000Z",
  dataRetorno: "2026-08-11T00:00:00.000Z",
  observacao: "",
  vlrTotal: 3676.5,
  ativo: true,
  descontoSolicitadoEm: null,
  descontoSolicitadoPor: null,
  descontoAutorizadoEm: null,
  descontoAutorizadoPor: null,
  situacaoErp: null,
  situacaoErpEm: null,
  comQuebra: false,
  erroIntegracao: null,
  erroIntegracaoEm: null,
  notasErp: null,
  itensErp: null,
  cliente: {
    id: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
    razaoSocial: "MERCADO ANDRADE LTDA",
    nomeFantasia: "MERCADO ANDRADE",
  },
  vendedor: {
    id: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
    nome: "CARLOS SILVA",
    nomeReduzido: "CARLOS",
    email: "carlos@andrade.com.br",
    telefone: "67999887766",
  },
  oportunidade: {
    id: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
    titulo: "Reposição de estoque — linha de limpeza",
  },
  condicaoPagamento: {
    id: "e1f2a3b4-5c6d-4e7f-8091-a2b3c4d5e6f7",
    descricao: "30/60/90 DIAS",
  },
  itens: [
    {
      id: "c1d2e3f4-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      orcamentoId: "0d1e2f3a-4b5c-4d6e-7f80-91a2b3c4d5e6",
      produtoId: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4",
      quantidade: 5,
      vlrTabela: 735.3,
      vlrUnitario: 735.3,
      percDesconto: null,
      vlrDesconto: 0,
      vlrTotal: 3676.5,
      produto: {
        id: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4",
        codigoErp: "11400443",
        descricao: "DETERGENTE NEUTRO 5L",
        unidade: "GL",
        fotos: [],
      },
    },
  ],
  createdAt: "2026-08-04T12:00:00.000Z",
  updatedAt: "2026-08-04T12:00:00.000Z",
  createdBy: null,
  updatedBy: null,
};

export const ORCAMENTO_CREATE_EXAMPLE: OrcamentoCreate = {
  clienteId: "d4e5f6a7-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  vendedorId: "b7c2c1de-4a45-4b8a-9f2e-6a1d6c1e9f10",
  oportunidadeId: "a1b2c3d4-5e6f-4708-9a0b-1c2d3e4f5a6b",
  condicaoPagamentoId: "e1f2a3b4-5c6d-4e7f-8091-a2b3c4d5e6f7",
  titulo: "Proposta — reposição de estoque linha de limpeza",
  status: "rascunho",
  dataValidade: new Date("2026-08-20T00:00:00.000Z"),
  dataRetorno: new Date("2026-08-11T00:00:00.000Z"),
  observacao: "",
  ativo: true,
  itens: [
    {
      produtoId: "9e8d7c6b-5a49-4382-b1c0-d9e8f7a6b5c4",
      quantidade: 5,
      vlrUnitario: 735.3,
    },
  ],
};
