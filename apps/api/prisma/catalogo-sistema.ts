import type { PrismaClient } from '@prisma/client';

/**
 * A estrutura de navegação e de permissão do sistema, em um lugar só.
 *
 * ## Por que este arquivo existe
 *
 * Isto vivia duas vezes: nos arrays do `seed-base.ts` (que monta uma base do
 * zero) e espalhado em `INSERT` de 17 migrations (que é o que chega numa base
 * já em produção, porque o seed é destrutivo e nunca roda contra dado real).
 * Duas listas do mesmo fato divergem — e divergiram, três vezes, encontradas na
 * auditoria de 2026-08-25:
 *
 * 1. `agente`, `agente-config` e `sugestao-compra` nasceram em migration e nunca
 *    entraram no seed: base nova subia sem o assistente.
 * 2. As permissões que a migration `perm_agente_equipe_comercial` concedeu ao
 *    comercial não estavam no seed — e como o seed **apaga** todas as permissões
 *    antes de recriá-las, rodá-lo apagava o agente da equipe.
 * 3. O perfil Diretor era montado por uma lista de negação escrita à mão, então
 *    rotina de Administração nova nascia **liberada** para ele. Quatro já haviam
 *    escapado, entre elas a tela que guarda a chave da API de IA.
 *
 * Agora há uma definição só. Quem a aplica são dois chamadores:
 *
 * - `seed-base.ts`, ao criar uma base do zero;
 * - `sincronizar-catalogo.ts`, rodado com a role dona contra uma base que já
 *   existe (ver docs/runbook-operacao.md).
 *
 * ## O que **não** entra aqui
 *
 * Permissão já concedida a um perfil é **configuração do cliente**, não catálogo
 * do software: o administrador pode ter desmarcado algo de propósito. Por isso o
 * sincronizador nunca mexe em `perfil_permissoes` — as listas abaixo valem na
 * **criação** dos perfis (seed), e conceder algo a uma base existente continua
 * sendo trabalho de uma migration explícita, escrita para aquela decisão.
 *
 * A exceção é o Diretor, e ela é de segurança: ver `sincronizarEstrutura`.
 */

/** Módulos: o primeiro nível do menu lateral. */
export const MODULO = {
  administracao: 'seed-modulo-administracao',
  comercial: 'seed-modulo-comercial',
  crm: 'seed-modulo-crm',
  gerencial: 'seed-modulo-gerencial',
  cadastros: 'seed-modulo-cadastros',
  consultas: 'seed-modulo-consultas',
  administrativo: 'seed-modulo-administrativo',
  relatorios: 'seed-modulo-relatorios',
} as const;

export const MODULOS = [
  {
    id: MODULO.administracao,
    nome: 'Administração',
    icone: 'settings',
    ordem: 1,
    // Fora do celular por decisão de 2026-11-10: no celular ficam os módulos
    // de vendedor, supervisor, gerente, administrativo e diretor. A empresa não
    // consegue religar (o catálogo é o teto — ver `noCelular` em estrutura).
    disponivelTelaPequena: false,
  },
  { id: MODULO.comercial, nome: 'Comercial', icone: 'briefcase', ordem: 2 },
  { id: MODULO.crm, nome: 'CRM', icone: 'handshake', ordem: 3 },
  { id: MODULO.gerencial, nome: 'Gerencial', icone: 'users-round', ordem: 4 },
  { id: MODULO.consultas, nome: 'Consultas', icone: 'chart-column', ordem: 4 },
  { id: MODULO.cadastros, nome: 'Cadastros', icone: 'database', ordem: 5 },
  // Rotinas da retaguarda: aprovação de cadastro, Central de Notas, compras e
  // frete (docs/planos/2026-12-15-modulo-administrativo.md).
  {
    id: MODULO.administrativo,
    nome: 'Administrativo',
    icone: 'clipboard-list',
    ordem: 6,
  },
  // Relatórios com filtros, tela, PDF e Excel — Gerente, Administrativo e
  // administradores (docs/planos/2026-10-13-modulo-relatorios.md).
  { id: MODULO.relatorios, nome: 'Relatórios', icone: 'file-text', ordem: 7 },
];

/**
 * Menu com tela própria. Cada um gera **uma** rotina, de mesmo nome, cujo
 * `codigo` é o que o `@RequirePermission` do controller exige.
 */
export interface DefinicaoMenu {
  id: string;
  nome: string;
  rota?: string;
  icone?: string;
  codigo: string;
  moduloId: string;
  /** Grupo do menu (um de `MENU_GRUPOS`, do mesmo módulo). */
  grupoId?: string;
  disponivelTelaPequena?: boolean;
}

const GRUPO = {
  empresaAcessos: 'seed-grupo-empresa-acessos',
  comunicacao: 'seed-grupo-comunicacao',
  integracoes: 'seed-grupo-integracoes',
  sistema: 'seed-grupo-sistema',
} as const;

/**
 * Grupos dentro de um módulo: menu sem rota e **sem rotina**, que só reúne
 * outros (docs/planos/2026-12-17-menu-administracao-grupos.md). Não é permissão:
 * aparece para quem enxerga ao menos um item dele. A posição no módulo é a do
 * primeiro item do grupo em `MENUS`.
 */
export const MENU_GRUPOS: {
  id: string;
  nome: string;
  icone: string;
  moduloId: string;
}[] = [
  {
    id: GRUPO.empresaAcessos,
    nome: 'Empresa e acessos',
    icone: 'building-2',
    moduloId: MODULO.administracao,
  },
  {
    id: GRUPO.comunicacao,
    nome: 'Comunicação',
    icone: 'messages-square',
    moduloId: MODULO.administracao,
  },
  {
    id: GRUPO.integracoes,
    nome: 'Integrações e IA',
    icone: 'blocks',
    moduloId: MODULO.administracao,
  },
  {
    id: GRUPO.sistema,
    nome: 'Sistema',
    icone: 'settings-2',
    moduloId: MODULO.administracao,
  },
];

export const MENUS: DefinicaoMenu[] = [
  {
    id: 'seed-menu-empresas',
    nome: 'Empresas',
    rota: '/admin/empresas',
    icone: 'building',
    codigo: 'empresas',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.empresaAcessos,
  },
  {
    id: 'seed-menu-usuarios',
    nome: 'Usuários',
    rota: '/admin/usuarios',
    icone: 'users',
    codigo: 'usuarios',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.empresaAcessos,
  },
  {
    id: 'seed-menu-perfis',
    nome: 'Perfis',
    rota: '/admin/perfis',
    icone: 'shield',
    codigo: 'perfis',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.empresaAcessos,
  },
  {
    id: 'seed-menu-acessos',
    nome: 'Acessos',
    rota: '/admin/acessos',
    icone: 'history',
    codigo: 'acessos',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.empresaAcessos,
  },
  {
    // O cliente libera, por prazo, o suporte da plataforma no ambiente dele e
    // lê o log do que o suporte fez. Só o administrador da empresa. A tela
    // existia sem menu — ninguém chegava nela. docs/planos/2026-10-16-entrar-como-suporte.md
    id: 'seed-menu-suporte-acesso',
    nome: 'Liberação de Suporte',
    rota: '/admin/suporte-acesso',
    icone: 'life-buoy',
    codigo: 'suporte-acesso',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.empresaAcessos,
  },
  {
    // E-mail: servidor, modelos e identidade visual (SMTP_* e EMAIL_*) e, em outra
    // aba, os envios automáticos (rotina `resumo-email`, em ROTINAS_SEM_TELA).
    id: 'seed-menu-email',
    nome: 'E-mail',
    rota: '/admin/email',
    icone: 'mail',
    codigo: 'email',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.comunicacao,
  },
  {
    // SMS pela iAgente: saldo, URL do webhook e estatística/histórico dos
    // envios (docs/planos/2026-10-01-sms-iagente.md). O token fica em
    // Parâmetros, ao lado do SMTP.
    id: 'seed-menu-sms',
    nome: 'SMS',
    rota: '/admin/sms',
    icone: 'message-square-text',
    codigo: 'sms',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.comunicacao,
  },
  {
    id: 'seed-menu-configuracoes-whatsapp',
    nome: 'WhatsApp',
    rota: '/admin/whatsapp',
    icone: 'message-circle',
    codigo: 'whatsapp-config',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.comunicacao,
  },
  // Mural da tela inicial. A rotina controla **administrar** o cadastro; ler
  // o mural não exige permissão nenhuma (ver InicioController) — um aviso
  // que só quem publica pudesse ler não avisaria ninguém.
  {
    id: 'seed-menu-comunicados',
    nome: 'Comunicados',
    rota: '/admin/comunicados',
    icone: 'megaphone',
    codigo: 'comunicados',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.comunicacao,
  },
  {
    id: 'seed-menu-integracao',
    nome: 'Integração',
    rota: '/admin/integracao',
    icone: 'plug',
    codigo: 'integracao',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.integracoes,
  },
  // A tela que guarda a chave da API de IA e a conta conectada — exclusiva do
  // Administrador. Veio da migration 20260814194200_agente_ia. A rotina de
  // **usar** o assistente é outra (`agente`, em ROTINAS_SEM_TELA), pendurada
  // neste mesmo menu: usar não é configurar.
  // Configuração por função, como E-mail e SMS: os parâmetros de cada assunto
  // numa página só (usuário, 17/12/2026).
  {
    id: 'seed-menu-documentos-fiscais',
    nome: 'Documentos Fiscais',
    rota: '/admin/documentos-fiscais',
    icone: 'file-text',
    codigo: 'documentos-fiscais',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.integracoes,
  },
  {
    id: 'seed-menu-entregas-config',
    nome: 'Entregas e Fretes',
    rota: '/admin/entregas',
    icone: 'truck',
    codigo: 'entregas-config',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.integracoes,
  },
  {
    id: 'seed-menu-agente-config',
    nome: 'Agente IA',
    rota: '/admin/agente',
    icone: 'bot',
    codigo: 'agente-config',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.integracoes,
  },
  {
    // Coordenadas do cliente pela Geocoding API do Google: chave, URL e o lote
    // dos clientes sem coordenadas (docs/planos/geocodificacao-clientes.md).
    id: 'seed-menu-geolocalizacao',
    nome: 'Geolocalização',
    rota: '/admin/geolocalizacao',
    icone: 'map-pin',
    codigo: 'geolocalizacao',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.integracoes,
  },
  {
    // Base própria da Receita e parâmetros da coleta de leads (20/11/2026,
    // docs/planos/2026-11-20-prospeccao-leads-receita.md). Só administradores;
    // espelha a migration 20261120240000_base_receita.
    id: 'seed-menu-base-receita',
    nome: 'Base da Receita',
    rota: '/admin/base-receita',
    icone: 'database',
    codigo: 'base-receita',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.integracoes,
  },
  {
    id: 'seed-menu-parametros',
    nome: 'Parâmetros',
    rota: '/admin/parametros',
    icone: 'sliders-horizontal',
    codigo: 'parametros',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.sistema,
  },
  {
    id: 'seed-menu-estrutura',
    nome: 'Estrutura de Menu',
    rota: '/admin/estrutura',
    icone: 'layout-grid',
    // Uma rotina só para a tela inteira. Eram três (`modulos`, `menus`,
    // `rotinas`) para um único controller e uma única tela — três linhas na
    // tela de Perfis, multiplicadas por nove ações, para uma decisão só.
    codigo: 'estrutura',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.sistema,
    // Liberada no celular: ligar/desligar um módulo e conferir a árvore cabem
    // numa tela pequena. Só o arrastar (reordenar, mover de módulo) é de tela
    // grande — lá se usa o diálogo, que faz o mesmo pelos seletores.
  },
  {
    // Quem usa os feriados é a trava de horário de
    // trabalho — no feriado, quem tem "restringir horário" não entra.
    id: 'seed-menu-feriados',
    nome: 'Feriados',
    rota: '/admin/feriados',
    icone: 'calendar-off',
    codigo: 'feriados',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.sistema,
  },
  // Convênio de cobrança usado na 2ª via de boleto. Fica em Administração e
  // não em Cadastros de propósito: agência, conta e carteira erradas geram
  // boleto que o cliente não paga — não é dado que vendedor mantém.
  {
    id: 'seed-menu-contas-bancarias',
    nome: 'Contas Bancárias',
    rota: '/admin/contas-bancarias',
    icone: 'landmark',
    codigo: 'contas-bancarias',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.sistema,
  },
  {
    // Backup da própria empresa: gerar, baixar e excluir o pacote (dados e
    // arquivos). Só o administrador da empresa — rotina de Administração, que
    // os outros perfis nunca recebem. O agendamento é da plataforma
    // (Plataforma > Backups de empresas). docs/planos/2026-10-13-backup-por-empresa.md
    id: 'seed-menu-backups',
    nome: 'Backups',
    rota: '/admin/backups',
    icone: 'archive',
    codigo: 'backups',
    moduloId: MODULO.administracao,
    grupoId: GRUPO.sistema,
  },
  {
    id: 'seed-menu-dashboard-comercial',
    nome: 'Dashboard',
    rota: '/comercial/dashboard',
    icone: 'gauge',
    codigo: 'dashboard-comercial',
    moduloId: MODULO.comercial,
  },
  {
    id: 'seed-menu-produtos',
    nome: 'Produtos',
    rota: '/comercial/produtos',
    icone: 'package',
    codigo: 'produtos',
    moduloId: MODULO.comercial,
  },
  // Produtos aparece em dois módulos, com rotinas diferentes: no Comercial
  // (`produtos`) é o catálogo de consulta do vendedor; aqui é a manutenção do
  // cadastro. Rotinas separadas porque o menu nasce da permissão — com um
  // código só, quem pode consultar veria também a tela de manutenção.
  //
  // Num produto vindo do ERP a tela de manutenção não altera os campos que o
  // ERP manda (ver CAMPOS_DO_ERP em produtos.service.ts).
  {
    id: 'seed-menu-produtos-cadastro',
    nome: 'Produtos',
    rota: '/cadastros/produtos',
    icone: 'package',
    codigo: 'produtos-cadastro',
    moduloId: MODULO.cadastros,
  },
  // Campos complementares do produto. Estava em Administração; veio para cá, logo depois do cadastro de Produtos,
  // porque é onde se usa — e aqui vale para quem tem acesso ao módulo, sem a
  // reserva que `corrigirPermissoesDoDiretor` impõe às rotinas de Administração.
  //
  // Não confundir com "Campos do Cliente": lá se escolhe quais campos **já
  // existentes** podem ser editados; aqui se **cria** o campo, porque cada
  // empresa guarda dados diferentes do produto (diluição, dimensões, tensão).
  //
  // Preencher o valor num produto não passa por esta rotina: é `produtos.editar`.
  {
    id: 'seed-menu-produtos-campos',
    nome: 'Campos do Produto',
    rota: '/admin/produtos-campos',
    icone: 'ruler',
    codigo: 'produtos-campos',
    moduloId: MODULO.cadastros,
    // Tela de configuração: fora do celular (decisão de 2026-11-10).
    disponivelTelaPequena: false,
  },
  {
    id: 'seed-menu-clientes',
    nome: 'Clientes',
    rota: '/cadastros/clientes',
    icone: 'users',
    codigo: 'clientes',
    // Cadastro de Clientes mora em Cadastros (junto de Tabelas de Preço,
    // Condições de Pagamento etc.), não em Comercial, que é operação.
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-clientes-config',
    nome: 'Campos do Cliente',
    rota: '/admin/clientes-config',
    icone: 'list-checks',
    codigo: 'clientes-config',
    // Veio da Administração em 17/12/2026, para junto de "Campos do Produto".
    // Base existente: nenhum perfil a recebe sozinho, o administrador libera.
    moduloId: MODULO.cadastros,
    disponivelTelaPequena: false,
  },
  {
    id: 'seed-menu-posicao-cliente',
    nome: 'Posição de Cliente',
    rota: '/comercial/posicao-cliente',
    icone: 'user-search',
    codigo: 'posicao-cliente',
    moduloId: MODULO.comercial,
  },
  // A lista dos clientes que o resumo por e-mail só conta (LGPD): chance de
  // compra, risco de perda e comodato sem venda (03/12/2026). Recorte pela
  // carteira. Espelha a migration 20261204160000_oportunidades_carteira.
  {
    id: 'seed-menu-oportunidades-carteira',
    nome: 'Oportunidades da Carteira',
    rota: '/comercial/oportunidades-carteira',
    icone: 'target',
    codigo: 'oportunidades-carteira',
    moduloId: MODULO.comercial,
  },
  // Mapa da carteira e dos leads, com calor e Top N (20/11/2026,
  // docs/planos/2026-11-20-mapas-clientes-rotas.md). Escopo de carteira no servidor.
  // Evolução de venda por categoria, cliente e CNAE, com produto e cliente no
  // detalhe e gráficos (20/11/2026, docs/planos/2026-11-20-evolucao-vendas-comercial.md).
  {
    id: 'seed-menu-evolucao-vendas',
    nome: 'Evolução de Vendas',
    rota: '/comercial/evolucao-vendas',
    icone: 'chart-line',
    codigo: 'evolucao-vendas',
    moduloId: MODULO.comercial,
  },
  {
    id: 'seed-menu-mapa-clientes',
    nome: 'Mapa de Clientes',
    rota: '/comercial/mapa',
    icone: 'map',
    codigo: 'mapa-clientes',
    moduloId: MODULO.comercial,
  },
  {
    id: 'seed-menu-estoque',
    nome: 'Estoque',
    rota: '/comercial/estoque',
    icone: 'boxes',
    codigo: 'estoque',
    moduloId: MODULO.comercial,
  },
  // Conversas de WhatsApp: a tela de atendimento ao vivo do vendedor. Chamava-se
  // "Atendimento" até 2026-09-02, quando "Meus Atendimentos" (o registro do que
  // já foi feito) entrou no mesmo módulo e os dois nomes passaram a competir:
  // aqui é o **canal**, lá é o histórico. A rota continua `/comercial/atendimento`
  // de propósito — as notificações do sino gravadas no banco apontam para ela.
  //
  // A conexão do aparelho é um botão dentro desta própria tela — quem conecta
  // o WhatsApp dele, e um menu separado só para parear seria um item a mais
  // para ele nunca encontrar. O que é decisão da empresa (transporte,
  // retenção) fica no módulo Configurações.
  //
  // As ações da rotina, para o RBAC:
  //   visualizar → ver as próprias conversas
  //   cadastrar  → enviar mensagem
  //   editar     → conectar/desconectar o aparelho e vincular contato a cliente
  {
    id: 'seed-menu-whatsapp',
    nome: 'Conversas',
    rota: '/comercial/atendimento',
    icone: 'message-circle',
    codigo: 'whatsapp-conversas',
    moduloId: MODULO.comercial,
  },
  // Linha do tempo do que o vendedor fez — o histórico de atendimento do
  // cliente visto pelo lado de quem atende. Só leitura: o conteúdo é gravado
  // pelas rotinas que fazem o atendimento (WhatsApp, documentos, orçamentos,
  // agenda), e não há inclusão aqui.
  {
    id: 'seed-menu-meus-atendimentos',
    nome: 'Meus Atendimentos',
    rota: '/comercial/meus-atendimentos',
    icone: 'history',
    codigo: 'meus-atendimentos',
    moduloId: MODULO.comercial,
  },
  // Leads captados pela IA no número institucional.
  //
  // `visualizar` vai também para o Vendedor, porque ele precisa ver o que lhe
  // foi entregue — o recorte de quem enxerga o quê é do service, não da
  // permissão: quem tem equipe vê a fila inteira, quem não tem vê só o seu.
  // `editar` (distribuir, descartar) fica com quem distribui.
  {
    id: 'seed-menu-leads',
    nome: 'Leads',
    rota: '/comercial/leads',
    icone: 'user-search',
    codigo: 'leads',
    moduloId: MODULO.crm,
  },
  // Mapa para trabalhar os leads (decisão de 21/11/2026: "o mapa é para
  // todos"). O vendedor vê os dele; distribuir e gerar ficam com a supervisão,
  // pela API. Espelha a migration 20261121150000_mapa_leads.
  {
    id: 'seed-menu-mapa-leads',
    nome: 'Mapa de Leads',
    rota: '/comercial/mapa-leads',
    icone: 'map-pinned',
    codigo: 'mapa-leads',
    moduloId: MODULO.crm,
  },
  // Relatórios gerenciais de leads (docs/planos/2026-12-03-trabalhar-o-lead.md,
  // Fase 4): só supervisores e gerentes (decisão do usuário, 03/12/2026) — a API
  // confere também que quem pede distribui. Espelha a migration
  // 20261203230000_leads_relatorios.
  {
    id: 'seed-menu-leads-relatorios',
    nome: 'Relatórios de Leads',
    rota: '/comercial/leads/relatorios',
    icone: 'chart-column',
    codigo: 'leads-relatorios',
    moduloId: MODULO.crm,
  },
  // Coletar empresas na base da Receita para virar lead (20/11/2026,
  // docs/planos/2026-11-20-prospeccao-leads-receita.md). Supervisor, Gerente,
  // Diretor e administradores; espelha a migration 20261120230000_prospeccao_leads.
  {
    id: 'seed-menu-prospeccao-leads',
    nome: 'Prospecção de Leads',
    rota: '/comercial/prospeccao',
    icone: 'radar',
    codigo: 'prospeccao-leads',
    moduloId: MODULO.crm,
  },
  {
    id: 'seed-menu-oportunidades',
    nome: 'Oportunidades',
    rota: '/crm/oportunidades',
    icone: 'trending-up',
    codigo: 'oportunidades',
    moduloId: MODULO.crm,
  },
  {
    id: 'seed-menu-atividades',
    nome: 'Atividades',
    rota: '/crm/atividades',
    icone: 'list-checks',
    codigo: 'atividades',
    moduloId: MODULO.crm,
  },
  {
    id: 'seed-menu-agenda',
    nome: 'Agenda',
    rota: '/crm/agenda',
    icone: 'calendar-days',
    codigo: 'agenda',
    moduloId: MODULO.crm,
  },
  {
    id: 'seed-menu-orcamentos',
    nome: 'Orçamentos',
    rota: '/crm/orcamentos',
    icone: 'clipboard-list',
    codigo: 'orcamentos',
    moduloId: MODULO.comercial,
  },
  {
    id: 'seed-menu-vendedores',
    nome: 'Vendedores',
    rota: '/gerencial/vendedores',
    icone: 'user-round',
    codigo: 'vendedores',
    moduloId: MODULO.gerencial,
  },
  {
    id: 'seed-menu-objetivos',
    nome: 'Objetivos',
    rota: '/gerencial/objetivos',
    icone: 'target',
    codigo: 'objetivos',
    moduloId: MODULO.gerencial,
  },
  // Recado pelo WhatsApp da empresa **para a equipe** — nunca para cliente.
  //
  // Rotina própria, e não uma ação de `whatsapp-conversas`, pelo mesmo
  // raciocínio de `whatsapp-equipe`: escrever no celular de todo o time é
  // concessão consciente, não efeito colateral de dar acesso ao Atendimento.
  //
  // Fica no Gerencial e não no Comercial porque o alcance é a hierarquia
  // abaixo de quem envia: é ferramenta de quem conduz equipe, ao lado de
  // Vendedores e Objetivos. Pelo mesmo motivo não vai ao Vendedor por
  // padrão — quem não tem ninguém abaixo só mandaria recado para si mesmo.
  {
    id: 'seed-menu-recados',
    nome: 'Recado para a equipe',
    rota: '/gerencial/recados',
    icone: 'send',
    codigo: 'whatsapp-recados',
    moduloId: MODULO.gerencial,
  },
  {
    id: 'seed-menu-whatsapp-historico',
    nome: 'Histórico do WhatsApp',
    rota: '/gerencial/whatsapp',
    icone: 'history',
    codigo: 'whatsapp-historico',
    moduloId: MODULO.gerencial,
  },
  // Equipamento de comodato e os produtos que se aplicam nele (ver
  // docs/planos/equipamentos-comodato.md). Os itens são a relação `aplicacao`
  // de produto_relacionados — a mesma do card "Relacionados" do produto.
  // Saiu de Cadastros para o Gerencial em 2026-10-09 (decisão do usuário).
  // Mesma rotina e mesmo código: as permissões já concedidas acompanham.
  {
    id: 'seed-menu-equipamentos-comodato',
    nome: 'Equipamentos de Comodato',
    rota: '/gerencial/equipamentos-comodato',
    icone: 'wrench',
    codigo: 'equipamentos-comodato',
    moduloId: MODULO.gerencial,
  },
  // Concorrente que atende o cliente (2026-12-09, docs/planos/
  // 2026-12-09-concorrentes-contatos-vendedor.md). O vendedor não recebe a
  // tela: cadastra o concorrente na hora, de dentro do cliente, com
  // `clientes.editar`. Espelha a migration 20261209120000_concorrentes.
  {
    id: 'seed-menu-concorrentes',
    nome: 'Concorrentes',
    rota: '/gerencial/concorrentes',
    icone: 'swords',
    codigo: 'concorrentes',
    moduloId: MODULO.gerencial,
  },
  // Criada originalmente pela migration 20260814192300_sugestao_compra e
  // ausente daqui até 2026-08-25 — base nova nascia sem a rotina, e a
  // ferramenta `sugerir_compras` do agente ficava fora do catálogo do
  // vendedor. Toda rotina que nasce numa migration precisa vir para cá
  // também: são as duas metades do mesmo estado esperado.
  // Saiu de Consultas para o Gerencial em 2026-10-09 (decisão do usuário).
  // Mesma rotina e mesmo código: as permissões já concedidas acompanham.
  {
    id: 'seed-menu-sugestao-compra',
    nome: 'Sugestão de Compra',
    rota: '/gerencial/sugestao-compra',
    icone: 'lightbulb',
    codigo: 'sugestao-compra',
    moduloId: MODULO.gerencial,
  },
  {
    id: 'seed-menu-categorias',
    nome: 'Categorias',
    rota: '/cadastros/categorias',
    icone: 'tags',
    codigo: 'categorias',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-condicoes-pagamento',
    nome: 'Condições de Pagamento',
    rota: '/cadastros/condicoes-pagamento',
    icone: 'credit-card',
    codigo: 'condicoes-pagamento',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-armazens',
    nome: 'Armazéns',
    rota: '/cadastros/armazens',
    icone: 'warehouse',
    codigo: 'armazens',
    moduloId: MODULO.cadastros,
  },
  // Itens da tabela de preço vêm embutidos no detalhe (GET /tabelas-preco/:id/itens), sem menu/rotina própria — mesmo racional de Notas de Saída.
  {
    id: 'seed-menu-tabelas-preco',
    nome: 'Tabelas de Preço',
    rota: '/cadastros/tabelas-preco',
    icone: 'tag',
    codigo: 'tabelas-preco',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-estados',
    nome: 'Estados',
    rota: '/cadastros/estados',
    icone: 'map',
    codigo: 'estados',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-municipios',
    nome: 'Municípios',
    rota: '/cadastros/municipios',
    icone: 'map-pin',
    codigo: 'municipios',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-ceps',
    nome: 'CEPs',
    rota: '/cadastros/ceps',
    icone: 'map-pinned',
    codigo: 'ceps',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-paises',
    nome: 'Países',
    rota: '/cadastros/paises',
    icone: 'globe',
    codigo: 'paises',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-cnaes',
    nome: 'CNAEs',
    rota: '/cadastros/cnaes',
    icone: 'file-badge',
    codigo: 'cnaes',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-regras-desconto',
    nome: 'Regras de Desconto',
    rota: '/cadastros/regras-desconto',
    icone: 'percent',
    codigo: 'regras-desconto',
    moduloId: MODULO.cadastros,
  },
  // Notas de Saída e Títulos a Receber são espelho do ERP: leitura do que o
  // ERP mandou, sem CRUD próprio. Ficavam no módulo Comercial e mudaram
  // para Cadastros em 2026-09-02, a pedido do usuário — o Comercial é o que o
  // vendedor **faz** (atender, orçar, cobrar), e estes dois são o registro do
  // que já foi faturado. A rota continua `/comercial/...`: notificações e
  // links já emitidos apontam para ela.
  //
  // Notas de Saída é um cadastro mestre-detalhe: os itens vêm embutidos no
  // detalhe da nota (GET /notas-saida/:id), sem menu/rotina própria.
  {
    id: 'seed-menu-notas-saida',
    nome: 'Notas de Saída',
    rota: '/comercial/notas-saida',
    icone: 'file-text',
    codigo: 'notas-saida',
    moduloId: MODULO.cadastros,
  },
  {
    id: 'seed-menu-titulos-receber',
    nome: 'Títulos a Receber',
    rota: '/comercial/titulos-receber',
    icone: 'receipt',
    codigo: 'titulos-receber',
    moduloId: MODULO.cadastros,
  },
  // Módulo Administrativo, na ordem do menu.
  // Os dois dashboards têm item próprio (pedido do usuário, 2026-12-16): dentro
  // das listas ninguém os achava. Da empresa inteira, sem recorte de carteira.
  // Base existente: migration 20261216010000_dashboards_administrativo.
  {
    id: 'seed-menu-dashboard-documentos',
    nome: 'Dashboard de Documentos',
    rota: '/administrativo/dashboard-documentos',
    icone: 'chart-column',
    codigo: 'dashboard-documentos',
    moduloId: MODULO.administrativo,
  },
  {
    id: 'seed-menu-dashboard-fretes',
    nome: 'Dashboard de Fretes',
    rota: '/administrativo/dashboard-fretes',
    icone: 'gauge',
    codigo: 'dashboard-fretes',
    moduloId: MODULO.administrativo,
  },
  // Fila de aprovação do cadastro: rotina própria porque aprovar é papel
  // distinto de editar (a permissão que decide se a edição grava ou entra na
  // fila é `clientes.aprovar`).
  {
    id: 'seed-menu-clientes-alteracoes',
    nome: 'Alterações de Cliente',
    rota: '/cadastros/clientes-alteracoes',
    icone: 'file-clock',
    codigo: 'clientes-alteracoes',
    moduloId: MODULO.administrativo,
  },
  {
    // Central de Notas 2a: documentos fiscais recebidos (XML de NF-e/CT-e).
    // Base existente: migration 20261211120000_central_notas_documentos_recebidos.
    id: 'seed-menu-central-notas',
    nome: 'Central de Notas',
    rota: '/cadastros/central-notas',
    icone: 'inbox',
    codigo: 'central-notas',
    moduloId: MODULO.administrativo,
  },
  {
    id: 'seed-menu-notas-entrada',
    nome: 'Notas de Entrada',
    rota: '/cadastros/notas-entrada',
    icone: 'file-input',
    codigo: 'notas-entrada',
    moduloId: MODULO.administrativo,
  },
  {
    // Central de Notas 1c: espelho da SC7, read-only.
    id: 'seed-menu-pedidos-compra',
    nome: 'Pedidos de Compra',
    rota: '/cadastros/pedidos-compra',
    icone: 'shopping-cart',
    codigo: 'pedidos-compra',
    moduloId: MODULO.administrativo,
  },
  // O outro lado do estoque, e espelho do ERP pelo mesmo motivo de Notas de
  // Saída e Títulos a Receber. Notas de Entrada também é mestre-detalhe: os itens vêm no detalhe
  // (GET /notas-entrada/:id), sem menu/rotina própria.
  //
  // Nenhuma das duas entra em VENDEDOR_PERMISSOES / SUPERVISAO_PERMISSOES (o
  // Gerente recebe à parte, por MODULO_ADMINISTRATIVO_PERMISSOES), e
  // isso é decisão, não esquecimento: a nota de entrada carrega o custo de
  // compra, e quem enxerga custo enxerga a margem de tudo que vende.
  {
    id: 'seed-menu-fornecedores',
    nome: 'Fornecedores',
    rota: '/cadastros/fornecedores',
    icone: 'truck',
    codigo: 'fornecedores',
    moduloId: MODULO.administrativo,
  },
  // Espelho da SA4; aqui só o prazo de entrega se edita. Base existente:
  // migration 20261215200000_transportadoras_entregas.
  {
    id: 'seed-menu-transportadoras',
    nome: 'Transportadoras',
    rota: '/cadastros/transportadoras',
    icone: 'truck',
    codigo: 'transportadoras',
    moduloId: MODULO.administrativo,
  },
  {
    id: 'seed-menu-entregas',
    nome: 'Entregas',
    rota: '/administrativo/entregas',
    icone: 'package-check',
    codigo: 'entregas',
    moduloId: MODULO.administrativo,
  },
  // Custo da empresa inteira: os perfis são os da Central de Notas, sem vendas.
  // Base existente: migration 20261215233000_modulo_administrativo.
  {
    id: 'seed-menu-fretes',
    nome: 'Fretes',
    rota: '/administrativo/fretes',
    icone: 'receipt-text',
    codigo: 'fretes',
    moduloId: MODULO.administrativo,
  },
  {
    // Central de Notas 1b: SA5 (produto x fornecedor) e SA7 (produto x
    // cliente). Editável — a alteração volta ao ERP pela fila de pendentes.
    id: 'seed-menu-amarracoes-produto',
    nome: 'Amarração de Produtos',
    rota: '/cadastros/amarracoes-produto',
    icone: 'link',
    codigo: 'amarracoes-produto',
    moduloId: MODULO.administrativo,
  },
  // Aniversário de quem trabalha na empresa, com ou sem acesso ao sistema. Base
  // existente: migration 20261215230000_aniversariantes.
  {
    id: 'seed-menu-aniversariantes',
    nome: 'Aniversariantes',
    rota: '/cadastros/aniversariantes',
    icone: 'cake',
    codigo: 'aniversariantes',
    moduloId: MODULO.administrativo,
  },
  // Cadastros fiscais da Central de Notas (docs/planos/2026-12-10-central-de-notas.md):
  // espelhos read-only do ERP, para Administrador, Diretor e Administrativo.
  // Base existente: migration 20261210120000_central_notas_cadastros_fiscais.
  {
    id: 'seed-menu-tes',
    nome: 'TES',
    rota: '/cadastros/tes',
    icone: 'file-cog',
    codigo: 'tes',
    moduloId: MODULO.administrativo,
  },
  {
    id: 'seed-menu-naturezas',
    nome: 'Naturezas',
    rota: '/cadastros/naturezas',
    icone: 'wallet',
    codigo: 'naturezas',
    moduloId: MODULO.administrativo,
  },
  {
    id: 'seed-menu-centros-custo',
    nome: 'Centros de Custo',
    rota: '/cadastros/centros-custo',
    icone: 'landmark',
    codigo: 'centros-custo',
    moduloId: MODULO.administrativo,
  },
  // Consultas gerenciais: uma rotina por tela, para que a permissão de
  // exportar possa ser dada em uma e não na outra.
  {
    id: 'seed-menu-consulta-vendas-cliente',
    nome: 'Vendas por Cliente',
    rota: '/consultas/vendas-cliente',
    icone: 'users-round',
    codigo: 'consulta-vendas-cliente',
    moduloId: MODULO.consultas,
  },
  {
    id: 'seed-menu-consulta-vendas-produto',
    nome: 'Vendas por Produto',
    rota: '/consultas/vendas-produto',
    icone: 'package-search',
    codigo: 'consulta-vendas-produto',
    moduloId: MODULO.consultas,
  },
  // A mesma apuração da consulta por produto, agrupada em árvore
  // (categoria → subcategoria → produto). Rotina própria, e não uma aba da
  // outra, porque a permissão de exportar é decidida por tela.
  {
    id: 'seed-menu-consulta-vendas-categoria',
    nome: 'Vendas por Categoria',
    rota: '/consultas/vendas-categoria',
    icone: 'folder-tree',
    codigo: 'consulta-vendas-categoria',
    moduloId: MODULO.consultas,
  },
  // A mesma apuração, agrupada em árvore (CNAE do cliente → produto). O CNAE
  // é vínculo do cliente (cliente_cnaes), não do produto — ver
  // ConsultasService.vendasPorCnae.
  {
    id: 'seed-menu-consulta-vendas-cnae',
    nome: 'Vendas por CNAE',
    rota: '/consultas/vendas-cnae',
    icone: 'tags',
    codigo: 'consulta-vendas-cnae',
    moduloId: MODULO.consultas,
  },
  {
    id: 'seed-menu-consulta-vendas-vendedor',
    nome: 'Vendas por Vendedor',
    rota: '/consultas/vendas-vendedor',
    icone: 'user-round',
    codigo: 'consulta-vendas-vendedor',
    moduloId: MODULO.consultas,
  },
  {
    id: 'seed-menu-dashboard-gerencial',
    nome: 'Dashboard Gerencial',
    rota: '/gerencial/dashboard',
    icone: 'gauge',
    codigo: 'dashboard-gerencial',
    moduloId: MODULO.gerencial,
  },
  // Acompanhamento da equipe: tempos de atendimento, cobertura, cadastro, mix,
  // descontos, orçamentos e comodato por vendedor (docs/planos/2026-10-27-acompanhamento-equipe.md).
  // Supervisor, Gerente e Diretor; o alcance vem da hierarquia do cadastro de Vendedores.
  {
    id: 'seed-menu-acompanhamento-equipe',
    nome: 'Acompanhamento da Equipe',
    rota: '/gerencial/acompanhamento',
    icone: 'activity',
    codigo: 'acompanhamento-equipe',
    moduloId: MODULO.gerencial,
  },
  // Mapa da equipe e, na fase 4 do plano, as rotas de visita (20/11/2026).
  {
    id: 'seed-menu-mapa-rotas',
    nome: 'Mapa e Rotas',
    rota: '/gerencial/mapa',
    icone: 'route',
    codigo: 'mapa-rotas',
    moduloId: MODULO.gerencial,
  },
  {
    id: 'seed-menu-consulta-evolucao',
    nome: 'Evolução Mensal',
    rota: '/consultas/evolucao',
    icone: 'trending-up',
    codigo: 'consulta-evolucao',
    moduloId: MODULO.consultas,
  },
  {
    id: 'seed-menu-relatorio-compras',
    nome: 'Compras',
    rota: '/relatorios/compras',
    icone: 'package-plus',
    codigo: 'relatorio-compras',
    moduloId: MODULO.relatorios,
  },
  {
    id: 'seed-menu-relatorio-vendas',
    nome: 'Vendas por vendedor',
    rota: '/relatorios/vendas',
    icone: 'receipt',
    codigo: 'relatorio-vendas',
    moduloId: MODULO.relatorios,
  },
  {
    id: 'seed-menu-relatorio-estoque-compra',
    nome: 'Estoque e compra',
    rota: '/relatorios/estoque-compra',
    icone: 'boxes',
    codigo: 'relatorio-estoque-compra',
    moduloId: MODULO.relatorios,
  },
];

/**
 * Rotinas **sem tela própria**: existem só para o RBAC, penduradas no menu onde
 * a capacidade aparece. Não geram item de menu — por isso não estão em `MENUS`.
 */
export const ROTINAS_SEM_TELA: {
  codigo: string;
  nome: string;
  menuId: string;
}[] = [
  // Quem enxerga os valores de comissão nos itens de orçamento e de nota de
  // saída. Fica sob Orçamentos, que é onde a comissão aparece primeiro.
  {
    codigo: 'comissao',
    nome: 'Comissão (valores)',
    menuId: 'seed-menu-orcamentos',
  },
  // Ler a conversa de WhatsApp **de outro vendedor**. Separada de
  // `whatsapp-conversas` ("as minhas") de propósito: ler o atendimento alheio é
  // concessão consciente, não efeito colateral de dar acesso à tela.
  {
    codigo: 'whatsapp-equipe',
    nome: 'WhatsApp da equipe',
    menuId: 'seed-menu-whatsapp',
  },
  // Aba "Envios automáticos" da tela de E-mail: resumo comercial, aniversário,
  // metas, documentos recebidos e fretes. Teve tela própria até 17/12/2026.
  {
    codigo: 'resumo-email',
    nome: 'E-mails automáticos',
    menuId: 'seed-menu-email',
  },
  // Usar o assistente — o ícone da topbar, em qualquer tela. A rotina fica
  // vinculada ao Dashboard Comercial porque não é administração; somente
  // `agente-config` fica no módulo Administração.
  {
    codigo: 'agente',
    nome: 'Agente IA (usar)',
    menuId: 'seed-menu-dashboard-comercial',
  },
  // Aba "Grupo Econômico" da tela de Empresas. O grupo é criado em Plataforma >
  // Grupos econômicos; ali o administrador de uma empresa do grupo edita a
  // descrição e as empresas (docs/planos/2026-09-30-grupo-economico.md).
  {
    codigo: 'grupo-economico',
    nome: 'Grupo Econômico',
    menuId: 'seed-menu-empresas',
  },
  // Base de demonstração: popular uma empresa com dado fictício de oito meses,
  // e limpar o dado de negócio dela. Aparece como ação no **detalhe da
  // empresa**, em Empresas — daí ficar pendurada naquele menu e não ter tela
  // própria.
  //
  // Rotina separada de `empresas` de propósito: editar o cadastro da empresa e
  // apagar o movimento dela são estragos de ordem completamente diferente, e
  // quem monta um perfil precisa poder dar um sem dar o outro.
  //
  // As ações, para o RBAC:
  //   visualizar → ver o bloco no detalhe da empresa
  //   cadastrar  → popular/remover o conjunto DEMO- (reversível: roda de novo)
  //   excluir    → APAGAR o dado de negócio da empresa (irreversível)
  {
    codigo: 'demo-dados',
    nome: 'Base de Demonstração',
    menuId: 'seed-menu-empresas',
  },
];

/** As nove ações do RBAC, na ordem em que a tela de Perfis as mostra. */
export const ACOES = [
  'visualizar',
  'cadastrar',
  'editar',
  'excluir',
  'importar',
  'exportar',
  'aprovar',
  'cancelar',
  'bloquear',
] as const;

export type Acao = (typeof ACOES)[number];

/**
 * Permissões com que cada perfil **nasce**.
 *
 * Valem na criação dos perfis (seed). Conceder algo a uma base que já existe é
 * trabalho de uma migration escrita para aquela decisão — ver o cabeçalho.
 */
// Perfil Vendedor: acesso à própria carteira de clientes (visualizar/cadastrar/
// editar) e consulta às demais telas comerciais. titulos-receber e notas-saida
// só têm rota de visualização na API (mirror read-only do ERP legado), então
// não faz sentido conceder outras ações a elas.
export const VENDEDOR_PERMISSOES: Record<string, Acao[]> = {
  clientes: ['visualizar', 'cadastrar', 'editar'],
  'posicao-cliente': ['visualizar'],
  // Lista de chance de compra, risco e comodato da própria carteira (03/12/2026).
  'oportunidades-carteira': ['visualizar'],
  'titulos-receber': ['visualizar'],
  'notas-saida': ['visualizar'],
  produtos: ['visualizar'],
  'tabelas-preco': ['visualizar'],
  // Seletor de condição de pagamento no orçamento (GET /condicoes-pagamento
  // exige `visualizar`); faltava aqui e o seletor ficava vazio para
  // Vendedor/Supervisor/Gerente (bug reportado pelo usuário, 19/11/2026).
  'condicoes-pagamento': ['visualizar'],
  objetivos: ['visualizar'],
  'dashboard-comercial': ['visualizar'],
  // CRM: o vendedor administra o próprio funil/agenda, mas não exclui
  // registros (mesmo critério de clientes — só Admin/Diretor excluem).
  oportunidades: ['visualizar', 'cadastrar', 'editar'],
  atividades: ['visualizar', 'cadastrar', 'editar'],
  orcamentos: ['visualizar', 'cadastrar', 'editar'],
  // Agenda é só uma visão em calendário das próprias atividades — não tem
  // rotas/CRUD dela mesma, então só precisa de 'visualizar' (o cadastro/edição
  // passa pela permissão de 'atividades' de qualquer forma).
  agenda: ['visualizar'],
  // Atendimento por WhatsApp, as **próprias** conversas. Ler a conversa de
  // outro vendedor é a rotina `whatsapp-equipe`, que não está aqui de
  // propósito — ver SUPERVISAO_PERMISSOES.
  'whatsapp-conversas': ['visualizar', 'cadastrar', 'editar'],
  // A linha do tempo do próprio atendimento. Só 'visualizar' porque não há o
  // que cadastrar: a tela lê as Atividades que os outros módulos gravam.
  'meus-atendimentos': ['visualizar'],
  // O vendedor vê os leads que lhe foram entregues e os trabalha: assume,
  // completa dados (CNPJ, endereço), descarta. Distribuir é da supervisão — a
  // API recusa para quem não tem equipe (LeadsService, decisão de 21/11/2026).
  // Espelha a migration 20261121150000_mapa_leads.
  leads: ['visualizar', 'editar'],
  'mapa-leads': ['visualizar'],
  // Assistente de IA. `agente` é obrigatória: sem ela o ícone do assistente não
  // aparece para ninguém. As três seguintes não são detalhe — o catálogo de
  // ferramentas enviado ao modelo é filtrado pela permissão do usuário
  // (`AgenteToolsService.disponiveisPara`), então sem elas o agente responde
  // mas não enxerga histórico de vendas nem sugestão de compra, que são
  // justamente as perguntas do vendedor. `agente-config` fica de fora: é a
  // tela que guarda a chave da API, e é do Administrador.
  //
  // Isto espelha a migration 20260825010000_perm_agente_equipe_comercial. As
  // duas precisam andar juntas: o seed apaga todas as permissões e as recria,
  // então o que estiver só na migration desaparece na primeira base nova.
  agente: ['visualizar'],
  // 'cadastrar' é recalcular a sugestão (linha ou lote) — o escopo de quem
  // pode ser recalculado continua sendo a carteira do vendedor, resolvido no
  // service (resolverEscopoVendedores), não pela permissão em si.
  'sugestao-compra': ['visualizar', 'cadastrar'],
  'consulta-vendas-cliente': ['visualizar'],
  'consulta-vendas-produto': ['visualizar'],
  'consulta-vendas-categoria': ['visualizar'],
  'consulta-vendas-cnae': ['visualizar'],
  // Mapa da própria carteira (20/11/2026). Espelha a migration
  // 20261120170000_perm_mapas.
  'mapa-clientes': ['visualizar'],
  // Evolução de Vendas (20/11/2026), na carteira de cada um. Espelha a
  // migration 20261120200000_evolucao_vendas.
  'evolucao-vendas': ['visualizar'],
};

/**
 * O que Supervisor e Gerente têm **além** do Vendedor.
 *
 * Hoje é só a leitura do atendimento da equipe. Ler a conversa de outro
 * vendedor é uma concessão consciente — e é leitura pura: gerente e supervisor
 * acompanham para monitorar, sem responder, reagir, agendar, vincular contato
 * a cliente ou sequer marcar como lida (marcar lida zeraria o contador do
 * vendedor e mandaria o visto azul ao cliente pelo aparelho dele). Por isso só
 * `visualizar`: as demais ações a API recusa de qualquer forma.
 *
 * O perfil Vendedor não recebe — é o atendimento dos colegas. O Diretor
 * também não: sem cadastro de vendedor, `resolverEscopoVendedores` devolve
 * "sem restrição", e a permissão abriria a empresa inteira em vez de uma equipe.
 */
export const SUPERVISAO_PERMISSOES: Record<string, Acao[]> = {
  ...VENDEDOR_PERMISSOES,
  // Autorizar e recusar a liberação de desconto: o pedido vai ao superior
  // direto, que precisa poder decidir (decisão do usuário, 2026-11-16).
  // Espelha a migration 20261116120000_perm_supervisao_aprovar_orcamentos.
  orcamentos: ['visualizar', 'cadastrar', 'editar', 'aprovar'],
  'whatsapp-equipe': ['visualizar'],
  'whatsapp-recados': ['visualizar', 'cadastrar'],
  'whatsapp-historico': ['visualizar'],
  // Acompanhamento da equipe (Supervisor e Gerente; o Diretor recebe por não
  // ser Administração). Espelha a migration 20261027140000_acompanhamento_equipe.
  'acompanhamento-equipe': ['visualizar'],
  // Mapa da equipe e rotas de visita (20/11/2026). Espelha a migration
  // 20261120170000_perm_mapas.
  'mapa-rotas': ['visualizar', 'cadastrar', 'editar'],
  // `importar` = "Atualizar pela Receita" em lote, sem a aprovação de cadastro
  // (decisão do usuário, 2026-11-20). Espelha a migration
  // 20261120190000_perm_clientes_importar_supervisao.
  clientes: ['visualizar', 'cadastrar', 'editar', 'importar'],
  // Distribuir, descartar e anotar o lead.
  leads: ['visualizar', 'editar'],
  // Coletar leads na base da Receita (20/11/2026). Espelha a migration
  // 20261120230000_prospeccao_leads.
  'prospeccao-leads': ['visualizar', 'cadastrar'],
  // Relatórios gerenciais de leads: supervisão, nunca o vendedor (03/12/2026).
  // Espelha a migration 20261203230000_leads_relatorios.
  'leads-relatorios': ['visualizar'],
  // Cadastro de equipamentos de comodato (decisão do usuário, 2026-10-07):
  // Gerente e Supervisor mantêm, o Vendedor não. `importar` é o "popular pelas
  // notas". Espelha a migration 20261007033504_equipamentos_comodato.
  'equipamentos-comodato': [
    'visualizar',
    'cadastrar',
    'editar',
    'excluir',
    'importar',
  ],
  // Cadastro de concorrentes (2026-12-09): mesmo critério de Equipamentos de
  // Comodato. Espelha a migration 20261209120000_concorrentes.
  concorrentes: ['visualizar', 'cadastrar', 'editar', 'excluir'],
};

/**
 * Administrativo: retaguarda comercial — cadastros, financeiro e consultas
 * gerenciais — sem ser vendedor e sem administrar o sistema.
 *
 * Não estende VENDEDOR_PERMISSOES: o Administrativo não tem carteira própria
 * (não recebe cadastro de Vendedor — ver resolverEscopoVendedores, que por
 * isso mesmo devolve "sem restrição" para ele — marca `carteiraCompleta` do
 * perfil), então o funil, a agenda e o WhatsApp não fazem sentido aqui: são
 * ferramentas de quem atende cliente diretamente. A Posição de Cliente ele tem
 * inteira, de todos os clientes (decisão do usuário, 2026-12-15), com o que a
 * tela usa: orçamentos e o registro de atendimento. Liberar desconto
 * (`orcamentos.aprovar`) continua sendo só do superior do vendedor.
 *
 * `clientes.aprovar` é o que libera a fila de alterações de cadastro
 * (ClienteAlteracoesService.podeAprovar); `clientes-alteracoes.visualizar` é
 * só o que abre a tela. Sem `excluir` em nada — só Admin/Diretor excluem,
 * mesmo critério do Vendedor. Sem `estados`/`municipios`/`ceps`: o formulário
 * de cliente consulta `/ceps/consulta/:cep`, que não exige permissão.
 */
/**
 * Módulo de Relatórios: Gerente e Administrativo (e os administradores, pelo
 * isAdmin). Não entra em SUPERVISAO_PERMISSOES, que o Supervisor também usa —
 * o seed a soma só ao Gerente. Base existente: migration
 * 20261013230000_modulo_relatorios.
 */
export const RELATORIOS_PERMISSOES: Record<string, Acao[]> = {
  'relatorio-compras': ['visualizar', 'exportar'],
  'relatorio-vendas': ['visualizar', 'exportar'],
  'relatorio-estoque-compra': ['visualizar', 'exportar'],
};

/**
 * O módulo Administrativo inteiro: administradores, Diretor, Gerente e
 * Administrativo (decisão do usuário, 2026-12-15). Supervisor e Vendedor não.
 * Base existente: migrations 20261215233000_modulo_administrativo e
 * 20261215235000_perm_modulo_administrativo_gerente.
 */
export const MODULO_ADMINISTRATIVO_PERMISSOES: Record<string, Acao[]> = {
  'dashboard-documentos': ['visualizar'],
  'dashboard-fretes': ['visualizar'],
  'clientes-alteracoes': ['visualizar'],
  'central-notas': ['visualizar', 'cadastrar', 'editar'],
  // Espelhos read-only do ERP: só têm rota de visualização na API (mesmo
  // motivo do titulos-receber/notas-saida em VENDEDOR_PERMISSOES).
  'notas-entrada': ['visualizar'],
  'pedidos-compra': ['visualizar'],
  fornecedores: ['visualizar'],
  transportadoras: ['visualizar', 'editar'],
  entregas: ['visualizar'],
  fretes: ['visualizar'],
  'amarracoes-produto': ['visualizar', 'cadastrar', 'editar', 'excluir'],
  aniversariantes: ['visualizar', 'cadastrar', 'editar', 'excluir', 'importar'],
  tes: ['visualizar'],
  naturezas: ['visualizar'],
  'centros-custo': ['visualizar'],
};

export const ADMINISTRATIVO_PERMISSOES: Record<string, Acao[]> = {
  ...RELATORIOS_PERMISSOES,
  ...MODULO_ADMINISTRATIVO_PERMISSOES,
  clientes: ['visualizar', 'cadastrar', 'editar', 'aprovar'],
  // Posição de Cliente completa (2026-12-15). Espelha a migration
  // 20261215120000_perm_administrativo_posicao_cliente.
  'posicao-cliente': ['visualizar'],
  orcamentos: ['visualizar', 'cadastrar', 'editar'],
  atividades: ['visualizar', 'cadastrar'],
  produtos: ['visualizar', 'cadastrar', 'editar'],
  'tabelas-preco': ['visualizar', 'cadastrar', 'editar'],
  'condicoes-pagamento': ['visualizar', 'cadastrar', 'editar'],
  categorias: ['visualizar', 'cadastrar', 'editar'],
  armazens: ['visualizar', 'cadastrar', 'editar'],
  'regras-desconto': ['visualizar', 'cadastrar', 'editar'],
  'notas-saida': ['visualizar'],
  'titulos-receber': ['visualizar'],
  'dashboard-comercial': ['visualizar'],
  'consulta-vendas-cliente': ['visualizar'],
  'consulta-vendas-produto': ['visualizar'],
  'consulta-vendas-categoria': ['visualizar'],
  'consulta-vendas-cnae': ['visualizar'],
  'consulta-vendas-vendedor': ['visualizar'],
  'consulta-evolucao': ['visualizar'],
  // Sem cadastro de Vendedor, o escopo do Administrativo já é "sem
  // restrição" (ver resolverEscopoVendedores) — 'cadastrar' aqui alcança a
  // empresa inteira pelo mesmo motivo que 'visualizar' já alcançava.
  'sugestao-compra': ['visualizar', 'cadastrar'],
};

/**
 * Gerente: o do Supervisor, mais os Relatórios, o módulo Administrativo e a
 * aprovação do cadastro de cliente, na carteira que ele alcança. Com
 * `clientes.aprovar` a edição dele grava sem passar pela fila, e fica
 * registrada campo a campo em ClienteAlteracao/ClienteHistorico (decisão do
 * usuário, 2026-12-15). Base existente: migration
 * 20261215237000_perm_gerente_aprovar_clientes.
 */
export const GERENTE_PERMISSOES: Record<string, Acao[]> = {
  ...SUPERVISAO_PERMISSOES,
  ...RELATORIOS_PERMISSOES,
  ...MODULO_ADMINISTRATIVO_PERMISSOES,
  clientes: [...SUPERVISAO_PERMISSOES.clientes, 'aprovar'],
};

/**
 * Aplica a estrutura — módulos, menus e rotinas — sem apagar nada.
 *
 * Idempotente: roda quantas vezes precisar. Só cria o que falta e atualiza
 * nome/rota/ícone/ordem do menu, que são texto do produto. **Não** toca em
 * `perfil_permissoes`, porque permissão concedida é configuração do cliente
 * (ver o cabeçalho deste arquivo).
 *
 * Item que sai do catálogo **não** é removido daqui: apagar menu ou rotina
 * derruba permissões junto e é decisão de uma migration escrita para isso, com
 * o nome de quem decidiu — como a `20260826010000_rotinas_admin_enxutas`.
 */
export async function sincronizarEstrutura(prisma: PrismaClient) {
  const criados = { modulos: 0, menus: 0, rotinas: 0 };

  for (const m of MODULOS) {
    const antes = await prisma.modulo.findUnique({ where: { id: m.id } });
    await prisma.modulo.upsert({
      where: { id: m.id },
      create: m,
      update: {
        nome: m.nome,
        icone: m.icone,
        ordem: m.ordem,
        // Como nos menus: o catálogo é a fonte da marcação de celular.
        disponivelTelaPequena: m.disponivelTelaPequena ?? true,
      },
    });
    if (!antes) criados.modulos += 1;
  }

  // Antes dos menus: `menuPaiId` é chave estrangeira.
  const grupos = new Set(MENU_GRUPOS.map((g) => g.id));
  for (const g of MENU_GRUPOS) {
    const antes = await prisma.menu.findUnique({ where: { id: g.id } });
    const dados = {
      moduloId: g.moduloId,
      menuPaiId: null,
      nome: g.nome,
      rota: null,
      icone: g.icone,
      ordem: MENUS.findIndex((m) => m.grupoId === g.id) + 1,
    };
    await prisma.menu.upsert({
      where: { id: g.id },
      create: { id: g.id, ...dados },
      update: dados,
    });
    if (!antes) criados.menus += 1;
  }

  // A ordem do menu é a posição na lista: mover um item aqui move na tela.
  for (const [i, m] of MENUS.entries()) {
    const antes = await prisma.menu.findUnique({ where: { id: m.id } });
    // Sem grupo no catálogo, fica onde a tela de Estrutura o colocou — menos se
    // mudou de módulo ou saiu de um grupo do catálogo: aí volta à raiz.
    const paiDaTela =
      antes?.menuPaiId &&
      antes.moduloId === m.moduloId &&
      !grupos.has(antes.menuPaiId)
        ? antes.menuPaiId
        : null;
    const dados = {
      moduloId: m.moduloId,
      menuPaiId: m.grupoId ?? paiDaTela,
      nome: m.nome,
      rota: m.rota,
      icone: m.icone,
      ordem: i + 1,
      disponivelTelaPequena: m.disponivelTelaPequena ?? true,
    };
    await prisma.menu.upsert({
      where: { id: m.id },
      create: { id: m.id, ...dados },
      update: dados,
    });
    if (!antes) criados.menus += 1;

    const rotina = await prisma.rotina.findUnique({
      where: { codigo: m.codigo },
    });
    await prisma.rotina.upsert({
      where: { codigo: m.codigo },
      create: {
        id: `seed-rotina-${m.codigo}`,
        menuId: m.id,
        nome: m.nome,
        codigo: m.codigo,
      },
      update: {},
    });
    if (!rotina) criados.rotinas += 1;
  }

  for (const r of ROTINAS_SEM_TELA) {
    const antes = await prisma.rotina.findUnique({
      where: { codigo: r.codigo },
    });
    await prisma.rotina.upsert({
      where: { codigo: r.codigo },
      create: {
        id: `seed-rotina-${r.codigo}`,
        menuId: r.menuId,
        nome: r.nome,
        codigo: r.codigo,
      },
      update: {},
    });
    if (!antes) criados.rotinas += 1;
  }

  return criados;
}

/**
 * A única permissão que o sincronizador **retira**, e é por segurança.
 *
 * O Diretor tem acesso irrestrito ao dado comercial e nenhum à administração do
 * sistema. Como a regra se deduz do módulo, uma rotina de Administração criada
 * depois nunca mais nasce liberada para ele — mas as que já escaparam antes de a
 * regra existir continuariam gravadas. Isto as retira, e é seguro repetir.
 *
 * `whatsapp-equipe` sai apesar de ser menu comercial, porque sem cadastro de
 * vendedor `resolverEscopoVendedores` devolve "sem restrição": a permissão que
 * dá "a equipe" a um supervisor daria a **empresa inteira** ao Diretor.
 */
export const ROTINAS_FORA_DO_DIRETOR = new Set(['whatsapp-equipe']);

export async function corrigirPermissoesDoDiretor(prisma: PrismaClient) {
  // Todos: o da plataforma e as cópias que cada grupo econômico recebeu dele
  // (migration 20260930200000_perfil_por_grupo).
  const diretores = await prisma.perfil.findMany({
    where: { tipo: 'diretor', deletedAt: null },
    select: { id: true },
  });
  if (diretores.length === 0) return 0;

  const proibidas = await prisma.rotina.findMany({
    where: {
      deletedAt: null,
      OR: [
        { menu: { moduloId: MODULO.administracao } },
        { codigo: { in: [...ROTINAS_FORA_DO_DIRETOR] } },
      ],
    },
    select: { id: true, codigo: true },
  });

  const alvo = proibidas.map((r) => r.id);
  if (alvo.length === 0) return 0;

  const { count } = await prisma.perfilPermissao.deleteMany({
    where: {
      perfilId: { in: diretores.map((d) => d.id) },
      rotinaId: { in: alvo },
    },
  });
  return count;
}
