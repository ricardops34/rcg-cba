import { z } from "zod";
import { vendedorIdsSchema } from "./consultas";
import { dataCoagida } from "./common";

/**
 * WhatsApp do vendedor — Fatia 1 (conectar e conversar).
 * Ver `docs/planos/whatsapp-vendedor.md`.
 *
 * Duas regras deste módulo estão codificadas aqui e não devem ser afrouxadas
 * sem decisão explícita:
 *
 * 1. **A credencial de sessão nunca sai da API.** Nenhum schema de leitura
 *    expõe `credencialCifrada` — o mesmo tratamento da chave do agente de IA.
 * 2. **Só se persiste conversa de contato ligado a cliente.** O schema de
 *    conversa carrega `clienteId` nulo apenas para o caso "existe uma conversa
 *    não vinculada"; mensagem sem vínculo não é gravada.
 */

export const WHATSAPP_TRANSPORTES = [
  "evolution_go",
  "zapo",
  "cloud_api",
] as const;
export const whatsappTransporteSchema = z.enum(WHATSAPP_TRANSPORTES);
export type WhatsappTransporte = z.infer<typeof whatsappTransporteSchema>;

/**
 * Transportes que a plataforma opera.
 *
 * O gateway padrão e único é a Evolution GO, que suporta tanto conexões Não Oficiais
 * (WhatsApp Web via Baileys) quanto Oficiais (WhatsApp Cloud API da Meta).
 */
export const WHATSAPP_TRANSPORTES_IMPLEMENTADOS = [
  "evolution_go",
] as const;
export type WhatsappTransporteImplementado =
  (typeof WHATSAPP_TRANSPORTES_IMPLEMENTADOS)[number];

export function whatsappTransporteImplementado(
  transporte: string,
): transporte is WhatsappTransporteImplementado {
  return (WHATSAPP_TRANSPORTES_IMPLEMENTADOS as readonly string[]).includes(
    transporte,
  );
}

/** Rótulo do provedor para telas e mensagens. */
export const WHATSAPP_TRANSPORTE_ROTULO: Record<WhatsappTransporte, string> = {
  evolution_go: "Evolution GO",
  zapo: "zapo-js (legado)",
  cloud_api: "API Oficial da Meta (legado)",
};

export const WHATSAPP_SESSAO_STATUS = [
  "desconectada",
  "pareando",
  "conectada",
  "banida",
] as const;
export const whatsappSessaoStatusSchema = z.enum(WHATSAPP_SESSAO_STATUS);
export type WhatsappSessaoStatus = z.infer<typeof whatsappSessaoStatusSchema>;

export const whatsappDirecaoSchema = z.enum(["entrada", "saida"]);
export type WhatsappDirecao = z.infer<typeof whatsappDirecaoSchema>;

export const whatsappTipoMensagemSchema = z.enum([
  "texto",
  "imagem",
  "documento",
  "audio",
  "video",
  "localizacao",
  "contato",
  "outro",
  // Interativos da Evolution GO (2026-10-06): o conteúdo estruturado fica em
  // `interativo`, e `conteudo` guarda o resumo legível (prévia, busca, agente).
  "botoes",
  "lista",
  "enquete",
  "link",
  /** Clique do cliente num botão ou linha de lista (evento `ButtonClick`). */
  "resposta",
]);
export type WhatsappTipoMensagem = z.infer<typeof whatsappTipoMensagemSchema>;

export const whatsappStatusEntregaSchema = z.enum([
  "pendente",
  "enviada",
  "entregue",
  "lida",
  "erro",
]);
export type WhatsappStatusEntrega = z.infer<typeof whatsappStatusEntregaSchema>;

/**
 * Texto do aceite que o vendedor confirma ao conectar. A versão fica gravada
 * na sessão: mudou o texto, o aceite antigo não vale mais para o novo teor.
 */
export const WHATSAPP_ACEITE_VERSAO = "2026-10-05";
/**
 * O que o transporte `zapo` é de fato — e por que isso importa para quem
 * conecta o próprio número.
 *
 * Não é a API oficial da Meta: é o WhatsApp Web pareado ao aparelho do
 * vendedor. Funciona, e é o que permite usar o número que o cliente já conhece
 * sem custo por conversa — mas o WhatsApp pode bloquear o número, e quem perde
 * o número é o vendedor, não a plataforma. O aviso fica na tela de conexão
 * porque é ali que a pessoa decide, e não escondido num manual.
 *
 * Texto único, usado na conexão do vendedor e na central de instâncias.
 */
export const WHATSAPP_AVISO_NAO_OFICIAL =
  "Esta é uma conexão NÃO OFICIAL: a plataforma pareia o WhatsApp Web ao seu " +
  "aparelho, como um computador conectado, e não usa a API oficial da Meta. " +
  "O WhatsApp pode bloquear números que considere abusivos — evite disparo em " +
  "massa, mensagem não solicitada e lista de transmissão. Use como você usaria " +
  "o aplicativo: uma conversa de cada vez, com quem espera seu contato.";

/**
 * Desde 2026-10-05 o número é tratado como da empresa: tudo o que passa por
 * ele é gravado, inclusive o contato ainda sem vínculo — o possível cliente.
 * O texto anterior prometia o contrário, e um aceite não pode prometer o que o
 * sistema não cumpre.
 */
/**
 * O aparelho que parear fica sendo "o número" — qualquer conta de WhatsApp
 * que estiver logada nele no momento do QR. Conectar o número pessoal faz
 * TODA a conversa daquele número (inclusive a de antes, já guardada no
 * aparelho, e a pessoal futura) passar a contar como conversa de atendimento:
 * gravada na plataforma e visível ao supervisor. Não tem como desfazer depois
 * — por isso o aviso precisa pesar **antes** do QR ser escaneado, não depois.
 */
export const WHATSAPP_AVISO_NUMERO_PARTICULAR =
  "Conecte só um número fornecido pela empresa. Nunca pareie o seu número " +
  "pessoal: a partir da conexão, todo o conteúdo dele passa a ser tratado " +
  "como atendimento.";

export const WHATSAPP_ACEITE_TEXTO =
  "Este número é seu, mas foi fornecido pela empresa para o atendimento de " +
  "clientes — não o use para conversas pessoais.";

// --------------------------------------------------------------------------
// Configuração da empresa (Configurações > WhatsApp)
// --------------------------------------------------------------------------

export const whatsappConfigSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  ativo: z.boolean(),
  transporte: whatsappTransporteSchema,
  workerUrl: z.string().nullable().optional(),
  /** Endereço interno da Evolution GO. */
  evolutionUrl: z.string().nullable(),
  /**
   * A chave administrativa **nunca** é devolvida: só o rastro de que existe.
   * Mesmo tratamento da chave do agente de IA — quem tem a `GLOBAL_API_KEY`
   * cria e apaga instância de qualquer vendedor.
   */
  evolutionApiKeyDefinida: z.boolean(),
  evolutionApiKeyUltimos4: z.string().nullable(),
  /**
   * Versão da imagem homologada, registrada por quem implantou. Serve para o
   * diagnóstico: divergência de payload entre versões é a causa mais provável
   * de um evento que parou de chegar.
   */
  evolutionVersao: z.string().nullable(),

  /**
   * `advancedSettings` da instância na Evolution GO.
   *
   * São **política da empresa**, não do aparelho: a mesma regra vale para
   * todos os vendedores dela. Ficavam fixos no código, então só valiam para
   * instância nova — alterar depois usa `PUT /instance/{id}/advanced-settings`.
   */
  evolutionAlwaysOnline: z.boolean(),
  /** Grupo não faz parte do atendimento. */
  evolutionIgnoreGroups: z.boolean(),
  evolutionIgnoreStatus: z.boolean(),
  /** Ligado, manda visto azul ao cliente sem ninguém ter lido. */
  evolutionReadMessages: z.boolean(),
  /** Recusar chamada automaticamente. */
  evolutionRejectCall: z.boolean(),
  /** Só sai quando `evolutionRejectCall` está ligado. */
  evolutionMsgRejectCall: z.string().nullable(),

  /** Campos legados mantidos para compatibilidade de leitura */
  cloudApiPhoneNumberId: z.string().nullable().optional(),
  cloudApiBusinessAccountId: z.string().nullable().optional(),
  cloudApiAccessTokenDefinida: z.boolean().optional(),
  cloudApiAppSecretDefinida: z.boolean().optional(),
  cloudApiWebhookVerifyToken: z.string().nullable().optional(),

  retencaoDias: z.number().int(),
  historicoDias: z
    .number()
    .int()
    .describe(
      "Dias de histórico do celular importados quando a instância conecta. 0 = nenhum",
    ),
  dddPadrao: z
    .string()
    .nullable()
    .describe(
      "DDD usado quando o telefone do cadastro vem sem ele. Nulo = não completar",
    ),

  // ---------------------------------------------------------------
  // Atendimento pela IA no número institucional
  // ---------------------------------------------------------------
  // Estes quatro existiam só no banco: a migration os criou, a triagem lia dois
  // deles, e não havia caminho de escrita nenhum — nem contrato, nem rota, nem
  // tela. Com `atendimentoIaAtivo` nascendo `false` e ninguém podendo ligá-lo,
  // a triagem inteira era inalcançável — ver
  // docs/planos/whatsapp-institucional-funcionarios.md, "Fatia 0".

  atendimentoIaAtivo: z
    .boolean()
    .describe(
      "Liga a triagem por IA no número da empresa. Desligada, o institucional se comporta como qualquer outro número: a mensagem entra e fica aguardando alguém",
    ),
  atendimentoSaudacao: z
    .string()
    .nullable()
    .describe(
      "Primeira fala do atendimento, escrita pela empresa. Não vai ao modelo — é texto literal",
    ),
  saudacaoAtendimentoAgendado: z
    .string()
    .nullable()
    .describe(
      "Saudação enviada ao cliente na hora de um atendimento agendado. {saudacao} vira Bom dia/Boa tarde/Boa noite; vazio usa as saudações padrão",
    ),
  atendimentoInformacoes: z
    .string()
    .nullable()
    .describe(
      "O que a IA pode responder sobre a empresa (horário, endereço, pagamento, prazos). Vai no prompt como contexto",
    ),
  atendimentoInatividadeMin: z
    .number()
    .int()
    .describe(
      "Minutos de silêncio do cliente antes de a conversa em triagem ser encerrada. 0 desliga",
    ),

  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WhatsappConfig = z.infer<typeof whatsappConfigSchema>;

export const whatsappConfigUpdateSchema = z.object({
  ativo: z.boolean().optional(),
  transporte: whatsappTransporteSchema.optional(),
  workerUrl: z
    .string()
    .trim()
    .url("Informe uma URL válida (ex.: http://whatsapp-worker:3100)")
    .nullable()
    .optional(),
  evolutionUrl: z
    .string()
    .trim()
    .url("Informe uma URL válida (ex.: http://evolution-go:8080)")
    .nullable()
    .optional(),
  /**
   * Chave administrativa da Evolution GO. Só de escrita: a API cifra antes de
   * gravar e nunca devolve o valor. String vazia apaga a chave gravada —
   * é como a tela "limpa" o campo sem precisar de uma rota só para isso.
   */
  evolutionApiKey: z.string().trim().max(500).nullable().optional(),
  evolutionVersao: z.string().trim().max(40).nullable().optional(),

  evolutionAlwaysOnline: z.boolean().optional(),
  evolutionIgnoreGroups: z.boolean().optional(),
  evolutionIgnoreStatus: z.boolean().optional(),
  evolutionReadMessages: z.boolean().optional(),
  evolutionRejectCall: z.boolean().optional(),
  // Vazio limpa: sem texto, o gateway recusa a chamada sem responder nada.
  evolutionMsgRejectCall: z.string().trim().max(500).nullable().optional(),

  cloudApiPhoneNumberId: z.string().trim().max(60).nullable().optional(),
  cloudApiBusinessAccountId: z.string().trim().max(60).nullable().optional(),
  /**
   * Token de acesso permanente da Cloud API. Só de escrita, mesmo padrão de
   * `evolutionApiKey`: a API cifra antes de gravar e nunca devolve o valor.
   * String vazia apaga o que está gravado.
   */
  cloudApiAccessToken: z.string().trim().max(2000).nullable().optional(),
  /** App Secret — assina o webhook. Mesmo padrão de escrita do token acima. */
  cloudApiAppSecret: z.string().trim().max(500).nullable().optional(),
  /** Não é cifrado: só confere o handshake do webhook, não autentica tráfego. */
  cloudApiWebhookVerifyToken: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional(),

  retencaoDias: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .optional()
    .describe("0 = guardar indefinidamente"),
  // O teto de 365 dias não é técnico: acima disso a importação deixa de ser
  // "trazer o atendimento recente" e vira arquivo morto de conversa pessoal no
  // servidor da empresa.
  historicoDias: z
    .number()
    .int()
    .min(0)
    .max(365)
    .optional()
    .describe("0 = não importar histórico; só o que chegar ao vivo"),
  dddPadrao: z
    .string()
    .trim()
    .regex(/^\d{2}$/, "O DDD tem dois dígitos (ex.: 67)")
    .nullable()
    .optional(),

  atendimentoIaAtivo: z.boolean().optional(),
  /**
   * Texto literal, não prompt: é o que a empresa quer que o cliente leia. Vazio
   * vira nulo (a tela limpa o campo apagando o conteúdo), e sem saudação a IA
   * simplesmente começa respondendo.
   */
  atendimentoSaudacao: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  saudacaoAtendimentoAgendado: z
    .string()
    .trim()
    .max(300)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  /**
   * Vai ao modelo como contexto da empresa. O teto é generoso porque aqui cabe
   * horário, endereço, formas de pagamento e prazos — mas não é ilimitado: o
   * texto entra em **toda** conversa, e prompt grande custa em cada mensagem.
   */
  atendimentoInformacoes: z
    .string()
    .trim()
    .max(4000)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  atendimentoInatividadeMin: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .optional()
    .describe("0 = não encerrar por silêncio"),
});
export type WhatsappConfigUpdate = z.infer<typeof whatsappConfigUpdateSchema>;

export const whatsappTestarGatewaySchema = z.object({
  evolutionUrl: z.string().trim().url().optional(),
  evolutionApiKey: z.string().trim().optional(),
});
export type WhatsappTestarGateway = z.infer<typeof whatsappTestarGatewaySchema>;

/**
 * Se o WhatsApp está ligado para a empresa ativa — o mesmo `ativo` da
 * configuração, exposto sem a configuração inteira.
 *
 * Existe porque quem precisa da resposta é o vendedor (o menu e o atalho de
 * Atendimento só aparecem com a integração no ar), e ele não tem — nem deve
 * ter — `whatsapp-config.visualizar` para ler `GET /whatsapp/config`.
 */
export const whatsappIntegracaoSchema = z.object({
  ativo: z.boolean(),
});
export type WhatsappIntegracao = z.infer<typeof whatsappIntegracaoSchema>;

// --------------------------------------------------------------------------
// Sessão
// --------------------------------------------------------------------------

export const whatsappSessaoSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  /** Nulo na sessão institucional: ela não pertence a vendedor nenhum. */
  vendedorId: z.string().uuid().nullable(),
  vendedorNome: z.string().describe("Desnormalizado para a tela da equipe; 'Empresa' na institucional"),
  numero: z.string().nullable().describe("Número conectado, quando pareado"),
  /**
   * Conta comercial (WhatsApp Business)? Nulo = ainda não verificado. Libera
   * recursos que o WhatsApp só entrega vindo de conta comercial (lista).
   */
  contaComercial: z.boolean().nullable().optional(),
  nomeComercial: z.string().nullable().optional(),
  status: whatsappSessaoStatusSchema,
  transporte: whatsappTransporteSchema,
  ultimaConexao: z.string().datetime().nullable(),
  ultimoErro: z.string().nullable(),
  aceiteEm: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WhatsappSessao = z.infer<typeof whatsappSessaoSchema>;

/** Início do pareamento. O aceite é obrigatório — sem ele não há sessão. */
export const whatsappConectarSchema = z.object({
  aceite: z
    .literal(true)
    .describe("Confirmação de que o vendedor leu WHATSAPP_ACEITE_TEXTO"),
  aceiteVersao: z.string().default(WHATSAPP_ACEITE_VERSAO),
});
export type WhatsappConectar = z.infer<typeof whatsappConectarSchema>;

/**
 * Início do pareamento do número institucional (empresa, não vendedor). Sem
 * `aceite` — quem responde pelo número institucional é a administração, não
 * uma pessoa lendo o texto no próprio aparelho.
 *
 * `transporte` é opcional: quando informado, escolhe o provedor só para esta
 * sessão (dentre os configurados — ver `WhatsappConfig.workerUrl` /
 * `evolutionUrl`/`evolutionApiKeyDefinida`); quando omitido, usa o padrão da
 * empresa (`WhatsappConfig.transporte`). Não altera esse padrão.
 */
export const whatsappConectarEmpresaSchema = z.object({
  aceiteVersao: z.string().optional(),
  transporte: whatsappTransporteSchema
    .optional()
    .describe(
      "Provedor escolhido para este pareamento; se omitido, usa o padrão da empresa (config.transporte)",
    ),
});
export type WhatsappConectarEmpresa = z.infer<
  typeof whatsappConectarEmpresaSchema
>;

/**
 * Estado do pareamento, consultado pela tela enquanto o QR não é lido.
 *
 * O QR expira em segundos e é renovado pelo provedor; a tela repinta a cada
 * atualização em vez de manter o primeiro código na tela.
 */
export const whatsappPareamentoSchema = z.object({
  status: whatsappSessaoStatusSchema,
  qr: z.string().nullable().describe("Conteúdo do QR a renderizar; null quando não há"),
  numero: z.string().nullable(),
  erro: z.string().nullable(),
});
export type WhatsappPareamento = z.infer<typeof whatsappPareamentoSchema>;

// --------------------------------------------------------------------------
// Contato e conversa
// --------------------------------------------------------------------------

export const whatsappContatoSchema = z.object({
  id: z.string().uuid(),
  jid: z.string(),
  nomeExibicao: z.string().nullable(),
  telefoneNormalizado: z.string().nullable(),
  tipo: z.enum(["geral", "financeiro", "compras", "contabilidade_fiscal", "outros"]),
  email: z.string().nullable(),
  fotoUrl: z.string().nullable(),
  clienteId: z.string().uuid().nullable(),
  /// A pessoa do cadastro que atende neste número, quando já identificada.
  clienteContatoId: z.string().uuid().nullable(),
  clienteRazaoSocial: z.string().nullable(),
  clienteCodigoErp: z.string().nullable(),
  clienteTelefones: z.array(z.string()).default([]),
  ignorado: z.boolean(),
});
export type WhatsappContato = z.infer<typeof whatsappContatoSchema>;

/**
 * Situação da cobrança do cliente, resumida no pior caso em aberto — é o que
 * cabe num ícone: o título mais crítico é o que muda a conversa.
 *
 * `vencendo` é o que vence nos próximos 7 dias, a janela em que ainda dá para
 * lembrar o cliente antes de virar cobrança.
 */
export const whatsappSituacaoTitulosSchema = z.enum([
  "vencido",
  "vencendo",
  "em_dia",
]);
export type WhatsappSituacaoTitulos = z.infer<
  typeof whatsappSituacaoTitulosSchema
>;

export const whatsappConversaSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  sessaoId: z.string().uuid(),
  contato: whatsappContatoSchema,
  clienteId: z.string().uuid().nullable(),
  ultimaMensagemEm: z.string().datetime().nullable(),
  ultimaMensagemPrevia: z
    .string()
    .nullable()
    .describe("Primeiros caracteres da última mensagem, para a lista"),
  naoLidas: z.number().int(),
  arquivada: z.boolean(),
  /** Marcada como importante por quem atende. */
  importante: z.boolean().optional(),
  /** Fixada no topo da lista; nula quando solta. */
  fixadaEm: z.string().datetime().nullable().optional(),
  /** Etiquetas **do usuário logado** neste contato (as dos outros não aparecem). */
  etiquetas: z.array(z.lazy(() => whatsappEtiquetaSchema)).optional(),
  /**
   * De quem é a conversa — e, como cada vendedor tem uma conexão só
   * (`@@unique(empresaId, vendedorId)` em `whatsapp_sessoes`), também **por
   * qual número** ela entrou.
   *
   * Importa quando o supervisor lista as da equipe: a lista junta atendimentos
   * de conexões diferentes, e sem isso não dá para saber por qual número o
   * cliente falou — nem, ao responder, de qual número a resposta vai sair.
   */
  vendedorId: z.string().uuid(),
  vendedorNome: z.string(),
  /**
   * Dono da carteira do cliente (`cliente.vendedorId`) — pode ser diferente
   * de `vendedorNome` acima, que é quem está atendendo esta conversa. Null
   * sem cliente vinculado, ou sem vendedor no cadastro dele.
   */
  clienteVendedorNome: z.string().nullable(),
  sessaoNumero: z
    .string()
    .nullable()
    .describe("Número da conexão que recebeu a conversa. Null enquanto não pareou"),
  /**
   * Sinais do cliente para a lista de conversas — o que o vendedor precisa
   * saber **antes** de abrir o atendimento. Nulos quando o contato não tem
   * cliente vinculado ou quando falta a permissão da rotina dona do dado.
   */
  diasSemComprar: z
    .number()
    .int()
    .nullable()
    .describe("Dias desde a última nota (positivação). Null = nunca comprou"),
  situacaoTitulos: whatsappSituacaoTitulosSchema.nullable(),
  proximoRetornoEm: z.string().datetime().nullable(),
  orcamentoAguardandoAprovacao: z.boolean(),
  /**
   * Outros vendedores que também têm conversa aberta com este mesmo contato.
   *
   * O número do cliente não é exclusivo de um atendimento: dois vendedores
   * podem estar falando com a mesma pessoa sem saber. Aqui vai só o nome, para
   * a tela sinalizar e o vendedor poder conferir antes de prometer algo.
   */
  outrosAtendentes: z.array(z.string()).default([]),
});
export type WhatsappConversa = z.infer<typeof whatsappConversaSchema>;

export const whatsappEventoAtendimentoSchema = z.object({
  id: z.string().uuid(),
  acao: z.string(),
  orcamentoId: z.string().uuid().nullable(),
  atividadeId: z.string().uuid().nullable(),
  tituloReceberId: z.string().uuid().nullable(),
  detalhe: z.record(z.string(), z.unknown()).nullable(),
  executadaPorNome: z.string().nullable(),
  criadaEm: z.string().datetime(),
});
export const whatsappAnotarSchema = z.object({
  texto: z
    .string()
    .trim()
    .min(1, "Escreva a anotação")
    .max(2000, "Use até 2000 caracteres")
    .describe("Anotação interna: fica na conversa e no histórico, não vai ao cliente"),
});
export type WhatsappAnotar = z.infer<typeof whatsappAnotarSchema>;

export type WhatsappEventoAtendimento = z.infer<
  typeof whatsappEventoAtendimentoSchema
>;

export const whatsappConversaQuerySchema = z.object({
  busca: z.string().trim().optional(),
  arquivadas: z.coerce.boolean().default(false),
  semVinculo: z
    .coerce
    .boolean()
    .default(false)
    .describe("Só as conversas de contato ainda não ligado a cliente"),
  // Presente só para supervisor/gerente; vendedor sempre vê a própria carteira.
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  // Só as conversas deste cliente. Restringe, nunca amplia: o escopo de
  // sessão continua valendo (usado pelo atendimento da Posição de Cliente).
  clienteId: z.string().uuid().optional(),
  // Filtro operacional estrito por sessão conectada (aparelho específico).
  sessaoId: z.string().uuid().optional(),
  importantes: z.coerce.boolean().optional().describe("Só as marcadas como importantes"),
  /** Etiqueta pessoal do usuário (a dele; a de outro nunca casa). */
  etiquetaId: z.string().uuid().optional(),
  /** Cidade do cadastro do cliente (sem diferenciar maiúsculas). */
  cidade: z.string().trim().min(1).optional(),
  /** Atividade econômica do cliente. */
  cnaeId: z.string().uuid().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanho: z.coerce.number().int().min(1).max(100).default(30),
});
export type WhatsappConversaQuery = z.infer<typeof whatsappConversaQuerySchema>;

export const whatsappHistoricoConversaQuerySchema = z.object({
  busca: z.string().trim().optional(),
  /** Vários vendedores (filtro padrão das telas); soma-se ao `vendedorId`. */
  vendedorIds: vendedorIdsSchema,
  vendedorId: z.string().uuid().optional(),
  numero: z.string().trim().optional(),
  clienteId: z.string().uuid().optional(),
  de: z.string().trim().optional(),
  ate: z.string().trim().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  tamanho: z.coerce.number().int().min(1).max(100).default(30),
});
export type WhatsappHistoricoConversaQuery = z.infer<
  typeof whatsappHistoricoConversaQuerySchema
>;

export const whatsappHistoricoFiltrosSchema = z.object({
  vendedores: z.array(
    z.object({
      id: z.string().uuid(),
      nome: z.string(),
      ativo: z.boolean(),
    }),
  ),
  numeros: z.array(
    z.object({
      numero: z.string(),
      vendedorId: z
        .string()
        .uuid()
        .nullable()
        .optional()
        .describe("Dono do número, para a tela cruzar com o filtro de vendedor"),
      vendedorNome: z.string().nullable().optional(),
      /**
       * Se é o número que a instância do vendedor usa **hoje**. `false` é
       * conexão antiga (vendedor trocou de aparelho/número, ou desconectou) —
       * continua filtrável, para achar conversa de antes, mas não é uma
       * instância viva.
       */
      conectado: z.boolean(),
    }),
  ),
});
export type WhatsappHistoricoFiltros = z.infer<
  typeof whatsappHistoricoFiltrosSchema
>;

// --------------------------------------------------------------------------
// Agenda do aparelho
// --------------------------------------------------------------------------

/**
 * Contato como o **celular** do vendedor o conhece.
 *
 * Nada disto é gravado na plataforma: a lista é lida do aparelho e cruzada com
 * o cadastro na hora. O que entra no banco é só o que o vendedor vincular —
 * copiar a agenda pessoal dele para dentro do sistema seria o oposto do que a
 * regra de privacidade do módulo decidiu.
 */
export const whatsappContatoAgendaSchema = z.object({
  jid: z.string(),
  nome: z.string().nullable(),
  telefone: z.string().nullable().describe("Só dígitos"),
  naoLidas: z.number().int().default(0),
  /** Vínculo já existente na plataforma. */
  clienteId: z.string().uuid().nullable(),
  clienteRazaoSocial: z.string().nullable(),
  clienteCodigoErp: z.string().nullable(),
  ignorado: z.boolean(),
  /** Conversa já aberta por aqui, quando houver. */
  conversaId: z.string().uuid().nullable(),
  /**
   * Cliente que o telefone sugere, quando aponta para **um** só. Sugestão,
   * não vínculo: quem confirma é o vendedor.
   */
  sugestaoClienteId: z.string().uuid().nullable(),
  sugestaoClienteNome: z.string().nullable(),
});
export type WhatsappContatoAgenda = z.infer<typeof whatsappContatoAgendaSchema>;

/**
 * Início de conversa a partir da carteira ou da agenda.
 *
 * Um dos três identificadores basta: `clienteId` (pega o telefone do
 * cadastro), `jid` (contato da agenda) ou `telefone` digitado.
 */
export const whatsappIniciarConversaSchema = z
  .object({
    clienteId: z.string().uuid().optional(),
    jid: z.string().optional(),
    telefone: z.string().trim().optional(),
    nome: z.string().trim().optional(),
    /** Conversa com um lead: entra no histórico dele como atendimento. */
    leadId: z.string().uuid().optional(),
    clienteContatoId: z
      .string()
      .uuid()
      .optional()
      .describe(
        "Pessoa do cadastro (cliente_contatos) que atende neste número; recebe o número como celular se estiver sem",
      ),
  })
  .refine((v) => !v.clienteContatoId || v.clienteId, {
    message: "Escolha o cliente antes de indicar a pessoa do cadastro",
  })
  .refine((v) => v.clienteId || v.jid || v.telefone, {
    message: "Informe o cliente, o contato da agenda ou o número",
  });
export type WhatsappIniciarConversa = z.infer<
  typeof whatsappIniciarConversaSchema
>;

/** Vínculo manual do contato a um cliente — é o que autoriza a gravação. */
export const whatsappVincularSchema = z.object({
  clienteId: z.string().uuid().nullable().describe("null desfaz o vínculo"),
  // A pessoa por trás do número. Quando vem preenchido, nome e e-mail saem do
  // cadastro — os campos livres abaixo só valem para número que ainda não tem
  // contato cadastrado.
  clienteContatoId: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe("Contato do cadastro do cliente que atende neste número"),
  tipo: z
    .enum(["geral", "financeiro", "compras", "contabilidade_fiscal", "outros"])
    .default("geral"),
  nome: z.string().trim().max(120).nullable().optional(),
  email: z.string().trim().email().nullable().optional(),
  ignorar: z
    .boolean()
    .default(false)
    .describe("Marca como não-cliente para a tela parar de perguntar"),
});
export type WhatsappVincular = z.infer<typeof whatsappVincularSchema>;

// --------------------------------------------------------------------------
// Mensagens
// --------------------------------------------------------------------------

/**
 * Reação a uma mensagem. `deQuem` só tem dois valores porque o atendimento é
 * 1:1 — e é o que a tela usa para posicionar o emoji do lado certo da bolha.
 */
export const whatsappReacaoSchema = z.object({
  emoji: z.string(),
  deQuem: z.enum(["nos", "contato"]),
});
export type WhatsappReacao = z.infer<typeof whatsappReacaoSchema>;

export const whatsappMensagemSchema = z.object({
  id: z.string().uuid(),
  conversaId: z.string().uuid(),
  externoId: z.string(),
  direcao: whatsappDirecaoSchema,
  tipo: whatsappTipoMensagemSchema,
  conteudo: z.string().nullable(),
  arquivoUrl: z.string().nullable(),
  arquivoNome: z.string().nullable(),
  enviadaPor: z.string().uuid().nullable(),
  enviadaPorNome: z.string().nullable(),
  autorNome: z
    .string()
    .nullable()
    .describe("Nome do perfil que enviou a mensagem, contato ou atendente"),
  statusEntrega: whatsappStatusEntregaSchema,
  /** Id externo da mensagem citada — o "responder" do WhatsApp. */
  respondeuA: z.string().nullable(),
  /** No máximo duas (uma de cada lado): reagir de novo substitui. */
  reacoes: z.array(whatsappReacaoSchema).default([]),
  numeroSessao: z.string().nullable().optional(),
  /**
   * Conteúdo estruturado das mensagens interativas (`WhatsappInterativo`) —
   * é o que a bolha desenha. Nulo nos demais tipos.
   */
  interativo: z.unknown().nullable().optional(),
  /** Editada no celular — `conteudo` já é o texto novo. */
  editadaEm: z.string().datetime().nullable().optional(),
  /** Apagada para todos no celular. O texto continua gravado (histórico). */
  apagadaEm: z.string().datetime().nullable().optional(),
  /** Texto de antes da edição. */
  conteudoOriginal: z.string().nullable().optional(),
  /** Votos da enquete (`WhatsappVotoEnquete[]`), só nas mensagens `enquete`. */
  enqueteVotos: z.unknown().nullable().optional(),
  criadaEm: z.string().datetime(),
});
export type WhatsappMensagem = z.infer<typeof whatsappMensagemSchema>;

/** Um voto de enquete, com as opções já em texto. */
export type WhatsappVotoEnquete = {
  nome: string | null;
  telefone: string | null;
  opcoes: string[];
  votadoEm: string | null;
};

/**
 * Reagir a uma mensagem. **Emoji vazio remove** — é como o WhatsApp desfaz, e
 * manter a convenção evita uma segunda rota só para isso.
 */
export const whatsappReagirSchema = z.object({
  emoji: z.string().trim().max(16),
});
export type WhatsappReagir = z.infer<typeof whatsappReagirSchema>;

/**
 * Os emojis que a tela oferece — os mesmos seis do WhatsApp, na mesma ordem.
 * Um seletor completo de emoji é outra conversa; estes cobrem o uso real.
 */
export const WHATSAPP_REACOES_RAPIDAS = [
  "👍",
  "❤️",
  "😂",
  "😮",
  "😢",
  "🙏",
] as const;

export const whatsappMensagemQuerySchema = z.object({
  // Paginação por cursor: o rolo carrega para trás, e offset numa lista que
  // cresce pela ponta faz a mesma mensagem aparecer duas vezes.
  antesDe: z.string().datetime().optional(),
  tamanho: z.coerce.number().int().min(1).max(100).default(50),
});
export type WhatsappMensagemQuery = z.infer<typeof whatsappMensagemQuerySchema>;

export const whatsappEnviarSchema = z.object({
  texto: z.string().trim().min(1, "Mensagem vazia").max(4096),
  /** Id externo da mensagem citada — é o "responder" do WhatsApp. */
  respondeuA: z.string().optional(),
  /**
   * Resposta a botão de mensagem recebida (de empresa): o texto vai exato,
   * sem a assinatura "*Nome:*" — o robô do outro lado compara o texto. A API
   * só aceita se `respondeuA` for mensagem recebida com botões e o texto for
   * um deles.
   */
  respostaBotao: z.boolean().optional(),
});
export type WhatsappEnviar = z.infer<typeof whatsappEnviarSchema>;

// ---------------------------------------------------------------------------
// Mensagens interativas — espelham o que a Evolution GO 0.7.2 aceita
// (`pkg/sendMessage/service/send_service.go`). As regras que o gateway ou o
// WhatsApp recusam estão aqui, para a tela barrar antes e com mensagem clara.
// ---------------------------------------------------------------------------

const textoBotao = z.string().trim().min(1, "Informe o texto do botão").max(25, "Até 25 caracteres");
/** Rodapé vazio quebra a renderização em alguns aparelhos: ou tem texto, ou não vai. */
const rodape = z.string().trim().max(60).transform((v) => v || undefined).optional();

export const whatsappBotaoSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("resposta"),
    texto: textoBotao,
    /** Gerado pela API quando ausente — é o que o clique devolve. */
    id: z.string().trim().max(128).optional(),
  }),
  z.object({ tipo: z.literal("url"), texto: textoBotao, url: z.string().trim().url("URL inválida") }),
  z.object({
    tipo: z.literal("ligar"),
    texto: textoBotao,
    telefone: z.string().trim().regex(/^\+?\d{10,15}$/, "Telefone com DDI e DDD, só números"),
  }),
  z.object({ tipo: z.literal("copiar"), texto: textoBotao, codigo: z.string().trim().min(1).max(512) }),
  z.object({
    tipo: z.literal("pix"),
    /** Nome do recebedor, como aparece no app do banco. */
    nome: z.string().trim().min(1).max(100),
    tipoChave: z.enum(["cpf", "cnpj", "email", "phone", "random"]),
    chave: z.string().trim().min(1).max(100),
  }),
]);
export type WhatsappBotao = z.infer<typeof whatsappBotaoSchema>;

export const whatsappInterativoSchema = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("botoes"),
    titulo: z.string().trim().max(60).transform((v) => v || undefined).optional(),
    texto: z.string().trim().min(1, "Informe o texto").max(1024),
    rodape,
    botoes: z.array(whatsappBotaoSchema).min(1, "Inclua ao menos um botão").max(10),
  }),
  z
    .object({
      tipo: z.literal("lista"),
      titulo: z.string().trim().max(60).transform((v) => v || undefined).optional(),
      texto: z.string().trim().min(1, "Informe o texto").max(1024),
      textoBotao: z.string().trim().min(1).max(20).default("Ver opções"),
      rodape,
      secoes: z
        .array(
          z.object({
            titulo: z.string().trim().min(1, "Informe o título da seção").max(24),
            linhas: z
              .array(
                z.object({
                  titulo: z.string().trim().min(1, "Informe a opção").max(24, "Até 24 caracteres"),
                  descricao: z.string().trim().max(72).transform((v) => v || undefined).optional(),
                  /** Gerado pela API quando ausente — é o que a seleção devolve. */
                  id: z.string().trim().max(128).optional(),
                }),
              )
              .min(1, "Inclua ao menos uma opção"),
          }),
        )
        .min(1, "Inclua ao menos uma seção"),
    }),
  z.object({
    tipo: z.literal("enquete"),
    pergunta: z.string().trim().min(1, "Informe a pergunta").max(255),
    opcoes: z.array(z.string().trim().min(1).max(100)).min(2, "Ao menos 2 opções").max(12, "No máximo 12 opções"),
    /** Quantas opções cada pessoa pode marcar; 0 = quantas quiser. */
    maxRespostas: z.number().int().min(0).default(1),
  }),
  z.object({
    tipo: z.literal("localizacao"),
    nome: z.string().trim().min(1, "Informe o nome do local").max(100),
    endereco: z.string().trim().min(1, "Informe o endereço").max(255),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
  z.object({
    tipo: z.literal("contato"),
    nome: z.string().trim().min(1, "Informe o nome").max(100),
    telefone: z.string().trim().regex(/^\+?\d{10,15}$/, "Telefone com DDI e DDD, só números"),
    empresa: z.string().trim().max(100).transform((v) => v || undefined).optional(),
  }),
  z.object({
    tipo: z.literal("link"),
    /** Texto com o endereço — o gateway monta a prévia a partir dele. */
    texto: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .refine((t) => /https?:\/\/\S+/.test(t), "O texto precisa conter um endereço http(s)"),
  }),
])
  // Regras de combinação num refine só: o `discriminatedUnion` do Zod 3 não
  // aceita membro com refine. São as mesmas que a 0.7.2 aplica (`SendButton`)
  // mais os limites do próprio WhatsApp.
  .superRefine((v, ctx) => {
    if (v.tipo === "botoes") {
      const respostas = v.botoes.filter((b) => b.tipo === "resposta").length;
      if (respostas > 0 && respostas !== v.botoes.length) {
        ctx.addIssue({ code: "custom", path: ["botoes"], message: "Botões de resposta não podem ser misturados com link, ligação ou cópia" });
      }
      if (respostas > 3) {
        ctx.addIssue({ code: "custom", path: ["botoes"], message: "No máximo 3 botões de resposta" });
      }
      if (v.botoes.some((b) => b.tipo === "pix") && v.botoes.length > 1) {
        ctx.addIssue({ code: "custom", path: ["botoes"], message: "O botão PIX vai sozinho" });
      }
    }
    if (v.tipo === "lista") {
      // Acima disso a lista não chega ao cliente.
      const total = v.secoes.reduce((n, s) => n + s.linhas.length, 0);
      if (total > 10) {
        ctx.addIssue({ code: "custom", path: ["secoes"], message: "No máximo 10 opções somando todas as seções" });
      }
    }
    if (v.tipo === "enquete") {
      if (new Set(v.opcoes.map((o) => o.toLowerCase())).size !== v.opcoes.length) {
        ctx.addIssue({ code: "custom", path: ["opcoes"], message: "Opções repetidas" });
      }
      if (v.maxRespostas > v.opcoes.length) {
        ctx.addIssue({ code: "custom", path: ["maxRespostas"], message: "Maior que o número de opções" });
      }
    }
  });
export type WhatsappInterativo = z.infer<typeof whatsappInterativoSchema>;

/**
 * Tipos interativos que o WhatsApp só entrega vindo de **conta comercial**.
 * Visto no teste real (2026-10-07): de uma conta comum, a lista foi aceita
 * pelo gateway e nunca entregue — botões, enquete e link foram.
 */
export const WHATSAPP_INTERATIVOS_SO_COMERCIAL: readonly WhatsappInterativo["tipo"][] = ["lista"];

export const whatsappEnviarInterativoSchema = z.object({
  mensagem: whatsappInterativoSchema,
  /** Id externo da mensagem citada. */
  respondeuA: z.string().optional(),
});
export type WhatsappEnviarInterativo = z.infer<typeof whatsappEnviarInterativoSchema>;

/**
 * Editar mensagem enviada daqui. O WhatsApp só aceita texto próprio e até
 * 15 minutos depois do envio — fora disso a edição é ignorada em silêncio no
 * aparelho do cliente, por isso a API recusa antes.
 */
export const WHATSAPP_EDICAO_LIMITE_MS = 15 * 60 * 1000;
export const whatsappEditarMensagemSchema = z.object({
  texto: z.string().trim().min(1, "Mensagem vazia").max(4096),
});
export type WhatsappEditarMensagem = z.infer<typeof whatsappEditarMensagemSchema>;

/** "Digitando…" / "gravando áudio…" no aparelho do cliente. */
export const whatsappPresencaSchema = z.object({
  estado: z.enum(["digitando", "gravando", "parou"]),
});
export type WhatsappPresenca = z.infer<typeof whatsappPresencaSchema>;

/** O que o cliente escolheu num botão de resposta ou numa lista. */
export type WhatsappRespostaInterativa = {
  tipo: "resposta";
  /** `id` do botão/linha, como foi enviado. */
  escolhaId: string;
  escolhaTexto: string;
  /** Mensagem de botões/lista que originou o clique, quando conhecida. */
  origemExternoId: string | null;
};

/** Anexo de conversa. O arquivo vai no multipart; isto é o resto do corpo. */
export const whatsappEnviarArquivoSchema = z.object({
  legenda: z.string().trim().max(1024).optional(),
  ptt: z.coerce
    .boolean()
    .default(false)
    .describe("Áudio gravado na hora — vira mensagem de voz, não anexo"),
});
export type WhatsappEnviarArquivo = z.infer<typeof whatsappEnviarArquivoSchema>;

// --------------------------------------------------------------------------
// Templates (Cloud API) — fora da janela de 24h, só template aprovado sai.
// --------------------------------------------------------------------------

export const WHATSAPP_TEMPLATE_STATUS = [
  "APPROVED",
  "PENDING_REVIEW",
  "REJECTED",
  "PAUSED",
  "DISABLED",
] as const;
export const whatsappTemplateStatusSchema = z.enum(WHATSAPP_TEMPLATE_STATUS);
export type WhatsappTemplateStatus = z.infer<typeof whatsappTemplateStatusSchema>;

/** Mirror local de um template aprovado no Business Manager. Só leitura. */
export const whatsappTemplateSchema = z.object({
  id: z.string().uuid(),
  empresaId: z.string().uuid(),
  metaId: z.string(),
  nome: z.string(),
  idioma: z.string(),
  categoria: z.string(),
  status: z.string(),
  componentes: z.unknown(),
  sincronizadoEm: z.string().datetime(),
});
export type WhatsappTemplate = z.infer<typeof whatsappTemplateSchema>;

/**
 * Envio de template pela conversa. `parametros` preenche, em ordem, as
 * variáveis (`{{1}}`, `{{2}}`...) do corpo do template — a mesma ordem que
 * `componentes[].parameters` da Meta espera.
 */
export const whatsappEnviarTemplateSchema = z.object({
  templateId: z.string().uuid(),
  parametros: z.array(z.string().trim().max(500)).max(20).default([]),
});
export type WhatsappEnviarTemplate = z.infer<typeof whatsappEnviarTemplateSchema>;

// --------------------------------------------------------------------------
// Mensagens agendadas
// --------------------------------------------------------------------------

export const whatsappAgendamentoStatusSchema = z.enum([
  "pendente",
  "enviando",
  "enviada",
  "erro",
  "cancelada",
]);
export type WhatsappAgendamentoStatus = z.infer<
  typeof whatsappAgendamentoStatusSchema
>;

/**
 * Mensagem escrita agora para sair depois — a cobrança de segunda de manhã, o
 * retorno combinado para a semana que vem.
 *
 * Só texto: anexo agendado exigiria segurar o arquivo no servidor até a hora,
 * e a regra de retenção do módulo trata do que já foi enviado, não do que
 * ainda vai. Fica registrado como limite consciente.
 */
export const whatsappAgendarMensagemSchema = z.object({
  texto: z.string().trim().min(1, "Mensagem vazia").max(4096),
  enviarEm: dataCoagida().refine((d) => d.getTime() > Date.now(), {
    message: "Escolha uma data e hora no futuro",
  }),
  importante: z.boolean().optional().describe("Destaque na agenda"),
});
export type WhatsappAgendarMensagem = z.infer<
  typeof whatsappAgendarMensagemSchema
>;

/**
 * Alteração de uma mensagem ainda pendente: o texto, a data/hora ou os dois.
 * Depois que a rotina pega a mensagem para enviar, a API recusa.
 */
export const whatsappAtualizarAgendamentoSchema = z
  .object({
    texto: z.string().trim().min(1, "Mensagem vazia").max(4096).optional(),
    enviarEm: dataCoagida()
      .refine((d) => d.getTime() > Date.now(), {
        message: "Escolha uma data e hora no futuro",
      })
      .optional(),
    importante: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.texto !== undefined || v.enviarEm !== undefined || v.importante !== undefined,
    { message: "Informe o que mudar" },
  );
export type WhatsappAtualizarAgendamento = z.infer<
  typeof whatsappAtualizarAgendamentoSchema
>;

export const whatsappMensagemAgendadaSchema = z.object({
  id: z.string().uuid(),
  conversaId: z.string().uuid(),
  texto: z.string(),
  enviarEm: z.string().datetime(),
  status: whatsappAgendamentoStatusSchema,
  erro: z.string().nullable(),
  /** Atividade da Agenda que representa este agendamento. */
  atividadeId: z.string().uuid().nullable().optional(),
  /** Marcada como importante na agenda (via atividade). */
  importante: z.boolean().optional(),
  criadaPor: z.string().uuid(),
  criadaPorNome: z.string().nullable(),
  criadaEm: z.string().datetime(),
});
export type WhatsappMensagemAgendada = z.infer<
  typeof whatsappMensagemAgendadaSchema
>;

/**
 * Atendimento agendado pela conversa: na data e hora marcadas o vendedor é
 * avisado no sino e a conversa abre. É uma Atividade da Agenda (tipo visita,
 * ligação…) com `iniciarConversa`.
 */
export const whatsappAtendimentoAgendadoSchema = z.object({
  id: z.string().uuid(),
  conversaId: z.string().uuid(),
  tipo: z.enum(["retorno_whatsapp", "visita", "ligacao", "reuniao", "tarefa", "email"]),
  titulo: z.string(),
  descricao: z.string().nullable(),
  dataVencimento: z.string().datetime(),
  importante: z.boolean().optional(),
  naoRealizada: z.boolean().optional(),
  motivoNaoRealizacao: z.string().nullable().optional(),
});
export type WhatsappAtendimentoAgendado = z.infer<
  typeof whatsappAtendimentoAgendadoSchema
>;

/** Alteração de um atendimento agendado ainda em aberto. */
export const whatsappAtualizarAtendimentoSchema = z
  .object({
    titulo: z.string().trim().min(1, "Informe o que será feito").max(150).optional(),
    descricao: z.string().trim().max(1000).nullable().optional(),
    dataVencimento: dataCoagida()
      .refine((d) => d.getTime() > Date.now(), {
        message: "Escolha uma data e hora no futuro",
      })
      .optional(),
    importante: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.titulo !== undefined ||
      v.descricao !== undefined ||
      v.dataVencimento !== undefined ||
      v.importante !== undefined,
    { message: "Informe o que mudar" },
  );
export type WhatsappAtualizarAtendimento = z.infer<
  typeof whatsappAtualizarAtendimentoSchema
>;

export const WHATSAPP_ETIQUETA_CORES = [
  "vermelho",
  "laranja",
  "amarelo",
  "verde",
  "azul",
  "roxo",
  "rosa",
  "cinza",
] as const;
export type WhatsappEtiquetaCor = (typeof WHATSAPP_ETIQUETA_CORES)[number];

/** Etiqueta pessoal: o usuário cria as dele e aplica aos contatos. */
export const whatsappEtiquetaSchema = z.object({
  id: z.string().uuid(),
  nome: z.string(),
  cor: z.enum(WHATSAPP_ETIQUETA_CORES),
});
export type WhatsappEtiqueta = z.infer<typeof whatsappEtiquetaSchema>;

export const whatsappEtiquetaCreateSchema = z.object({
  nome: z.string().trim().min(1, "Dê um nome à etiqueta").max(30, "Use até 30 caracteres"),
  cor: z.enum(WHATSAPP_ETIQUETA_CORES).default("azul"),
});
export type WhatsappEtiquetaCreate = z.infer<typeof whatsappEtiquetaCreateSchema>;

export const whatsappEtiquetaUpdateSchema = z.object({
  nome: z.string().trim().min(1, "Dê um nome à etiqueta").max(30, "Use até 30 caracteres").optional(),
  cor: z.enum(WHATSAPP_ETIQUETA_CORES).optional(),
});
export type WhatsappEtiquetaUpdate = z.infer<typeof whatsappEtiquetaUpdateSchema>;

/** As etiquetas do contato da conversa, por inteiro: o que não vem, sai. */
export const whatsappDefinirEtiquetasSchema = z.object({
  etiquetaIds: z.array(z.string().uuid()).max(20),
});
export type WhatsappDefinirEtiquetas = z.infer<typeof whatsappDefinirEtiquetasSchema>;

/** Fixa ou solta a conversa no topo da lista (até 4 por conexão). */
export const whatsappMarcarFixadaSchema = z.object({ fixada: z.boolean() });
export type WhatsappMarcarFixada = z.infer<typeof whatsappMarcarFixadaSchema>;

/** Opções dos filtros de cidade e CNAE: só o que existe nas conversas do usuário. */
export const whatsappFiltrosConversaSchema = z.object({
  cidades: z.array(z.string()),
  cnaes: z.array(
    z.object({
      id: z.string().uuid(),
      codigo: z.string().nullable(),
      descricao: z.string(),
    }),
  ),
});
export type WhatsappFiltrosConversa = z.infer<typeof whatsappFiltrosConversaSchema>;

/** Marca ou desmarca a conversa como importante. */
export const whatsappMarcarImportanteSchema = z.object({
  importante: z.boolean(),
});
export type WhatsappMarcarImportante = z.infer<
  typeof whatsappMarcarImportanteSchema
>;

/** Teto do WhatsApp para anexo; a tela avisa antes de subir o arquivo. */
export const WHATSAPP_ARQUIVO_MAX_BYTES = 16 * 1024 * 1024;

// --------------------------------------------------------------------------
// Ações do sistema dentro da conversa
// --------------------------------------------------------------------------

/**
 * Agendamento feito de dentro da conversa. Cliente e vendedor não vêm no
 * corpo: são os da própria conversa — deixar escolher aqui abriria caminho
 * para agendar visita no nome de outro vendedor.
 */
export const whatsappAgendarVisitaSchema = z.object({
  tipo: z
    .enum(["retorno_whatsapp", "visita", "ligacao", "reuniao", "tarefa", "email"])
    .default("retorno_whatsapp"),
  titulo: z.string().trim().min(1, "Informe o que será feito").max(150),
  descricao: z.string().trim().max(1000).optional(),
  dataVencimento: dataCoagida().nullable().optional(),
  /**
   * Na data e hora marcadas, avisa o vendedor no sino e leva à conversa. Sem
   * data, não há o que avisar: a API ignora.
   */
  iniciarConversa: z.boolean().default(false),
  importante: z.boolean().optional(),
});
export type WhatsappAgendarVisita = z.infer<typeof whatsappAgendarVisitaSchema>;

/**
 * Envio da proposta comercial em PDF pela conversa. Só o orçamento é
 * escolhido: o cliente é o da conversa, e o servidor recusa orçamento de
 * outro cliente. Sem legenda, a mensagem sai com "Orçamento nº N".
 */
export const whatsappEnviarOrcamentoSchema = z.object({
  orcamentoId: z.string().uuid("Escolha o orçamento a enviar"),
  legenda: z.string().trim().max(1000).optional(),
});
export type WhatsappEnviarOrcamento = z.infer<
  typeof whatsappEnviarOrcamentoSchema
>;

/**
 * Orçamento montado de dentro da conversa.
 *
 * Cliente e vendedor **não** vêm no corpo: são os da conversa. É a mesma
 * regra do agendamento — deixar escolher aqui abriria caminho para orçar no
 * nome de outro vendedor, ou para outro cliente que não o do atendimento.
 *
 * Só o essencial da proposta: o cadastro completo (oportunidade, comissão,
 * regra de desconto por item) continua na tela de Orçamentos, que é onde ele
 * cabe. Aqui é o que o vendedor consegue montar no meio de uma conversa.
 */
export const whatsappNovoOrcamentoSchema = z.object({
  titulo: z.string().trim().min(1, "Informe um título").max(150),
  condicaoPagamentoId: z.string().uuid().nullable().optional(),
  dataValidade: dataCoagida().nullable().optional(),
  observacao: z.string().trim().max(1000).optional(),
  itens: z
    .array(
      z.object({
        produtoId: z.string().uuid(),
        quantidade: z.coerce.number().int().positive("Informe a quantidade"),
        vlrUnitario: z.coerce.number().min(0, "Informe o preço unitário"),
      }),
    )
    .min(1, "Inclua ao menos um produto"),
  /** Manda a proposta em PDF logo depois de criar — o caminho mais comum. */
  enviar: z.boolean().default(true),
});
export type WhatsappNovoOrcamento = z.infer<typeof whatsappNovoOrcamentoSchema>;

/**
 * 2ª via de DANFE anexada na conversa (ver
 * `docs/planos/segunda-via-danfe-boleto.md`).
 *
 * Como no orçamento, só o documento é escolhido: o cliente é o da conversa, e
 * o servidor recusa nota que não seja dele — um id válido de outro cliente da
 * carteira mandaria a nota fiscal errada para a pessoa errada.
 */
export const whatsappEnviarDanfeSchema = z.object({
  notaSaidaId: z.string().uuid("Escolha a nota fiscal a enviar"),
  legenda: z.string().trim().max(1000).optional(),
  /** Manda também o XML — o que o contador do cliente costuma pedir. */
  incluirXml: z.boolean().default(false),
});
export type WhatsappEnviarDanfe = z.infer<typeof whatsappEnviarDanfeSchema>;

/**
 * 2ª via de boleto anexada na conversa.
 *
 * Vencido, sai com valor atualizado; passados 30 dias do vencimento, o
 * servidor recusa (409) — a mesma regra da rota de download.
 */
export const whatsappEnviarBoletoSchema = z.object({
  tituloReceberId: z.string().uuid("Escolha o título a enviar"),
  legenda: z.string().trim().max(1000).optional(),
});
export type WhatsappEnviarBoleto = z.infer<typeof whatsappEnviarBoletoSchema>;

// --------------------------------------------------------------------------
// Exemplos para o Swagger
// --------------------------------------------------------------------------

export const WHATSAPP_SESSAO_EXAMPLE: WhatsappSessao = {
  id: "3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  empresaId: "7b2f2f64-9b1c-4a86-9d3e-1f4a5b6c7d8e",
  vendedorId: "9c8d7e6f-5a4b-4c3d-2e1f-0a9b8c7d6e5f",
  vendedorNome: "MARCOS ANTONIO",
  numero: "5567999998888",
  status: "conectada",
  transporte: "zapo",
  ultimaConexao: "2026-08-14T18:30:00.000Z",
  ultimoErro: null,
  aceiteEm: "2026-08-14T18:29:00.000Z",
  createdAt: "2026-08-14T18:29:00.000Z",
  updatedAt: "2026-08-14T18:30:00.000Z",
};

export const WHATSAPP_MENSAGEM_EXAMPLE: WhatsappMensagem = {
  id: "1b2c3d4e-5f60-4718-9a2b-3c4d5e6f7081",
  conversaId: "2c3d4e5f-6071-4829-ab3c-4d5e6f708192",
  externoId: "3EB0C767D26B8A3F1B2C",
  direcao: "entrada",
  tipo: "texto",
  conteudo: "Bom dia, consegue me mandar o orçamento daquele item?",
  arquivoUrl: null,
  arquivoNome: null,
  reacoes: [{ emoji: "👍", deQuem: "nos" }],
  enviadaPor: null,
  enviadaPorNome: null,
  autorNome: "Cliente Demonstração",
  statusEntrega: "entregue",
  respondeuA: null,
  criadaEm: "2026-08-14T18:31:00.000Z",
};

/**
 * Pareamento do número pessoal do funcionário com o WhatsApp institucional
 * (ver docs/planos/whatsapp-institucional-funcionarios.md).
 *
 * O telefone é reconhecido no cadastro de vendedores, mas reconhecer não
 * autoriza: o acesso às consultas por WhatsApp só abre depois que a pessoa
 * confirma, na conversa, o código que aparece **aqui** — dentro do sistema,
 * onde ela entrou com senha. É isso que impede um celular emprestado, perdido
 * ou clonado de falar com a voz do dono.
 */
export const whatsappMeuNumeroSchema = z.object({
  /**
   * Código de 6 dígitos a ser respondido no WhatsApp. Nulo quando não há
   * nenhum pendente — ou quando o que havia já venceu, porque exibir um código
   * vencido levaria a pessoa a digitar algo que vai ser recusado.
   */
  codigo: z.string().nullable(),
  expiraEm: z.string().datetime().nullable(),
  /** O número que escreveu, como o WhatsApp entregou. Nulo antes da 1ª vez. */
  telefone: z.string().nullable(),
  confirmado: z.boolean(),
  /** Até quando o pareamento vale. Vencido, o código é pedido de novo. */
  validoAte: z.string().datetime().nullable(),
});
export type WhatsappMeuNumero = z.infer<typeof whatsappMeuNumeroSchema>;

/**
 * Recado interno pelo número da empresa
 * (ver docs/planos/whatsapp-institucional-funcionarios.md).
 *
 * **Só alcança a equipe.** Não há envio em massa para cliente nesta
 * plataforma: cliente recebe na conversa individual, onde alguém escreve para
 * alguém. Quem dispara aqui é uma pessoa, vendo a lista de quem vai receber —
 * a IA ajuda a redigir, mas não aperta o botão.
 */

/** Alguém que pode receber um recado, e se ele tem como chegar. */
export const whatsappDestinatarioSchema = z.object({
  vendedorId: z.string().uuid(),
  nome: z.string(),
  /** Telefone do cadastro de vendedores, formatado para leitura. */
  telefone: z.string().nullable(),
  /**
   * Falso quando o cadastro não tem telefone utilizável. A tela mostra a
   * pessoa mesmo assim, desmarcada e com o motivo: some-la faria "mandei para
   * a equipe" esconder quem ficou de fora.
   */
  alcancavel: z.boolean(),
  /** `superior` = tem gente abaixo na hierarquia. */
  superior: z.boolean(),
});
export type WhatsappDestinatario = z.infer<typeof whatsappDestinatarioSchema>;

export const whatsappRecadoCriarSchema = z.object({
  texto: z.string().trim().min(3, "Escreva o recado").max(1000),
  vendedorIds: z
    .array(z.string().uuid())
    .min(1, "Escolha pelo menos uma pessoa")
    .max(200),
  /**
   * Nulo/ausente = enviar agora. Com data, a varredura despacha na hora
   * marcada — a mesma rotina de minuto em minuto do agendamento de conversa.
   */
  enviarEm: dataCoagida().nullable().optional(),
  enviarPlataforma: z.boolean().default(true),
  enviarWhatsapp: z.boolean().default(true),
});
export type WhatsappRecadoCriar = z.infer<typeof whatsappRecadoCriarSchema>;

export const whatsappRecadoEditarSchema = z.object({
  texto: z.string().trim().min(3, "Escreva o recado").max(1000).optional(),
  vendedorIds: z
    .array(z.string().uuid())
    .min(1, "Escolha pelo menos uma pessoa")
    .max(200)
    .optional(),
  enviarEm: dataCoagida().nullable().optional(),
  enviarPlataforma: z.boolean().optional(),
  enviarWhatsapp: z.boolean().optional(),
});
export type WhatsappRecadoEditar = z.infer<typeof whatsappRecadoEditarSchema>;

export const whatsappRecadoDestinoSchema = z.object({
  nome: z.string(),
  telefone: z.string().nullable(),
  status: whatsappAgendamentoStatusSchema,
  erro: z.string().nullable(),
  enviadoEm: z.string().datetime().nullable(),
  lidoEm: z.string().datetime().nullable(),
});
export type WhatsappRecadoDestino = z.infer<typeof whatsappRecadoDestinoSchema>;

export const whatsappRecadoSchema = z.object({
  id: z.string().uuid(),
  texto: z.string(),
  enviarEm: z.string().datetime().nullable(),
  enviarPlataforma: z.boolean(),
  enviarWhatsapp: z.boolean(),
  status: whatsappAgendamentoStatusSchema,
  criadoPorNome: z.string(),
  criadoEm: z.string().datetime(),
  destinatarios: z.array(whatsappRecadoDestinoSchema),
  /** Contagens prontas para a tela não somar no cliente. */
  enviados: z.number().int(),
  falhas: z.number().int(),
});
export type WhatsappRecado = z.infer<typeof whatsappRecadoSchema>;

export const whatsappRecadoRecebidoSchema = z.object({
  id: z.string().uuid(),
  recadoId: z.string().uuid(),
  texto: z.string(),
  criadoPorNome: z.string(),
  criadoEm: z.string().datetime(),
  enviarEm: z.string().datetime().nullable(),
  lidoEm: z.string().datetime().nullable(),
  enviadoEm: z.string().datetime().nullable(),
  enviarPlataforma: z.boolean(),
  enviarWhatsapp: z.boolean(),
});
export type WhatsappRecadoRecebido = z.infer<typeof whatsappRecadoRecebidoSchema>;
