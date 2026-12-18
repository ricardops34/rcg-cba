import { z } from "zod";

// Integração com as transportadoras que usam o SSW
// (docs/planos/2026-12-17-transportadora-integracao.md). Tudo nasce desligado e
// é ligado em cada transportadora, no cadastro.

/** O que se liga em cada transportadora. */
export const RECURSOS_TRANSPORTADORA = [
  "receberOcorrencias",
  "receberCte",
  "receberFaturas",
  "rastrearComSenha",
  "cotarFrete",
  "pedirColeta",
  "enviarNotas",
] as const;
export type RecursoTransportadora = (typeof RECURSOS_TRANSPORTADORA)[number];

const recursosFields = {
  receberOcorrencias: z.boolean(),
  receberCte: z.boolean(),
  receberFaturas: z.boolean(),
  rastrearComSenha: z.boolean(),
  cotarFrete: z.boolean(),
  pedirColeta: z.boolean(),
  enviarNotas: z.boolean(),
};

const texto = (max: number) => z.string().trim().max(max);

/** O que fica em `transportadoras.integracao`. Sem segredo. */
export const transportadoraIntegracaoConfigSchema = z.object({
  ...recursosFields,
  /** Sigla da transportadora no SSW (3 letras). */
  dominio: texto(10),
  usuario: texto(60),
  /** Tipo de mercadoria no cadastro da transportadora; 1 é o padrão do SSW. */
  mercadoria: z.number().int().min(1).max(9999),
});
export type TransportadoraIntegracaoConfig = z.infer<typeof transportadoraIntegracaoConfigSchema>;

export const INTEGRACAO_DESLIGADA: TransportadoraIntegracaoConfig = {
  receberOcorrencias: false,
  receberCte: false,
  receberFaturas: false,
  rastrearComSenha: false,
  cotarFrete: false,
  pedirColeta: false,
  enviarNotas: false,
  dominio: "",
  usuario: "",
  mercadoria: 1,
};

/** Precisam de domínio, usuário e senha de acesso. */
export const RECURSOS_COM_ACESSO = ["cotarFrete", "pedirColeta", "enviarNotas"] as const;
/** A transportadora é quem chama: precisam do endereço secreto. */
export const RECURSOS_RECEBIDOS = ["receberOcorrencias", "receberCte", "receberFaturas"] as const;

/** Senha ausente mantém a gravada; vazia apaga. */
export const transportadoraIntegracaoUpdateSchema = transportadoraIntegracaoConfigSchema.extend({
  acessoSenha: z.string().max(200).optional(),
  rastreioSenha: z.string().max(200).optional(),
});
export type TransportadoraIntegracaoUpdate = z.infer<typeof transportadoraIntegracaoUpdateSchema>;

export const TIPOS_AVISO_TRANSPORTADORA = ["ocorrencias", "cte", "faturas"] as const;
export type TipoAvisoTransportadora = (typeof TIPOS_AVISO_TRANSPORTADORA)[number];

const avisoRecebidoSchema = z.object({
  em: z.string(),
  ok: z.boolean(),
  mensagem: z.string(),
});
export type AvisoRecebido = z.infer<typeof avisoRecebidoSchema>;

/** GET /transportadoras/{id}/integracao. Nunca traz senha. */
export const transportadoraIntegracaoSchema = z.object({
  config: transportadoraIntegracaoConfigSchema,
  temAcessoSenha: z.boolean(),
  temRastreioSenha: z.boolean(),
  /** Um por tipo; nulo enquanto não for gerado. */
  enderecos: z.object({ ocorrencias: z.string(), cte: z.string(), faturas: z.string() }).nullable(),
  recebidos: z.object({
    ocorrencias: avisoRecebidoSchema.nullable(),
    cte: avisoRecebidoSchema.nullable(),
    faturas: avisoRecebidoSchema.nullable(),
  }),
});
export type TransportadoraIntegracao = z.infer<typeof transportadoraIntegracaoSchema>;

/** Cobrança de um CT-e na fatura da transportadora. */
export const faturaFreteSchema = z.object({
  numero: z.string(),
  emissao: z.string().nullable(),
  vencimento: z.string().nullable(),
  valorFatura: z.number(),
  /** Quanto foi cobrado por este CT-e. */
  valorCobrado: z.number(),
  link: z.string().nullable(),
});
export type FaturaFrete = z.infer<typeof faturaFreteSchema>;

// ------------------------------------------------------------- cotação

/** GET /orcamentos/{id}/frete: de onde a cotação parte. */
export const freteOrcamentoSchema = z.object({
  /** Vazia = nenhuma transportadora com a cotação ligada. */
  transportadoras: z.array(z.object({ id: z.string(), nome: z.string() })),
  cepDestino: z.string().nullable(),
  valor: z.number(),
  pesoKg: z.number(),
  /** Produtos sem peso no cadastro: o total está menor do que é. */
  produtosSemPeso: z.number().int(),
});
export type FreteOrcamento = z.infer<typeof freteOrcamentoSchema>;

export const freteCotarSchema = z.object({
  cepDestino: z.string().regex(/^\d{8}$/, "Informe o CEP com 8 dígitos"),
  valor: z.number().positive("Informe o valor da mercadoria"),
  pesoKg: z.number().positive("Informe o peso"),
  volumes: z.number().int().min(1, "Informe os volumes").max(99999),
});
export type FreteCotar = z.infer<typeof freteCotarSchema>;

export const freteCotacaoSchema = z.object({
  transportadoraId: z.string(),
  nome: z.string(),
  /** Nulo = não cotou; o motivo está em `mensagem`. */
  total: z.number().nullable(),
  prazoDias: z.number().int().nullable(),
  /** AAAA-MM-DD. */
  previsao: z.string().nullable(),
  componentes: z.array(z.object({ nome: z.string(), valor: z.number() })),
  mensagem: z.string().nullable(),
});
export type FreteCotacao = z.infer<typeof freteCotacaoSchema>;

// ------------------------------------------------ coleta e envio da nota

/** GET /notas-saida/{id}/transportadora. */
export const notaTransportadoraSchema = z.object({
  /** Nula = a transportadora da nota não tem nenhum dos dois ligado. */
  transportadora: z.string().nullable(),
  podePedirColeta: z.boolean(),
  podeEnviarNota: z.boolean(),
  volumes: z.number().nullable(),
  pesoKg: z.number().nullable(),
  coletaPedidaEm: z.string().nullable(),
  coletaNumero: z.string().nullable(),
  envioEm: z.string().nullable(),
  envioProtocolo: z.string().nullable(),
});
export type NotaTransportadora = z.infer<typeof notaTransportadoraSchema>;

const carga = {
  volumes: z.number().int().min(1, "Informe os volumes").max(99999),
  pesoKg: z.number().positive("Informe o peso"),
  /** Pedir de novo o que já foi pedido. */
  repetir: z.boolean().optional(),
};
export const notaEnviarTransportadoraSchema = z.object(carga);
export type NotaEnviarTransportadora = z.infer<typeof notaEnviarTransportadoraSchema>;

export const notaColetaSchema = z.object({
  ...carga,
  /** AAAA-MM-DDTHH:mm, hora local: até quando a transportadora pode coletar. */
  limite: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Informe a data e a hora"),
  solicitante: texto(60).min(1, "Informe quem solicita"),
  observacao: texto(500).optional(),
});
export type NotaColeta = z.infer<typeof notaColetaSchema>;

/** POST /entregas/caixa-faturas/teste: o que a caixa das faturas tem. */
export interface CaixaFaturasTeste {
  caixa: string;
  /** Até quantos dias atrás a busca olhou. */
  dias: number;
  /** Mensagens do SSW na caixa nesse período. */
  mensagens: number;
  /** Das mais recentes lidas, quantas eram fatura com comprovantes. */
  faturas: number;
  comprovantes: number;
  /** Linhas que a plataforma liga a uma nota de saída (número + transportadora). */
  notasEncontradas: number;
  jaComCanhoto: number;
}

