import type {
  WhatsappInterativo,
  WhatsappTransporte,
} from '@plataforma/contracts';

/**
 * O contrato que isola o resto do módulo de **qual** WhatsApp está do outro
 * lado.
 *
 * Ele já existia uma camada abaixo, dentro do worker
 * (`apps/whatsapp-worker/src/transport/whatsapp-transport.ts`), e resolvia a
 * troca de biblioteca. Não resolve a troca de **provedor**: a Evolution GO não
 * é uma biblioteca que o worker carrega, é um serviço que mantém as próprias
 * sessões — ela substitui o worker, não a `zapo-js` dentro dele. Por isso a
 * abstração sobe para a API, que é onde a decisão "quem fala pelo WhatsApp
 * desta empresa" realmente mora.
 *
 * O que **não** desce para o provedor, e é o ponto: regra de vínculo com
 * cliente, privacidade, RBAC, escopo de carteira, retenção e persistência
 * comercial continuam na API. O provedor transporta mensagem; ele não decide o
 * que é gravado.
 */

/**
 * Tudo que uma operação precisa saber sobre a sessão e o provedor dela,
 * resolvido de uma vez.
 *
 * Vem montado pelo `WhatsappProviderService` porque os segredos chegam
 * cifrados do banco: nenhum provedor decifra nada por conta própria, e nenhum
 * call site precisa saber que existe cifra no caminho.
 */
export interface ContextoSessao {
  empresaId: string;
  sessaoId: string;
  /**
   * Nulo na sessão institucional, que não pertence a vendedor nenhum. Quem lê
   * este campo para atribuir autoria precisa tratar o nulo — no número da
   * empresa, o autor de uma mensagem de saída é quem a enviou, não o dono do
   * aparelho, porque não há dono.
   */
  vendedorId: string | null;
  /**
   * Nome do vendedor no momento da consulta, so para compor o nome legivel da
   * instancia no gateway. Nulo na sessao institucional.
   */
  vendedorNome: string | null;
  /** Código do vendedor no ERP (`codigoErp`), idem: só para o nome legível. */
  vendedorCodigo?: string | null;
  /** Nome fantasia da empresa, idem: só para o nome legível. */
  empresaNome?: string | null;
  /**
   * O transporte da **sessão**, não o da empresa.
   *
   * A empresa escolhe um provedor de cada vez, mas a linha da sessão guarda
   * com qual ela foi conectada. Sem isso, trocar o padrão da empresa faria a
   * API falar Evolution com uma instância que ainda vive no worker do zapo —
   * e o erro apareceria como "mensagem não enviada", sem dizer por quê.
   */
  transporte: WhatsappTransporte;
  config: {
    workerUrl: string | null;
    evolutionUrl: string | null;
    /** Já decifrada. Nunca sai da API nem entra em log. */
    evolutionApiKey: string | null;
    historicoDias: number;
    /**
     * `advancedSettings` da Evolution GO, politica da empresa.
     *
     * Valem para **toda** instancia dela — vendedor, gerente, supervisor e o
     * numero institucional —, porque a regra e de atendimento, nao do
     * aparelho.
     */
    evolutionAlwaysOnline: boolean;
    evolutionIgnoreGroups: boolean;
    evolutionIgnoreStatus: boolean;
    evolutionReadMessages: boolean;
    evolutionRejectCall: boolean;
    evolutionMsgRejectCall: string | null;
    /** Preenchidos só quando a empresa configurou a Cloud API. */
    cloudApiPhoneNumberId: string | null;
    cloudApiBusinessAccountId: string | null;
    /** Já decifrado. Nunca sai da API nem entra em log. */
    cloudApiAccessToken: string | null;
    /** Já decifrado — assina o webhook. Nunca sai da API nem entra em log. */
    cloudApiAppSecret: string | null;
  };
  /** Preenchida só nas sessões da Evolution GO. */
  instancia: {
    nome: string | null;
    id: string | null;
    /** Já decifrado. */
    token: string | null;
    /** Já decifrado — é o que autentica a Evolution chamando a API de volta. */
    webhookSegredo: string | null;
  };
}

/**
 * O que o provedor devolve quando cria ou recria a instância do vendedor.
 *
 * Quem grava é o `WhatsappSessaoService`, não o provedor: a escrita passa por
 * RLS e por auditoria (`updatedBy`), e nenhum provedor tem — nem deve ter —
 * acesso ao Prisma.
 */
export interface DadosInstancia {
  nome: string;
  id: string | null;
  token: string | null;
  webhookSegredo: string | null;
}

export interface EstadoPareamento {
  status: 'desconectada' | 'pareando' | 'conectada' | 'banida';
  /** Conteúdo do QR a renderizar. Expira em segundos — sempre lido na hora. */
  qr: string | null;
  numero: string | null;
  erro: string | null;
}

/** Contato como o aparelho o conhece, antes de qualquer vínculo com cliente. */
export interface ContatoAparelho {
  jid: string;
  nome: string | null;
  /** Só dígitos — é assim que o casamento com `clientes` compara. */
  telefone: string | null;
  naoLidas?: number;
}

export interface FotoContato {
  conteudoBase64: string;
  mime: string;
}

export interface ArquivoParaEnviar {
  nome: string;
  mime: string;
  tipo: 'imagem' | 'video' | 'audio' | 'documento';
  conteudoBase64: string;
  legenda?: string | null;
  /**
   * Áudio gravado na hora. Hoje informativo: a Evolution GO 0.7.2 converte
   * todo áudio em mensagem de voz, gravado ou anexado.
   */
  ptt?: boolean;
}

/**
 * A mensagem mais antiga que a plataforma já tem de uma conversa. O pedido de
 * histórico da 0.7.2 é "N mensagens anteriores a esta", por conversa.
 */
export interface AncoraHistorico {
  jid: string;
  externoId: string;
  minha: boolean;
  criadaEm: Date;
}

export interface WhatsappProvider {
  readonly transporte: WhatsappTransporte;

  /**
   * Sobe a sessão: cria a instância se ainda não existir, reconecta se já
   * existir credencial. **Não espera o pareamento terminar** — o QR chega
   * depois, por `pareamento()`, e segurar a resposta HTTP até o vendedor ler o
   * código a deixaria pendurada por minutos.
   */
  iniciar(
    ctx: ContextoSessao,
    opcoes: { arquivarMensagens: boolean },
  ): Promise<DadosInstancia | null>;

  pareamento(ctx: ContextoSessao): Promise<EstadoPareamento>;

  /** Interrompe a conexão preservando a credencial — dá para reconectar. */
  desconectar(ctx: ContextoSessao): Promise<void>;

  /**
   * Reabre a conexão de um aparelho que continua pareado mas caiu, sem QR.
   * Recusa (erro) se já estiver conectado — quem chama confere antes.
   */
  forcarReconexao(ctx: ContextoSessao, numero: string | null): Promise<void>;

  /**
   * Reenvia o endereço do webhook a uma instância **conectada**, sem derrubar
   * a conexão. Opcional: transporte sem webhook configurável não tem.
   */
  atualizarWebhook?(ctx: ContextoSessao): Promise<void>;

  /**
   * Só o estado da conexão, sem efeito colateral (não pede QR). Opcional:
   * quem não tem, a vigia não confere.
   */
  estadoConexao?(ctx: ContextoSessao): Promise<'conectada' | 'desconectada'>;

  /**
   * Encerra a sessão **no WhatsApp**: o aparelho deixa de aparecer em
   * "Aparelhos conectados" e o próximo uso exige novo QR.
   *
   * Distinto de `desconectar` de propósito. Os dois viravam a mesma coisa no
   * zapo (a biblioteca não separa), mas na Evolution GO são operações
   * diferentes, e tratá-las como sinônimo faria "remover a conexão" apagar uma
   * credencial que a administração só queria pausar.
   */
  sairDoWhatsapp(ctx: ContextoSessao): Promise<void>;

  /**
   * Sai do WhatsApp **e** descarta a instância no provedor.
   *
   * É o que a exclusão de instância chama: deixar a instância órfã no gateway
   * a manteria com a credencial do WhatsApp do vendedor.
   */
  removerInstancia(ctx: ContextoSessao): Promise<void>;

  enviarTexto(
    ctx: ContextoSessao,
    dados: { jid: string; texto: string; respondeuA?: string | null },
  ): Promise<{ externoId: string }>;

  enviarArquivo(
    ctx: ContextoSessao,
    dados: { jid: string; arquivo: ArquivoParaEnviar },
  ): Promise<{ externoId: string }>;

  /**
   * Botões, lista, enquete, localização, contato e link com prévia. Os ids de
   * botão de resposta e de linha de lista já chegam preenchidos — é o que o
   * clique do cliente devolve.
   */
  enviarInterativo(
    ctx: ContextoSessao,
    dados: {
      jid: string;
      mensagem: WhatsappInterativo;
      respondeuA?: string | null;
    },
  ): Promise<{ externoId: string }>;

  /**
   * O número é conta comercial (WhatsApp Business)? Pelo nome comercial
   * verificado, que só conta comercial tem. `null` se não deu para saber.
   */
  /**
   * O identificador real de um número no WhatsApp (`/user/check`). Número
   * antigo pode existir sem o nono dígito: mandar para a forma com o 9
   * funciona, mas o eco volta pelo jid real e vira outro contato. Nulo quando
   * o gateway não respondeu — quem chama segue com o número montado.
   */
  verificarNumero(
    ctx: ContextoSessao,
    numero: string,
  ): Promise<{ existe: boolean; jid: string | null } | null>;

  contaComercial(
    ctx: ContextoSessao,
    numero: string,
  ): Promise<{ comercial: boolean; nome: string | null } | null>;

  /** Edita texto enviado daqui (`/message/edit`). */
  editarMensagem(
    ctx: ContextoSessao,
    dados: { jid: string; externoId: string; texto: string },
  ): Promise<void>;

  /** Apaga para todos uma mensagem enviada daqui (`/message/delete`). */
  apagarMensagem(
    ctx: ContextoSessao,
    dados: { jid: string; externoId: string },
  ): Promise<void>;

  /** "Digitando…", "gravando áudio…" ou parar (`/message/presence`). */
  presenca(
    ctx: ContextoSessao,
    dados: { jid: string; estado: 'digitando' | 'gravando' | 'parou' },
  ): Promise<void>;

  /**
   * Quem votou e em quê, numa enquete. As opções voltam como hash (SHA-256
   * do texto, em hex) — a tradução é de quem tem as opções gravadas.
   */
  resultadosEnquete(
    ctx: ContextoSessao,
    enqueteExternoId: string,
  ): Promise<
    {
      nome: string | null;
      telefone: string | null;
      opcoesHash: string[];
      votadoEm: string | null;
    }[]
  >;

  marcarLida(
    ctx: ContextoSessao,
    dados: { jid: string; externoId: string },
  ): Promise<void>;

  /** `emoji` vazio remove a reação — mesma convenção do WhatsApp. */
  reagir(
    ctx: ContextoSessao,
    dados: {
      jid: string;
      alvoExternoId: string;
      alvoNosso: boolean;
      emoji: string;
    },
  ): Promise<void>;

  listarContatos(
    ctx: ContextoSessao,
    busca?: string,
  ): Promise<ContatoAparelho[]>;

  listarConversas(ctx: ContextoSessao): Promise<ContatoAparelho[]>;

  obterFotoContato(
    ctx: ContextoSessao,
    jid: string,
    telefone?: string | null,
  ): Promise<FotoContato | null>;

  sincronizarAgenda(ctx: ContextoSessao): Promise<void>;

  /**
   * Troca a foto da **própria conta** de WhatsApp da instância.
   *
   * `urlImagem` é baixada pelo gateway, que não converte nada: tem de ser
   * JPEG, que é o que o WhatsApp aceita.
   */
  definirFotoPerfil(ctx: ContextoSessao, urlImagem: string): Promise<void>;

  importarHistorico(
    ctx: ContextoSessao,
    dias: number,
    ancoras: AncoraHistorico[],
  ): Promise<{ encontradas: number; conversas: number }>;

  /**
   * Envio por template pré-aprovado — a única forma de mandar mensagem fora
   * da janela de 24h que a Meta aceita para texto livre.
   *
   * **Opcional de propósito.** Só a Cloud API implementa; `zapo` e
   * `evolution_go` nem precisam saber que este método existe — nenhum dos
   * dois tem o conceito de template da Meta.
   */
  enviarTemplate?(
    ctx: ContextoSessao,
    dados: { jid: string; nome: string; idioma: string; parametros?: string[] },
  ): Promise<{ externoId: string }>;

  /**
   * Busca os templates aprovados no Business Manager. **Opcional**, mesma
   * razão de `enviarTemplate` — só a Cloud API tem o conceito.
   *
   * Só a chamada HTTP: quem grava em `WhatsappTemplate` é
   * `WhatsappConfigService`, não o provider (ele não toca Prisma).
   */
  sincronizarTemplates?(ctx: ContextoSessao): Promise<TemplateSincronizado[]>;
}

export interface TemplateSincronizado {
  metaId: string;
  nome: string;
  idioma: string;
  categoria: string;
  status: string;
  componentes: unknown;
}
