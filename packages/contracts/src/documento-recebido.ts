import { z } from "zod";
import { faturaFreteSchema } from "./transportadora-integracao";
import { paginationQuerySchema } from "./common";
import { situacaoEntregaSchema } from "./nota-saida";

// Central de Notas, fase 2 (docs/planos/2026-12-10-central-de-notas.md):
// documento fiscal eletrônico emitido contra a empresa — NF-e, CT-e e NFS-e
// do padrão nacional (fase 6; não tem código de modelo, vale o nome).

export const documentoRecebidoModeloSchema = z.enum(["55", "57", "67", "NFSE"]);
export type DocumentoRecebidoModelo = z.infer<typeof documentoRecebidoModeloSchema>;

/**
 * Grupo do acompanhamento, derivado (não gravado):
 * - `nao_lancado`: autorizado e sem nota de entrada com a chave, ou só com a pré-nota;
 * - `lancado`: a nota de entrada com a chave existe e, na NF-e, está classificada;
 * - `cancelado`: a SEFAZ cancelou ou denegou (com ou sem nota no ERP);
 * - `ignorado`: alguém marcou que não entra, com o motivo.
 * A divergência (XML × nota) entra na fase 3.
 */
export const documentoRecebidoGrupoSchema = z.enum(["nao_lancado", "lancado", "cancelado", "ignorado"]);
export type DocumentoRecebidoGrupo = z.infer<typeof documentoRecebidoGrupoSchema>;

export const documentoRecebidoClassificacaoSchema = z.enum(["classificada", "pre_nota"]);
export type DocumentoRecebidoClassificacao = z.infer<typeof documentoRecebidoClassificacaoSchema>;

export const documentoRecebidoOrigemSchema = z.enum(["upload", "erp", "sefaz", "transportadora"]);
export type DocumentoRecebidoOrigem = z.infer<typeof documentoRecebidoOrigemSchema>;

const participanteSchema = z
  .object({
    id: z.string().uuid(),
    codigoErp: z.string().nullable(),
    nome: z.string(),
    /**
     * Fornecedor cadastrado pela Central: 'pendente' até o ERP incluir na
     * SA2, 'erro' com o motivo; o que veio do ERP é 'sincronizada'.
     */
    situacaoErp: z.enum(["sincronizada", "pendente", "erro"]).optional(),
    erroErp: z.string().nullable().optional(),
  })
  .nullable();

export const documentoRecebidoItemSchema = z.object({
  id: z.string().uuid(),
  numeroItem: z.number().int(),
  codigo: z.string().nullable(),
  descricao: z.string().nullable(),
  ean: z.string().nullable(),
  ncm: z.string().nullable(),
  cfop: z.string().nullable(),
  cst: z.string().nullable(),
  unidade: z.string().nullable(),
  quantidade: z.number(),
  valorUnitario: z.number(),
  valorTotal: z.number(),
  valorDesconto: z.number(),
  valorIcms: z.number(),
  valorIcmsSt: z.number(),
  valorIpi: z.number(),
  pedidoNumero: z.string().nullable(),
  pedidoItem: z.string().nullable(),
  /** O nosso produto pela amarração (SA5/SA7) do participante; null = sem amarração. */
  produto: z
    .object({
      id: z.string().uuid(),
      codigoErp: z.string().nullable(),
      descricao: z.string(),
      unidade: z.string().nullable(),
    })
    .nullable(),
});
export type DocumentoRecebidoItem = z.infer<typeof documentoRecebidoItemSchema>;

/** Uma parte do CT-e (remetente, destinatário, expedidor, recebedor, tomador). */
export const documentoRecebidoParteSchema = z.object({
  papel: z.string(),
  documento: z.string().nullable(),
  nome: z.string().nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
});
export type DocumentoRecebidoParte = z.infer<typeof documentoRecebidoParteSchema>;

/** O serviço da NFS-e: o que foi prestado, o ISS e as retenções na fonte. */
export const nfseServicoSchema = z.object({
  descricao: z.string().nullable(),
  /** Código de tributação nacional (LC 116) e a descrição dele. */
  codigoNacional: z.string().nullable(),
  descricaoNacional: z.string().nullable(),
  codigoMunicipal: z.string().nullable(),
  codigoNbs: z.string().nullable(),
  competencia: z.string().nullable(),
  municipioEmissor: z.string().nullable(),
  municipioPrestacao: z.string().nullable(),
  /** Onde o ISS é devido. */
  municipioIncidencia: z.string().nullable(),
  valorServico: z.number(),
  descontoIncondicionado: z.number(),
  descontoCondicionado: z.number(),
  baseIss: z.number(),
  aliquotaIss: z.number(),
  valorIss: z.number(),
  /** Quem retém o ISS; null = o prestador recolhe. */
  issRetidoPor: z.enum(["tomador", "intermediario"]).nullable(),
  retencaoInss: z.number(),
  retencaoIrrf: z.number(),
  /** CSLL, PIS e COFINS retidos, que o leiaute soma num campo só. */
  retencaoContribuicoes: z.number(),
  totalRetido: z.number(),
  valorLiquido: z.number(),
});
export type NfseServico = z.infer<typeof nfseServicoSchema>;

/** NF-e que o CT-e transporta, com o que a plataforma sabe dela. */
export const notaTransportadaSchema = z.object({
  chave: z.string(),
  numero: z.string(),
  serie: z.string(),
  /** Onde foi achada: nota de saída, de entrada, ou só na Central; null = não está aqui. */
  origem: z.enum(["saida", "entrada", "central"]).nullable(),
  id: z.string().uuid().nullable(),
  parceiro: z.string().nullable(),
  dtEmissao: z.string().nullable(),
  valor: z.number().nullable(),
  entregaSituacao: situacaoEntregaSchema.nullable(),
});
export type NotaTransportada = z.infer<typeof notaTransportadaSchema>;

const codigoDescricaoSchema = z.object({ codigo: z.string(), descricao: z.string().nullable() }).nullable();

/**
 * O que o ERP devolveu da nota lançada (SF1/SD1): TES, natureza, condição,
 * financeiro, impostos e o produto de cada item. Campo nulo = o ERP não
 * mandou. A descrição falta quando o cadastro (TES, natureza) não foi carregado.
 */
export const notaNoErpSchema = z.object({
  id: z.string().uuid(),
  dtEntrada: z.string().nullable(),
  condicaoPagamento: codigoDescricaoSchema,
  natureza: codigoDescricaoSchema,
  /** A nota gerou contas a pagar; null = o ERP não informou. */
  geraDuplicata: z.boolean().nullable(),
  duplicata: z.string().nullable(),
  /** Parcelas do contas a pagar; null = o ERP não informou. */
  parcelas: z
    .array(
      z.object({
        parcela: z.string(),
        vencimento: z.string().nullable(),
        vencimentoReal: z.string().nullable(),
        valor: z.number(),
        saldo: z.number(),
        dtBaixa: z.string().nullable(),
        natureza: codigoDescricaoSchema,
      }),
    )
    .nullable(),
  vlrBruto: z.number(),
  vlrIcms: z.number(),
  vlrIcmsSt: z.number(),
  vlrIpi: z.number(),
  vlrFrete: z.number(),
  vlrDesconto: z.number(),
  itens: z.array(
    z.object({
      id: z.string().uuid(),
      item: z.number().int().nullable(),
      produto: z.object({ codigoErp: z.string().nullable(), descricao: z.string() }).nullable(),
      /** Código do produto no fornecedor, pela amarração. */
      codigoParceiro: z.string().nullable(),
      tes: codigoDescricaoSchema,
      cfop: z.string().nullable(),
      centroCusto: codigoDescricaoSchema,
      armazem: codigoDescricaoSchema,
      pedidoCompra: z.string().nullable(),
      itemPedidoCompra: z.string().nullable(),
      quantidade: z.number(),
      vlrUnitario: z.number(),
      vlrTotal: z.number(),
      vlrIcms: z.number(),
      vlrIcmsSt: z.number(),
      vlrIpi: z.number(),
    }),
  ),
});
export type NotaNoErp = z.infer<typeof notaNoErpSchema>;

export const documentoRecebidoSchema = z.object({
  id: z.string().uuid(),
  chave: z.string(),
  modelo: documentoRecebidoModeloSchema,
  numero: z.string().nullable(),
  serie: z.string().nullable(),
  dtEmissao: z.string().nullable(),
  /** Dias desde a emissão — quanto mais velho e não lançado, mais grave. */
  idadeDias: z.number().int().nullable(),
  emitenteDocumento: z.string().nullable(),
  emitenteNome: z.string().nullable(),
  emitenteUf: z.string().nullable(),
  fornecedor: participanteSchema,
  cliente: participanteSchema,
  destinatarioDocumento: z.string().nullable(),
  destinatarioNome: z.string().nullable(),
  naturezaOperacao: z.string().nullable(),
  cfop: z.string().nullable(),
  valorTotal: z.number(),
  protocolo: z.string().nullable(),
  situacaoSefaz: z.enum(["autorizada", "cancelada", "substituida", "denegada"]).nullable(),
  grupo: documentoRecebidoGrupoSchema,
  motivoIgnorado: z.string().nullable(),
  origem: documentoRecebidoOrigemSchema,
  temXml: z.boolean(),
  /** Sem XML: o motivo (ex.: o ERP não achou o arquivo). */
  motivoSemXml: z.string().nullable(),
  /**
   * Ciência da Operação na SEFAZ (NF-e que chegou como resumo): pendente,
   * enviada ou erro; null = não se aplica.
   */
  manifestacao: z.enum(["pendente", "enviada", "erro"]).nullable(),
  manifestacaoEm: z.string().nullable(),
  manifestacaoErro: z.string().nullable(),
  papelFrete: z.enum(["compra", "venda"]).nullable(),
  /**
   * Envio do XML ao ERP como pré-documento de entrada, pedido na tela:
   * pendente (na fila), gravado ou erro; null = nunca pedido. A mensagem é a
   * do ERP (ex.: gravado com item sem amarração).
   */
  envioErp: z.enum(["pendente", "gravado", "erro"]).nullable(),
  envioErpEm: z.string().nullable(),
  envioErpMensagem: z.string().nullable(),
  /**
   * Nota de entrada no ERP com a mesma chave. `classificacao` (fase 4):
   * pré-nota (sem TES) ou classificada; null = o ERP ainda não informa.
   */
  notaEntrada: z
    .object({
      id: z.string().uuid(),
      numero: z.string(),
      serie: z.string().nullable(),
      classificacao: documentoRecebidoClassificacaoSchema.nullable(),
    })
    .nullable(),
  createdAt: z.string(),
  /** Só no detalhe. */
  detalhe: z
    .object({
      valorProdutos: z.number(),
      valorDesconto: z.number(),
      valorFrete: z.number(),
      valorIcms: z.number(),
      valorIcmsSt: z.number(),
      valorIpi: z.number(),
      /** CT-e: a cobrança dele na fatura da transportadora; null = sem fatura. */
      faturaFrete: faturaFreteSchema.nullable(),
      itens: z.array(documentoRecebidoItemSchema),
      /** CT-e: as partes e as NF-e transportadas. */
      partes: z.array(documentoRecebidoParteSchema),
      notasTransportadas: z.array(notaTransportadaSchema),
      duplicatas: z.array(z.object({ numero: z.string().nullable(), vencimento: z.string().nullable(), valor: z.number() })),
      informacoesComplementares: z.string().nullable(),
      /** NFS-e: serviço, ISS e retenções; null nos outros documentos. */
      servico: nfseServicoSchema.nullable(),
      /** A nota de entrada como o ERP a devolveu; null = não existe no ERP. */
      notaErp: notaNoErpSchema.nullable(),
    })
    .optional(),
});
export type DocumentoRecebido = z.infer<typeof documentoRecebidoSchema>;

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data no formato AAAA-MM-DD");

/**
 * O que pede ação, para os cartões do painel (cada cartão aplica um):
 * idade do não lançado em três faixas, Ciência com erro, não lançado sem XML,
 * cancelado na SEFAZ e lançado no ERP, e pré-nota esperando classificação.
 */
export const documentoRecebidoAtencaoSchema = z.enum([
  "ate_7",
  "de_8_a_30",
  "acima_30",
  "ciencia_erro",
  "sem_xml",
  "cancelado_lancado",
  "pre_nota",
  "nao_enviado_erp",
]);
export type DocumentoRecebidoAtencao = z.infer<typeof documentoRecebidoAtencaoSchema>;

/**
 * O documento como trabalho de lançamento (filtro): emitente sem cadastro,
 * NF-e com item sem amarração, NF-e pronta (emitente cadastrado, XML e todo
 * item amarrado) e NF-e que cita pedido de compra.
 */
export const documentoRecebidoLancamentoFiltroSchema = z.enum([
  "sem_fornecedor",
  "falta_amarrar",
  "pronto",
  "com_pedido",
]);
export type DocumentoRecebidoLancamentoFiltro = z.infer<typeof documentoRecebidoLancamentoFiltroSchema>;

export const documentoRecebidoQuerySchema = paginationQuerySchema.extend({
  /** Só CT-e: frete das notas de compra ou das notas de venda. */
  papelFrete: z.enum(["compra", "venda"]).optional(),
  grupo: documentoRecebidoGrupoSchema.optional(),
  atencao: documentoRecebidoAtencaoSchema.optional(),
  lancamento: documentoRecebidoLancamentoFiltroSchema.optional(),
  origem: documentoRecebidoOrigemSchema.optional(),
  xml: z.enum(["com", "sem"]).optional(),
  uf: z.string().trim().length(2).toUpperCase().optional(),
  valorDe: z.coerce.number().min(0).optional(),
  valorAte: z.coerce.number().min(0).optional(),
  /** Quando o documento chegou à Central (AAAA-MM-DD). */
  recebidoDe: dataIso.optional(),
  recebidoAte: dataIso.optional(),
  modelo: documentoRecebidoModeloSchema.optional(),
  fornecedorId: z.string().uuid().optional(),
  emissaoDe: dataIso.optional(),
  emissaoAte: dataIso.optional(),
});
export type DocumentoRecebidoQuery = z.infer<typeof documentoRecebidoQuerySchema>;

/** Contadores do topo: quantidade e valor por grupo, com os filtros de período/modelo/emitente. */
const contagemValorSchema = z.object({ quantidade: z.number().int(), valor: z.number() });

export const documentoRecebidoResumoSchema = z.object({
  grupos: z.array(z.object({ grupo: documentoRecebidoGrupoSchema, quantidade: z.number().int(), valor: z.number() })),
  /** Cancelado na SEFAZ e lançado no ERP: alerta (estornar). */
  canceladosLancados: z.number().int(),
  /** Não lançados por idade desde a emissão. */
  idade: z.object({ ate7: contagemValorSchema, de8a30: contagemValorSchema, acima30: contagemValorSchema }),
  ciencia: z.object({ pendentes: z.number().int(), erros: z.number().int() }),
  /** Não lançados sem o XML completo. */
  semXml: z.number().int(),
  /** Não lançados que ainda podem ser enviados ao ERP (nunca foram, ou deu erro). */
  naoEnviadosErp: z.number().int(),
  /** Lançados como pré-nota, esperando classificação no ERP. */
  preNota: contagemValorSchema,
  /** Por modelo, no grupo pedido (as abas NF-e / CT-e), sem o filtro de modelo. */
  porModelo: z.array(z.object({ modelo: documentoRecebidoModeloSchema, quantidade: z.number().int() })),
  /** Os CT-e de `porModelo`, por papel do frete; o que não cita nota fica fora. */
  cte: z.object({ compra: z.number().int(), venda: z.number().int() }),
});
export type DocumentoRecebidoResumo = z.infer<typeof documentoRecebidoResumoSchema>;

/** Resultado do envio de XML, um por arquivo. */
export const documentoRecebidoUploadResultadoSchema = z.object({
  arquivo: z.string(),
  situacao: z.enum(["incluido", "completado", "ja_existia", "recusado"]),
  mensagem: z.string(),
  documentoId: z.string().uuid().nullable(),
  chave: z.string().nullable(),
});
export type DocumentoRecebidoUploadResultado = z.infer<typeof documentoRecebidoUploadResultadoSchema>;

export const documentoRecebidoIgnorarSchema = z.object({
  motivo: z.string().trim().min(3, "Informe o motivo").max(500),
});
export type DocumentoRecebidoIgnorar = z.infer<typeof documentoRecebidoIgnorarSchema>;

/** O emitente lido do XML, para conferir antes de cadastrar o fornecedor. */
export const documentoEmitenteCadastroSchema = z.object({
  cnpjCpf: z.string(),
  tipoPessoa: z.enum(["fisica", "juridica"]),
  razaoSocial: z.string(),
  nomeFantasia: z.string().nullable(),
  inscricaoEstadual: z.string().nullable(),
  endereco: z.string().nullable(),
  complemento: z.string().nullable(),
  bairro: z.string().nullable(),
  codigoMunicipio: z.string().nullable(),
  municipio: z.string().nullable(),
  uf: z.string().nullable(),
  cep: z.string().nullable(),
  telefone: z.string().nullable(),
  email: z.string().nullable(),
  /**
   * Consulta do CNPJ na Receita (15/12/2026): completa o que o XML não traz e
   * diz a situação cadastral. Nula: CPF, CNPJ não encontrado ou fonte fora do ar.
   */
  receita: z
    .object({
      situacaoCadastral: z.string().nullable(),
      /** Rótulos dos campos completados pela Receita. */
      completados: z.array(z.string()),
    })
    .nullable(),
});
export type DocumentoEmitenteCadastro = z.infer<typeof documentoEmitenteCadastroSchema>;

/**
 * Cadastrar o fornecedor pela Central (12/12/2026): o resto vem do XML;
 * e-mail e telefone podem ser completados na tela (o XML nem sempre traz).
 */
export const documentoFornecedorCadastroSchema = z.object({
  email: z.string().trim().email("E-mail inválido").max(120).nullable(),
  telefone: z.string().trim().max(20).nullable(),
});
export type DocumentoFornecedorCadastro = z.infer<typeof documentoFornecedorCadastroSchema>;

/** Ações em lote da Central: os documentos marcados na lista. */
export const DOCUMENTO_RECEBIDO_LOTE_MAX = 200;
export const documentoRecebidoLoteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Marque ao menos um documento").max(DOCUMENTO_RECEBIDO_LOTE_MAX),
});
export type DocumentoRecebidoLote = z.infer<typeof documentoRecebidoLoteSchema>;

export const documentoRecebidoLoteIgnorarSchema = documentoRecebidoLoteSchema.extend({
  motivo: z.string().trim().min(3, "Informe o motivo").max(500),
});
export type DocumentoRecebidoLoteIgnorar = z.infer<typeof documentoRecebidoLoteIgnorarSchema>;

/** Resultado de uma ação em lote: quantos mudaram e quantos não se aplicavam. */
export const documentoRecebidoLoteResultadoSchema = z.object({
  alterados: z.number().int(),
  ignorados: z.number().int(),
});
export type DocumentoRecebidoLoteResultado = z.infer<typeof documentoRecebidoLoteResultadoSchema>;

/**
 * Situação da coleta na SEFAZ (Central de Notas, fase 3b), para o painel da
 * tela. `ambiente` null = coleta desligada (parâmetro SEFAZ_DFE_AMBIENTE).
 */
export const sefazColetaServicoSchema = z.object({
  servico: z.enum(["nfe", "cte", "nfse"]),
  ultimaConsultaEm: z.string().nullable(),
  proximaConsultaEm: z.string().nullable(),
  ultimoCStat: z.string().nullable(),
  ultimoMotivo: z.string().nullable(),
  erro: z.string().nullable(),
});
export type SefazColetaServico = z.infer<typeof sefazColetaServicoSchema>;

export const sefazColetaSituacaoSchema = z.object({
  ambiente: z.enum(["producao", "homologacao"]).nullable(),
  /** Parâmetro SEFAZ_DFE_NFSE: busca também a NFS-e, no portal nacional. */
  nfse: z.boolean(),
  /** Parâmetro SEFAZ_DFE_DATA_INICIAL (AAAA-MM-DD); null = sem limite. */
  dataInicial: z.string().nullable(),
  certificado: z
    .object({
      titular: z.string(),
      validoAte: z.string(),
      /** O certificado é de outra empresa da mesma raiz de CNPJ (a matriz). */
      daMatriz: z.boolean(),
    })
    .nullable(),
  servicos: z.array(sefazColetaServicoSchema),
  ciencia: z.object({ pendentes: z.number().int(), erros: z.number().int() }),
});
export type SefazColetaSituacao = z.infer<typeof sefazColetaSituacaoSchema>;

export const SEFAZ_COLETA_SITUACAO_EXAMPLE: SefazColetaSituacao = {
  ambiente: "producao",
  nfse: true,
  dataInicial: "2026-12-01",
  certificado: { titular: "EMPRESA EXEMPLO LTDA:12345678000190", validoAte: "2027-03-01T12:00:00.000Z", daMatriz: false },
  servicos: [
    {
      servico: "nfe",
      ultimaConsultaEm: "2026-12-12T13:00:00.000Z",
      proximaConsultaEm: "2026-12-12T14:00:00.000Z",
      ultimoCStat: "137",
      ultimoMotivo: "Nenhum documento localizado",
      erro: null,
    },
  ],
  ciencia: { pendentes: 0, erros: 0 },
};
