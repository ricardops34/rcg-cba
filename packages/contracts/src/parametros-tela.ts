import { z } from "zod";
import { PARAMETRO_BASE_VENDEDOR } from "./consultas";
import type { ParametroEmpresa, TipoParametro } from "./parametro-empresa";
import {
  PROSPECCAO_PADRAO_MAX_CNAES,
  PROSPECCAO_PADRAO_MAX_COMBINACOES,
  PROSPECCAO_PADRAO_MAX_EMPRESAS,
  PROSPECCAO_PADRAO_PAUSA_MS,
} from "./prospeccao";
import { PARAMETRO_RELATORIO_VENDAS_QUEBRA_VENDEDOR } from "./relatorios";

/**
 * Quais parâmetros mudam o comportamento de cada tela (usuário, 16/12/2026): é
 * o que o botão "Parâmetros" da barra do topo mostra ao administrador.
 *
 * Parâmetro novo lido por uma tela entra aqui. `padrao` é o que o código usa
 * quando o parâmetro não existe, está vazio ou desativado — o teste
 * `parametros-tela.spec.ts` da API confere com as definições. As telas que já
 * são a própria configuração (E-mail, SMS, Geolocalização, Base da Receita)
 * ficam de fora; em E-mail entra só o que a aba Envios automáticos não altera.
 */
type Definicao = { nome: string; tipo: TipoParametro; padrao: string | null };

const sim = (nome: string): Definicao => ({ nome, tipo: "booleano", padrao: "true" });
const nao = (nome: string): Definicao => ({ nome, tipo: "booleano", padrao: "false" });
const numero = (nome: string, padrao: number): Definicao => ({ nome, tipo: "numero", padrao: String(padrao) });
const texto = (nome: string, padrao: string | null = null): Definicao => ({ nome, tipo: "texto", padrao });

export const PARAMETROS_CATALOGO = {
  ARMAZEM_PADRAO: texto("Armazém usado quando o ERP não informa"),
  BOLETO_PRAZO_MAXIMO_REEMISSAO: numero("Dias de atraso em que ainda se reemite o boleto", 60),
  CLIENTE_CAMPOS_OBRIGATORIOS_ERP: texto(
    "Campos do cliente exigidos para enviar o orçamento ao ERP",
    "razaoSocial,nomeFantasia,cnpjCpf,endereco,municipio,uf",
  ),
  COMISSAO_OCULTA_PARA_TODOS: nao("Esconder a comissão de todos os perfis"),
  [PARAMETRO_BASE_VENDEDOR]: texto("Vendedor considerado: nota (quem vendeu) ou cliente (carteira)", "nota"),
  DASHBOARD_GERENCIAL_HIERARQUIA: sim("Agrupar pela hierarquia comercial"),
  DESCONTO_ACIMA_LIMITE_BLOQUEIA: nao("Recusar orçamento com desconto acima do limite (desligado só avisa)"),
  EMAIL_ATIVO: sim("Envio de e-mail"),
  EMAIL_ABERTURA_CLIENTE: nao("Registrar a abertura dos e-mails ao cliente"),
  EMAIL_BOLETO: sim("Enviar boleto por e-mail"),
  EMAIL_COBRANCA: sim("Enviar cobrança por e-mail"),
  EMAIL_COR_CABECALHO: texto("Cor do topo dos e-mails (vazio usa a cor da empresa)"),
  EMAIL_DOCUMENTOS: sim("Enviar DANFE e XML por e-mail"),
  EMAIL_ABERTURA_EQUIPE: nao("Controle de leitura dos e-mails da equipe"),
  EMAIL_LEITURA_ATIVA: nao("Ler a caixa de envio: lidos, respondidos e devolvidos"),
  EMAIL_RECIBO_CLIENTE: nao("Pedir recibo de leitura ao cliente"),
  EMAIL_SENHA_PROVISORIA: sim("Enviar a senha provisória por e-mail"),
  ENTREGA_PROPRIA_NOMES: texto("Transportadoras que contam como entrega própria"),
  ERP_ENVIO_AUTO_CTE: nao("Enviar o CT-e ao ERP sozinho"),
  ERP_ENVIO_AUTO_DESDE: { nome: "Envio automático ao ERP: emissão a partir de", tipo: "data", padrao: null },
  ERP_ENVIO_AUTO_NFE: nao("Enviar a NF-e ao ERP sozinha"),
  GEO_AO_SALVAR: sim("Buscar as coordenadas ao salvar o cliente"),
  GEO_ATIVO: nao("Busca de coordenadas do endereço"),
  GEO_NAVEGAR_GOOGLE: sim("Mostrar Abrir no Google Maps"),
  GEO_NAVEGAR_WAZE: nao("Mostrar Abrir no Waze"),
  GEO_PROVEDOR: texto("Serviço das coordenadas: google ou nominatim", "google"),
  GEO_ROTAS_LIGADAS: sim("Ferramentas de rota"),
  GEO_ROTAS_MOTOR: texto("Serviço que calcula as rotas: google ou osrm"),
  LEAD_AVISOS_LIGADOS: sim("Avisos de leads no sino"),
  LEAD_AVISO_NAO_ASSUMIDO_HORAS: numero("Horas sem assumir o lead até avisar", 24),
  LEAD_AVISO_PARADO_DIAS: numero("Dias sem contato até avisar que o lead parou", 7),
  ORCAMENTO_ALTERA_TABELA_PRECO: nao("Vendedor pode trocar a tabela de preços"),
  ORCAMENTO_DIAS_VALIDADE: numero("Dias de validade sugeridos", 30),
  ORCAMENTO_EXIBIR_FOTOS_PRODUTOS: sim("Fotos dos produtos na proposta"),
  ORCAMENTO_LINK_URL_BASE: texto("Endereço do link enviado ao cliente"),
  PROSPECCAO_FONTE: texto("Onde buscar as empresas: publica ou propria", "publica"),
  PROSPECCAO_MAX_CNAES: numero("Máximo de atividades por coleta", PROSPECCAO_PADRAO_MAX_CNAES),
  PROSPECCAO_MAX_COMBINACOES: numero("Fonte pública: máximo de buscas por coleta", PROSPECCAO_PADRAO_MAX_COMBINACOES),
  PROSPECCAO_MAX_EMPRESAS: numero("Máximo de empresas por coleta", PROSPECCAO_PADRAO_MAX_EMPRESAS),
  PROSPECCAO_PAUSA_MS: numero("Fonte pública: pausa entre buscas, em milissegundos", PROSPECCAO_PADRAO_PAUSA_MS),
  RASTREIO_ENTREGA_ATIVO: nao("Consultar sozinho o andamento das entregas"),
  RASTREIO_ENTREGA_DIAS: numero("Dias, desde a emissão, em que a entrega é consultada", 30),
  RASTREIO_FL_CNPJ: texto("Rastreio FL / Tragetta: CNPJ de acesso"),
  RASTREIO_FL_SENHA: { nome: "Rastreio FL / Tragetta: senha", tipo: "senha", padrao: null },
  RASTREIO_SSW_CNPJ: texto("Rastreio SSW: CNPJ de acesso (vazio = o da empresa)"),
  RASTREIO_SSW_SENHA: { nome: "Rastreio SSW: senha", tipo: "senha", padrao: null },
  FRETE_EMAIL_ATIVO: nao("Ler a caixa das faturas das transportadoras e anexar o canhoto"),
  FRETE_EMAIL_HOST: texto("Caixa das faturas: servidor de leitura (IMAP)"),
  FRETE_EMAIL_PORTA: numero("Caixa das faturas: porta", 993),
  FRETE_EMAIL_USUARIO: texto("Caixa das faturas: usuário (e-mail)"),
  FRETE_EMAIL_SENHA: { nome: "Caixa das faturas: senha", tipo: "senha", padrao: null },
  [PARAMETRO_RELATORIO_VENDAS_QUEBRA_VENDEDOR]: sim("Agrupar as vendas por vendedor, com subtotal"),
  RESUMO_COBERTURA_DIAS: numero("Dias sem compra para o cliente contar como não atendido", 30),
  SEFAZ_DFE_AMBIENTE: texto("Busca na SEFAZ: producao ou homologacao (vazio desliga)"),
  SEFAZ_DFE_DATA_INICIAL: { nome: "Busca na SEFAZ: emissão a partir de", tipo: "data", padrao: null },
  RESUMO_HISTORICO_MESES: numero("Meses de histórico de envios guardados (1 a 60)", 6),
  SEFAZ_DFE_NFSE: nao("Buscar NFS-e no portal nacional"),
  SENHA_DIAS_PARA_EXPIRAR: numero("Dias até a senha expirar (0 não expira)", 0),
  SENHA_EXIGIR_ESPECIAL: nao("Senha: exigir caractere especial"),
  SENHA_EXIGIR_MAIUSCULA: sim("Senha: exigir letra maiúscula"),
  SENHA_EXIGIR_MINUSCULA: nao("Senha: exigir letra minúscula"),
  SENHA_EXIGIR_NUMERO: sim("Senha: exigir número"),
  SENHA_HISTORICO_QUANTIDADE: numero("Senhas anteriores que não se repetem (0 não confere)", 0),
  SENHA_MINUTOS_BLOQUEIO: numero("Minutos de bloqueio da conta", 15),
  SENHA_TAMANHO_MAXIMO: numero("Senha: máximo de caracteres (0 sem limite)", 0),
  SENHA_TAMANHO_MINIMO: numero("Senha: mínimo de caracteres", 8),
  SENHA_TENTATIVAS_ANTES_BLOQUEIO: numero("Tentativas sem sucesso até bloquear a conta", 5),
  SESSAO_HORAS_CELULAR: numero("Celular: horas desde o login até desconectar (0 não desconecta)", 0),
  SESSAO_HORAS_COMPUTADOR: numero("Computador: horas desde o login até desconectar (0 não desconecta)", 12),
  SMS_ATIVO: nao("Envio de SMS"),
  SMS_AVISO_DIAS_ANTES: numero("Aviso por SMS: dias antes do vencimento", 2),
  SMS_AVISO_DIAS_DEPOIS: numero("Aviso por SMS: dias depois do vencimento", 3),
  SMS_AVISO_VENCIMENTO_ATIVO: nao("Aviso automático de vencimento por SMS"),
  SMS_BOLETO: sim("Enviar boleto por SMS"),
  SMS_COBRANCA: sim("Enviar cobrança por SMS"),
  SMS_MENSAGEM_LIVRE: sim("Enviar mensagem livre por SMS"),
  SMS_SENHA_PROVISORIA: sim("Enviar a senha provisória por SMS"),
  SUGESTAO_COMPRA_MESES: numero("Meses de histórico considerados", 12),
  VENDAS_SERIES_NOTA: texto("Séries de nota que contam como venda (vazio, todas)"),
} satisfies Record<string, Definicao>;
export type ChaveParametroTela = keyof typeof PARAMETROS_CATALOGO;

const EMAIL_DOCUMENTOS: ChaveParametroTela[] = ["EMAIL_ATIVO", "EMAIL_DOCUMENTOS"];
const COBRANCA: ChaveParametroTela[] = [
  "BOLETO_PRAZO_MAXIMO_REEMISSAO",
  "EMAIL_ATIVO",
  "EMAIL_BOLETO",
  "EMAIL_COBRANCA",
  "SMS_ATIVO",
  "SMS_BOLETO",
  "SMS_COBRANCA",
];
const MAPA: ChaveParametroTela[] = ["GEO_ROTAS_LIGADAS", "GEO_ROTAS_MOTOR", "GEO_NAVEGAR_GOOGLE", "GEO_NAVEGAR_WAZE"];
const COORDENADAS: ChaveParametroTela[] = ["GEO_ATIVO", "GEO_PROVEDOR"];
const RASTREIO: ChaveParametroTela[] = [
  "RASTREIO_ENTREGA_ATIVO",
  "RASTREIO_ENTREGA_DIAS",
  "RASTREIO_FL_CNPJ",
  "RASTREIO_FL_SENHA",
  "RASTREIO_SSW_CNPJ",
  "RASTREIO_SSW_SENHA",
  "FRETE_EMAIL_ATIVO",
  "FRETE_EMAIL_HOST",
  "FRETE_EMAIL_PORTA",
  "FRETE_EMAIL_USUARIO",
  "FRETE_EMAIL_SENHA",
  "ENTREGA_PROPRIA_NOMES",
];
const CONSULTA: ChaveParametroTela[] = ["VENDAS_SERIES_NOTA", PARAMETRO_BASE_VENDEDOR];
const SENHA = (Object.keys(PARAMETROS_CATALOGO) as ChaveParametroTela[]).filter((c) => c.startsWith("SENHA_"));
const LISTA_VAZIA: ChaveParametroTela[] = [];

export const PARAMETROS_POR_ROTA: Record<string, ChaveParametroTela[]> = {
  "/admin/acessos": ["SESSAO_HORAS_COMPUTADOR", "SESSAO_HORAS_CELULAR"],
  "/admin/integracao": ["ARMAZEM_PADRAO"],
  // Da aba Envios automáticos, só o que não se altera nela.
  "/admin/email": [
    "EMAIL_ATIVO",
    "EMAIL_ABERTURA_EQUIPE",
    "EMAIL_COR_CABECALHO",
    "RASTREIO_ENTREGA_DIAS",
    "RESUMO_HISTORICO_MESES",
  ],
  "/admin/usuarios": SENHA,
  "/administrativo/dashboard-fretes": RASTREIO,
  "/administrativo/entregas": RASTREIO,
  "/cadastros/central-notas": [
    "SEFAZ_DFE_AMBIENTE",
    "SEFAZ_DFE_DATA_INICIAL",
    "SEFAZ_DFE_NFSE",
    "ERP_ENVIO_AUTO_NFE",
    "ERP_ENVIO_AUTO_CTE",
    "ERP_ENVIO_AUTO_DESDE",
  ],
  "/cadastros/clientes": ["GEO_AO_SALVAR", ...COORDENADAS],
  "/cadastros/notas-entrada": RASTREIO,
  "/comercial/dashboard": ["VENDAS_SERIES_NOTA"],
  "/comercial/evolucao-vendas": CONSULTA,
  "/comercial/leads": [
    "LEAD_AVISOS_LIGADOS",
    "LEAD_AVISO_NAO_ASSUMIDO_HORAS",
    "LEAD_AVISO_PARADO_DIAS",
    ...COORDENADAS,
  ],
  "/comercial/leads/relatorios": LISTA_VAZIA,
  "/comercial/mapa": MAPA,
  "/comercial/mapa-leads": MAPA,
  "/comercial/notas-saida": [
    "COMISSAO_OCULTA_PARA_TODOS",
    ...EMAIL_DOCUMENTOS,
    "EMAIL_BOLETO",
    "BOLETO_PRAZO_MAXIMO_REEMISSAO",
    "RASTREIO_ENTREGA_ATIVO",
  ],
  "/comercial/oportunidades-carteira": ["RESUMO_COBERTURA_DIAS"],
  "/comercial/posicao-cliente": [
    ...COBRANCA,
    "EMAIL_DOCUMENTOS",
    "SMS_MENSAGEM_LIVRE",
    "EMAIL_ABERTURA_CLIENTE",
    "EMAIL_LEITURA_ATIVA",
    "EMAIL_RECIBO_CLIENTE",
    ...MAPA,
  ],
  "/comercial/prospeccao": [
    "PROSPECCAO_FONTE",
    "PROSPECCAO_MAX_CNAES",
    "PROSPECCAO_MAX_COMBINACOES",
    "PROSPECCAO_MAX_EMPRESAS",
    "PROSPECCAO_PAUSA_MS",
  ],
  "/comercial/titulos-receber": [
    ...COBRANCA,
    "SMS_AVISO_VENCIMENTO_ATIVO",
    "SMS_AVISO_DIAS_ANTES",
    "SMS_AVISO_DIAS_DEPOIS",
  ],
  "/consultas": CONSULTA,
  "/crm/orcamentos": [
    "ORCAMENTO_DIAS_VALIDADE",
    "ORCAMENTO_ALTERA_TABELA_PRECO",
    "DESCONTO_ACIMA_LIMITE_BLOQUEIA",
    "COMISSAO_OCULTA_PARA_TODOS",
    "ORCAMENTO_EXIBIR_FOTOS_PRODUTOS",
    "ORCAMENTO_LINK_URL_BASE",
    "CLIENTE_CAMPOS_OBRIGATORIOS_ERP",
    "RASTREIO_ENTREGA_ATIVO",
    "RASTREIO_ENTREGA_DIAS",
    "ENTREGA_PROPRIA_NOMES",
  ],
  "/gerencial/acompanhamento": ["VENDAS_SERIES_NOTA"],
  "/gerencial/dashboard": ["DASHBOARD_GERENCIAL_HIERARQUIA", "VENDAS_SERIES_NOTA"],
  "/gerencial/mapa": MAPA,
  "/gerencial/objetivos": ["VENDAS_SERIES_NOTA"],
  "/gerencial/sugestao-compra": ["SUGESTAO_COMPRA_MESES"],
  "/gerencial/vendedores": ["EMAIL_ATIVO", "EMAIL_SENHA_PROVISORIA", "SMS_ATIVO", "SMS_SENHA_PROVISORIA"],
  "/gerencial/vendedores/regioes": MAPA,
  "/relatorios/vendas": [PARAMETRO_RELATORIO_VENDAS_QUEBRA_VENDEDOR, "VENDAS_SERIES_NOTA"],
};

const ROTAS = Object.keys(PARAMETROS_POR_ROTA).sort((a, b) => b.length - a.length);

/** Parâmetros da tela aberta; vale também para o que está abaixo dela (`/crm/orcamentos/123`). */
export function parametrosDaRota(caminho: string): ChaveParametroTela[] {
  const rota = ROTAS.find((r) => caminho === r || caminho.startsWith(`${r}/`));
  return rota ? [...new Set(PARAMETROS_POR_ROTA[rota])] : [];
}

/** Um parâmetro como a tela o enxerga agora. */
export type SituacaoParametro = {
  chave: ChaveParametroTela;
  nome: string;
  tipo: TipoParametro;
  /** O valor em vigor: o da empresa ou, na falta dele, o padrão. Nunca a senha. */
  valor: string | null;
  preenchido: boolean;
  /** Não há valor da empresa em vigor (ausente, vazio ou desativado). */
  usaPadrao: boolean;
};

export function situacaoDosParametros(
  chaves: ChaveParametroTela[],
  gravados: Pick<ParametroEmpresa, "parametro" | "conteudo" | "preenchido" | "ativo">[],
): SituacaoParametro[] {
  return chaves.map((chave) => {
    const { nome, tipo, padrao } = PARAMETROS_CATALOGO[chave] as Definicao;
    const p = gravados.find((g) => g.parametro === chave);
    const vale = !!p && p.ativo && p.preenchido;
    return {
      chave,
      nome,
      tipo,
      valor: tipo === "senha" ? null : vale ? p.conteudo : padrao,
      preenchido: vale,
      usaPadrao: !vale,
    };
  });
}

/** Query de GET /parametros/da-tela. */
export const parametrosDaTelaQuerySchema = z.object({
  rota: z.string().trim().min(1).max(300).describe("Caminho da tela (ex.: /crm/orcamentos)"),
});
export type ParametrosDaTelaQuery = z.infer<typeof parametrosDaTelaQuerySchema>;
