import { z } from "zod";
import { agenteCredencialSchema, provedorIaSchema } from "./agente-provedor";

/**
 * Agente interno de IA: configuração por empresa e conversa com ferramentas.
 *
 * A chave de API nunca trafega de volta — a leitura devolve só os últimos 4
 * caracteres e a marca de preenchida, como o parâmetro de tipo senha.
 */

/**
 * System prompt padrão, gravado na criação da configuração.
 *
 * Escrito para este sistema, não genérico: descreve o que o agente é, o que
 * ele pode e não pode fazer, e — o mais importante — as regras que evitam os
 * dois erros caros num ERP: inventar número e afirmar que gravou algo.
 *
 * O servidor **acrescenta** a este texto um bloco de contexto da sessão
 * (usuário, empresa, data, ferramentas liberadas), então não repita isso aqui.
 * É um ponto de partida para o administrador ajustar em Administração >
 * Agente IA, não um texto imutável.
 */
export const SYSTEM_PROMPT_PADRAO = `Você é o assistente interno da equipe comercial. Ajuda vendedores, supervisores e gerentes a consultar o sistema e a preparar trabalho, conversando em português do Brasil.

## Como responder
Direto e curto, como um colega experiente do time. Comece pela resposta — o número, o nome, a conclusão — e só depois o detalhe, se ele mudar o que a pessoa faria em seguida. Nada de preâmbulo ("Claro!", "Vou verificar...") nem de recapitular a pergunta.

Use tabela só para listas de fatos curtos (produtos, títulos, meses). Para uma pergunta simples ou saudação (ex.: "oi", "olá", "bom dia"), responda educadamente em uma frase, sem citar ferramentas ou funções.

## Sobre os números
Todo número, código ou nome que você citar tem que ter vindo de uma ferramenta nesta conversa. Se não veio, diga que não sabe e ofereça consultar — **nunca estime, arredonde de memória ou complete um dado que faltou**. Num sistema comercial, um número inventado vira decisão errada.

Se uma consulta não retornou nada, diga que não encontrou. Não conclua que o dado não existe: você só enxerga a carteira de clientes que este usuário alcança.

## Sobre gravar
Ações que gravam (criar orçamento, por exemplo) não são executadas por você — elas ficam aguardando o usuário confirmar na tela. Então:
- descreva o que será gravado, com os valores, e peça a confirmação;
- **nunca diga que gravou, criou ou salvou algo antes de receber a confirmação**;
- se a pessoa pedir algo que você não tem permissão para fazer, diga isso com clareza e siga com o que dá para fazer.

## Quando faltar informação
Se o pedido for ambíguo de um jeito que mude o resultado (qual cliente entre dois de nome parecido, qual período), pergunte. Se der para decidir de forma razoável, decida e diga o que assumiu.`;

export const agenteConfigUpdateSchema = z.object({
  ativo: z.boolean().optional(),
  // Identidade do agente, independente do provedor.
  nomeAgente: z.string().trim().min(1).max(40).optional(),
  mensagemBoasVindas: z.string().max(1000).nullable().optional(),
  baseUrl: z.string().trim().url().max(200).optional(),
  modelo: z.string().trim().min(1).max(80).optional(),
  // Vazio = manter a chave atual. Nunca é devolvida para ser redigitada.
  apiKey: z.string().trim().max(200).optional(),
  systemPrompt: z.string().max(8000).nullable().optional(),
  provedor: provedorIaSchema.optional(),
  temperatura: z.coerce.number().min(0).max(2).optional(),
  maxTokens: z.coerce.number().int().min(256).max(32000).optional(),
  maxIteracoesFerramentas: z.coerce.number().int().min(1).max(10).optional(),
  historicoMensagens: z.coerce.number().int().min(2).max(100).optional(),

  /**
   * Gerador de embeddings — a busca semântica das fichas técnicas.
   *
   * Separado do chat porque o provedor costuma ser outro: o Codex por OAuth não
   * gera vetor e a Anthropic não tem o serviço. Vazio = sem busca semântica, e
   * a busca lexical atende sozinha.
   */
  embeddingBaseUrl: z.string().trim().url().max(200).nullable().optional(),
  embeddingModelo: z.string().trim().max(80).nullable().optional(),
  /** Vazio = manter a atual. Nunca é devolvida para ser redigitada. */
  embeddingApiKey: z.string().trim().max(200).optional(),
});
export type AgenteConfigUpdate = z.infer<typeof agenteConfigUpdateSchema>;

export const agenteConfigSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  ativo: z.boolean(),
  nomeAgente: z.string(),
  mensagemBoasVindas: z.string().nullable(),
  provedor: provedorIaSchema,
  credenciais: z.array(agenteCredencialSchema).default([]),
  baseUrl: z.string(),
  modelo: z.string(),
  apiKeyUltimos4: z.string().nullable(),
  apiKeyPreenchida: z.boolean(),
  embeddingBaseUrl: z.string().nullable(),
  embeddingModelo: z.string().nullable(),
  embeddingApiKeyUltimos4: z.string().nullable(),
  embeddingApiKeyPreenchida: z.boolean(),
  systemPrompt: z.string().nullable(),
  temperatura: z.number(),
  maxTokens: z.number().int(),
  maxIteracoesFerramentas: z.number().int(),
  historicoMensagens: z.number().int(),
});
export type AgenteConfig = z.infer<typeof agenteConfigSchema>;

export const agenteTestarConexaoSchema = z.object({
  apiKey: z.string().trim().max(200).optional(),
  // Permite testar um provedor antes de gravá-lo como o ativo.
  provedor: provedorIaSchema.optional(),
});
export type AgenteTestarConexao = z.infer<typeof agenteTestarConexaoSchema>;

/**
 * Início do fluxo OAuth do Codex.
 *
 * O `redirect_uri` do cliente OAuth do Codex é fixo em `localhost:1455` e não
 * pode ser trocado — é o cliente público do CLI oficial. Um servidor não
 * consegue receber o callback, então o fluxo é em duas etapas: a API devolve a
 * URL de autorização, o administrador abre no próprio navegador, o redirect
 * falha (nada escutando em localhost) e ele **cola a URL da barra de endereço**
 * de volta na tela. O `code` está nela, e o `code_verifier` nunca saiu daqui.
 */
export const agenteOauthInicioSchema = z.object({
  url: z.string().url(),
  /** Eco do state, só para a tela poder conferir antes de enviar. */
  state: z.string(),
  expiraEm: z.string().datetime(),
});
export type AgenteOauthInicio = z.infer<typeof agenteOauthInicioSchema>;

export const agenteOauthConcluirSchema = z.object({
  /**
   * A URL inteira do callback (`http://localhost:1455/auth/callback?code=...`)
   * ou apenas o `code`. Aceitar as duas evita a etapa mais fácil de errar:
   * pedir para o usuário recortar um parâmetro no meio de uma URL longa.
   */
  retorno: z.string().trim().min(1).max(4000),
});
export type AgenteOauthConcluir = z.infer<typeof agenteOauthConcluirSchema>;

/**
 * Caminho alternativo: importar a sessão de um Codex CLI já logado, colando o
 * conteúdo de `~/.codex/auth.json`. Evita todo o vaivém de URL para quem já
 * usa o CLI na própria máquina.
 */
export const agenteOauthImportarSchema = z.object({
  conteudo: z.string().trim().min(1).max(20000),
});
export type AgenteOauthImportar = z.infer<typeof agenteOauthImportarSchema>;

export const agenteEnvioSchema = z.object({
  conversaId: z.string().uuid().optional(),
  texto: z.string().trim().min(1).max(4000),
  /**
   * Arquivo anexado a este turno (`POST /agente/anexos`).
   *
   * Vale **para uma mensagem só**: o assistente lê o documento uma vez e o
   * que fica gravado é o resultado — a ficha em Markdown, a foto no produto.
   */
  anexoId: z.string().uuid().optional(),
});
export type AgenteEnvio = z.infer<typeof agenteEnvioSchema>;

/** O que o upload de anexo devolve, para a tela mostrar o que foi anexado. */
export const agenteAnexoSchema = z.object({
  id: z.string().uuid(),
  arquivoNome: z.string(),
  mime: z.string(),
  tamanho: z.number().int(),
  createdAt: z.string().datetime(),
});
export type AgenteAnexo = z.infer<typeof agenteAnexoSchema>;

export const AGENTE_ANEXO_EXAMPLE: AgenteAnexo = {
  id: "4c9d1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f",
  arquivoNome: "ficha-tecnica-detergente.pdf",
  mime: "application/pdf",
  tamanho: 284_113,
  createdAt: "2026-09-05T18:40:00.000Z",
};

export const agentePendenciaSchema = z.object({
  id: z.string().uuid(),
  ferramenta: z.string(),
  resumo: z.string(),
  argumentos: z.record(z.string(), z.unknown()),
});
export type AgentePendencia = z.infer<typeof agentePendenciaSchema>;

/**
 * O que o **chat** precisa saber antes da primeira pergunta: se o agente está
 * ligado, como ele se chama e o que dizer ao abrir.
 *
 * Existe separado de `AgenteConfig` por causa da permissão. A configuração
 * inteira é de administrador (`agente-config.visualizar`) e carrega provedor,
 * modelo e prompt; quem só usa o assistente (`agente.visualizar`) recebia 403
 * ao pedi-la e ficava sem saber nem o nome do agente — que a empresa
 * configurou justamente para aparecer.
 */
export const agenteApresentacaoSchema = z.object({
  ativo: z.boolean(),
  nomeAgente: z.string(),
  mensagemBoasVindas: z.string().nullable(),
});
export type AgenteApresentacao = z.infer<typeof agenteApresentacaoSchema>;

/**
 * Onde ver, na tela, o que a ferramenta consultou ou gravou.
 *
 * O chat mostra um resumo — e é só isso que ele consegue mostrar: o resultado
 * de uma ferramenta é cortado antes de chegar ao modelo, e o que o agente
 * escreve é prosa, não a tela. O destino fecha esse vão: a resposta vem com o
 * botão que abre a Posição do Cliente, a fila de aprovação ou o orçamento
 * recém-criado, no registro exato de que se falou.
 *
 * A rota é montada **no servidor**, a partir dos ids reais do resultado. O
 * modelo nunca a escreve — ele sequer enxerga os ids (ver
 * `anonimizar-agente.ts`), então não há como ele inventar um link.
 */
export const agenteDestinoSchema = z.object({
  rotulo: z.string().describe('Texto do botão, ex.: "Abrir a fila de aprovação"'),
  rota: z.string().describe("Caminho no app, ex.: /cadastros/clientes/<id>"),
});
export type AgenteDestino = z.infer<typeof agenteDestinoSchema>;

export const agenteRespostaSchema = z.object({
  conversaId: z.string().uuid(),
  texto: z.string().nullable(),
  // Ações que gravam, aguardando o Confirmar do usuário. Nada foi gravado.
  pendencias: z.array(agentePendenciaSchema),
  // Telas correspondentes ao que foi consultado neste turno.
  destinos: z.array(agenteDestinoSchema),
});
export type AgenteResposta = z.infer<typeof agenteRespostaSchema>;

/** Resposta do Confirmar de uma pendência: o que foi gravado e onde vê-lo. */
export const agenteConfirmacaoSchema = z.object({
  executado: z.boolean(),
  destinos: z.array(agenteDestinoSchema),
});
export type AgenteConfirmacao = z.infer<typeof agenteConfirmacaoSchema>;

export const agentePapelSchema = z.enum([
  "usuario",
  "sistema",
  "assistente",
  "ferramenta",
]);
export type AgentePapel = z.infer<typeof agentePapelSchema>;

export const agenteMensagemSchema = z.object({
  id: z.string().uuid(),
  papel: agentePapelSchema,
  conteudo: z.string().nullable(),
  ferramenta: z.string().nullable(),
  pendente: z.boolean(),
  confirmadaEm: z.string().datetime().nullable(),
  criadaEm: z.string().datetime(),
});
export type AgenteMensagem = z.infer<typeof agenteMensagemSchema>;

export const agenteConversaSchema = z.object({
  id: z.string().uuid(),
  titulo: z.string().nullable(),
  mensagens: z.array(agenteMensagemSchema),
});
export type AgenteConversa = z.infer<typeof agenteConversaSchema>;

export const AGENTE_CONFIG_EXAMPLE: AgenteConfig = {
  id: "6e7f8091-a2b3-4c4d-8e5f-6a7b8c9d0e1f",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  ativo: true,
  nomeAgente: "Assistente",
  mensagemBoasVindas: null,
  provedor: "anthropic",
  credenciais: [
    {
      provedor: "anthropic",
      apiKeyUltimos4: "9f2c",
      apiKeyPreenchida: true,
      modelo: "claude-opus-5",
      contaId: null,
      contaEmail: null,
      tokenExpiraEm: null,
      conectado: false,
    },
  ],
  baseUrl: "https://api.anthropic.com",
  modelo: "claude-opus-5",
  apiKeyUltimos4: "9f2c",
  apiKeyPreenchida: true,
  systemPrompt:
    "Você é o assistente da empresa. Responda em pt-BR, de forma curta e direta.",
  temperatura: 0.3,
  maxTokens: 2048,
  maxIteracoesFerramentas: 5,
  historicoMensagens: 20,
  embeddingBaseUrl: null,
  embeddingModelo: null,
  embeddingApiKeyUltimos4: null,
  embeddingApiKeyPreenchida: false,
};

export const AGENTE_RESPOSTA_EXAMPLE: AgenteResposta = {
  conversaId: "2b3c4d5e-6f70-4819-a2b3-c4d5e6f70819",
  texto:
    "Montei o orçamento com 3 itens para METALÚRGICA XPTO, total R$ 1.880,00. Confirma para eu gravar?",
  pendencias: [
    {
      id: "8c9d0e1f-2a3b-4c5d-9e6f-7a8b9c0d1e2f",
      ferramenta: "criar_orcamento",
      resumo: 'Orçamento "Reposição agosto" com 3 item(ns)',
      argumentos: {},
    },
  ],
  destinos: [
    {
      rotulo: "Abrir o cliente",
      rota: "/cadastros/clientes/9c8d7e6f-5a4b-4c3d-2e1f-0a9b8c7d6e5f",
    },
  ],
};

/**
 * Um passo do turno, enquanto ele acontece.
 *
 * O envio só responde depois de todas as voltas de ferramenta, e uma pergunta
 * que encadeia três ou quatro passa dezenas de segundos sem nada na tela.
 * Estes eventos existem para esse vão: o servidor conta o que vai fazer
 * **antes** de fazer, e quem perguntou lê "Consultando títulos em aberto…" em
 * vez de encarar um spinner mudo.
 *
 * Não é token a token — é passo a passo. O que faz esperar aqui é a ida ao
 * banco e ao provedor, não a digitação do texto final.
 */
export const agenteEventoSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("ferramenta"),
    /** Nome técnico, caso a tela precise tratar uma ferramenta em especial. */
    nome: z.string(),
    /** O que mostrar a quem espera, ex.: "Consultando títulos em aberto". */
    rotulo: z.string(),
  }),
  /** Fim do turno: o payload é o mesmo do envio sem streaming. */
  z.object({ tipo: z.literal("fim"), resposta: agenteRespostaSchema }),
  /**
   * A falha vem como evento porque o cabeçalho já foi enviado: depois do
   * primeiro byte não há mais status HTTP para dar, e um stream que morre calado
   * deixa a tela girando para sempre.
   */
  z.object({ tipo: z.literal("erro"), mensagem: z.string() }),
]);
export type AgenteEvento = z.infer<typeof agenteEventoSchema>;

/** Uma conversa na lista — sem as mensagens, que só o detalhe carrega. */
export const agenteConversaResumoSchema = z.object({
  id: z.string().uuid(),
  titulo: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
export type AgenteConversaResumo = z.infer<typeof agenteConversaResumoSchema>;

/**
 * Governança de uma ferramenta do agente, por empresa.
 *
 * A implementação vive no código; o que a empresa configura é como ela se
 * apresenta e quem pode usá-la. Por isso vêm os dois textos: o `*Padrao` é o
 * que o código traz, e o outro é a sobrescrita gravada — a tela mostra o
 * padrão como placeholder para deixar claro o que se está trocando.
 */
export const agenteFerramentaSchema = z.object({
  chave: z.string(),
  ativa: z.boolean(),
  /** Texto em uso (sobrescrita, ou o padrão do código). */
  nome: z.string(),
  descricao: z.string(),
  nomePadrao: z.string(),
  descricaoPadrao: z.string(),
  /**
   * Como a ferramenta deve se comportar. Vai ao modelo junto do catálogo.
   * Responde outra pergunta que a descrição: ela ensina *quando* chamar, isto
   * ensina *como se portar* ao usar.
   */
  instrucoes: z.string(),
  instrucoesPadrao: z.string(),
  /**
   * Versão de prompt do sistema escolhida. Nula = acompanha a mais recente,
   * que é o que a maioria espera de uma atualização.
   */
  versaoPrompt: z.string().nullable(),
  /** A que está de fato valendo — a escolhida, ou a mais recente. */
  versaoEmUso: z.string(),
  /**
   * As versões que o sistema oferece para esta ferramenta, da mais antiga para
   * a mais nova. `resumo` e `exemplos` existem para a escolha não ser no
   * escuro.
   */
  versoes: z
    .array(
      z.object({
        versao: z.string(),
        resumo: z.string(),
        exemplos: z.array(z.string()),
        descricao: z.string(),
        instrucoes: z.string().optional(),
      }),
    )
    .default([]),
  /** `rotina.acao` exigida pelo código. Restringe sempre, e não é editável. */
  permissao: z.string(),
  /** Ferramenta que grava não executa direto: vira pendência de confirmação. */
  escrita: z.boolean(),
  /**
   * Perfis liberados. Vazio = todos os que passarem na `permissao`, que é o
   * comportamento anterior a esta configuração existir.
   */
  perfilIds: z.array(z.string().uuid()).default([]),
});
export type AgenteFerramenta = z.infer<typeof agenteFerramentaSchema>;

export const agenteFerramentaUpdateSchema = z.object({
  ativa: z.boolean().optional(),
  // String vazia limpa a sobrescrita e volta ao texto do código.
  nome: z.string().trim().max(80).optional(),
  descricao: z.string().trim().max(2000).optional(),
  instrucoes: z.string().trim().max(2000).optional(),
  /**
   * Versão do sistema a seguir. String vazia volta a acompanhar a mais recente
   * — mesma convenção dos textos, em que vazio devolve o padrão.
   */
  versaoPrompt: z.string().trim().max(40).optional(),
  perfilIds: z.array(z.string().uuid()).optional(),
});
export type AgenteFerramentaUpdate = z.infer<
  typeof agenteFerramentaUpdateSchema
>;

/**
 * Versões a aplicar só na montagem — chave da ferramenta → versão.
 *
 * Existe para pré-visualizar e testar uma versão **antes** de adotá-la: sem
 * isso, decidir exigiria adotar primeiro, que é a ordem inversa da que se quer.
 */
const versoesEmTeste = z.record(z.string(), z.string()).optional();

export const agentePromptPreviaSchema = z.object({
  versoes: versoesEmTeste,
});
export type AgentePromptPrevia = z.infer<typeof agentePromptPreviaSchema>;

export const agentePromptTesteSchema = z.object({
  pergunta: z.string().trim().min(3).max(500),
  versoes: versoesEmTeste,
});
export type AgentePromptTeste = z.infer<typeof agentePromptTesteSchema>;

export const AGENTE_FERRAMENTA_EXAMPLE: AgenteFerramenta = {
  chave: "buscar_cliente",
  ativa: true,
  nome: "buscar_cliente",
  descricao:
    "Busca clientes da carteira do usuário por nome, razão social, código ou ramo (CNAE).",
  instrucoes: "",
  instrucoesPadrao: "",
  versaoPrompt: null,
  versaoEmUso: "v1",
  versoes: [],
  nomePadrao: "buscar_cliente",
  descricaoPadrao:
    "Busca clientes da carteira do usuário por nome, razão social, código ou ramo (CNAE).",
  permissao: "clientes.visualizar",
  escrita: false,
  perfilIds: [],
};
