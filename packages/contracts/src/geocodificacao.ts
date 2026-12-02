import { z } from "zod";

/**
 * Coordenadas do cliente pela Geocoding API do Google ou pelo Nominatim
 * (OpenStreetMap), o que estiver configurado em GEO_PROVEDOR
 * (docs/planos/geocodificacao-clientes.md; Nominatim: decisão de 20/11/2026). A configuração são os parâmetros
 * GEO_* da empresa, editados juntos pela tela Administração > Geolocalização,
 * como os do SMS.
 */
export const GEOCODIFICACAO_PROVEDORES = ["google", "nominatim"] as const;
export type GeocodificacaoProvedor = (typeof GEOCODIFICACAO_PROVEDORES)[number];

export const GEOCODIFICACAO_PROVEDOR_ROTULO: Record<GeocodificacaoProvedor, string> = {
  google: "Google (Geocoding API)",
  nominatim: "OpenStreetMap (Nominatim)",
};

export const GEO_NOMINATIM_URL_PADRAO = "https://nominatim.openstreetmap.org/search";

/**
 * Motor de cálculo das rotas (GEO_ROTAS_MOTOR, 30/11/2026,
 * docs/planos/2026-11-30-rotas-osrm-waze.md). O Waze não tem API pública de
 * cálculo: entra só como navegação (GEO_NAVEGAR_WAZE).
 */
export const ROTAS_MOTORES = ["google", "osrm"] as const;
export type RotasMotor = (typeof ROTAS_MOTORES)[number];

export const ROTAS_MOTOR_ROTULO: Record<RotasMotor, string> = {
  google: "Google (Routes API, pago, com trânsito)",
  osrm: "OpenStreetMap (OSRM, gratuito, sem trânsito)",
};

/** Servidor de demonstração do projeto OSRM — uso eventual, sem garantia. */
/** Aviso quando a rotina de rota roda sem motor pronto. */
export const ROTAS_NAO_CONFIGURADA =
  "Integração de rotas não configurada (Administração > Geolocalização > Rotas).";

export const GEO_OSRM_URL_PADRAO = "https://router.project-osrm.org";

/**
 * Endereço de serviço externo que o servidor chama (SEC-20): só https e só
 * host público. Recusa nome sem ponto (nome de container: `minio`, `postgres`),
 * `localhost`, `.local`/`.internal`, IP de rede privada/reservada e IPv6
 * literal — senão um administrador de empresa faria a API sondar a rede
 * interna da plataforma. A API confere de novo na hora da chamada, com o IP
 * resolvido (`garantirUrlPublica`).
 */
export function urlHttpsPublica(endereco: string): boolean {
  const m = /^https:\/\/([a-z0-9.-]+)(:\d{1,5})?(\/[^\s]*)?$/i.exec(endereco.trim());
  if (!m) return false;
  const host = m[1].toLowerCase().replace(/\.$/, "");
  if (!host.includes(".")) return false;
  if (/(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) return false;
  if (/^[0-9.]+$/.test(host)) return !ipv4Reservado(host);
  return true;
}

/** IPv4 de rede privada, loopback, link-local, CGNAT ou reservado. */
export function ipv4Reservado(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

const MENSAGEM_URL_PUBLICA = "Informe um endereço https público (rede interna não é aceita)";

/**
 * Quem calculou a rota. Não existe rota em linha reta (30/11/2026): sem o
 * caminho pelas ruas não há rota — o motor fora do ar vira erro na tela.
 */
export type RotaCalculadaPor = "google" | "osrm";

export const ROTA_CALCULADA_POR_ROTULO: Record<RotaCalculadaPor, string> = {
  google: "pelas ruas (Google)",
  osrm: "pelas ruas (OpenStreetMap)",
};

export const geocodificacaoConfiguracaoUpdateSchema = z.object({
  ativo: z.boolean().describe("GEO_ATIVO — habilita a busca de coordenadas"),
  provedor: z
    .enum(GEOCODIFICACAO_PROVEDORES)
    .default("google")
    .describe("GEO_PROVEDOR — google (pago, precisa de chave) ou nominatim (gratuito)"),
  nominatimUrl: z
    .string()
    .trim()
    .url("Informe uma URL válida")
    .max(300)
    .refine(urlHttpsPublica, MENSAGEM_URL_PUBLICA)
    .default(GEO_NOMINATIM_URL_PADRAO)
    .describe("GEO_NOMINATIM_URL — endereço do serviço Nominatim"),
  url: z
    .string()
    .trim()
    .url("Informe uma URL válida")
    .max(300)
    .refine(urlHttpsPublica, MENSAGEM_URL_PUBLICA)
    .describe("GEO_URL — endereço da Geocoding API"),
  chave: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("GEO_CHAVE — só quando for trocar; vazio mantém a atual"),
  aoSalvar: z
    .boolean()
    .describe("GEO_AO_SALVAR — busca ao salvar o cliente"),
  rotasLigadas: z
    .boolean()
    .default(true)
    .describe("GEO_ROTAS_LIGADAS — desligado, nenhuma ferramenta de rota aparece no sistema"),
  rotasMotor: z
    .enum(ROTAS_MOTORES)
    .nullable()
    .default(null)
    .describe("GEO_ROTAS_MOTOR — quem calcula as rotas: google (pago, usa GEO_CHAVE) ou osrm (gratuito); vazio = integração não configurada"),
  osrmUrl: z
    .string()
    .trim()
    .url("Informe uma URL válida")
    .max(300)
    .refine(urlHttpsPublica, MENSAGEM_URL_PUBLICA)
    .default(GEO_OSRM_URL_PADRAO)
    .describe("GEO_OSRM_URL — endereço do servidor OSRM"),
  navegarGoogle: z
    .boolean()
    .default(true)
    .describe("GEO_NAVEGAR_GOOGLE — mostra o Abrir no Google Maps nas rotas"),
  navegarWaze: z
    .boolean()
    .default(false)
    .describe("GEO_NAVEGAR_WAZE — mostra o Abrir no Waze nas rotas"),
  loteLimite: z.coerce
    .number()
    .int()
    .min(1, "No mínimo 1")
    .max(5000, "No máximo 5.000 por execução")
    .describe("GEO_LOTE_LIMITE — clientes por execução do lote"),
});
export type GeocodificacaoConfiguracaoUpdate = z.infer<
  typeof geocodificacaoConfiguracaoUpdateSchema
>;

export type GeocodificacaoConfiguracao = Omit<GeocodificacaoConfiguracaoUpdate, "chave"> & {
  chavePreenchida: boolean;
  /** Ativo e pronto para consultar (Google exige a chave; Nominatim, não). */
  habilitado: boolean;
  /** Clientes ativos sem coordenadas e com endereço, ainda não consultados. */
  pendentes: number;
  /** Clientes ativos sem coordenadas que o Google já consultou sem achar. */
  naoEncontrados: number;
  /** Leads abertos (novo/em atendimento) com endereço, sem coordenadas, não consultados. */
  leadsPendentes: number;
  leadsNaoEncontrados: number;
};

export const geocodificacaoTesteSchema = z.object({
  endereco: z.string().trim().min(5, "Informe um endereço").max(300),
});
export type GeocodificacaoTeste = z.infer<typeof geocodificacaoTesteSchema>;

export type GeocodificacaoTesteResultado = {
  encontrado: boolean;
  latitude: number | null;
  longitude: number | null;
  /** Endereço como o Google entendeu. */
  enderecoFormatado: string | null;
  /** ROOFTOP, RANGE_INTERPOLATED, GEOMETRIC_CENTER ou APPROXIMATE. */
  precisao: string | null;
};

export const geocodificacaoLoteSchema = z.object({
  /** Consulta de novo quem o Google já não achou. */
  incluirNaoEncontrados: z.boolean().default(false),
});
export type GeocodificacaoLoteBody = z.infer<typeof geocodificacaoLoteSchema>;

export type GeocodificacaoLoteSituacao = {
  rodando: boolean;
  iniciadoEm: string | null;
  concluidoEm: string | null;
  total: number;
  processados: number;
  encontrados: number;
  naoEncontrados: number;
  /** Clientes em que a consulta ou a gravação falhou. */
  erros: number;
  /** Motivo de o lote ter parado antes do fim (chave recusada, cota). */
  erro: string | null;
};

/**
 * Busca de coordenada por um endereço em campos (aba Mapa do cliente, local
 * da empresa): consulta o serviço configurado e devolve sem gravar — quem
 * pediu confere o pin e grava.
 */
export const geocodificacaoBuscarSchema = z.object({
  endereco: z.string().trim().min(1, "Informe a rua").max(200),
  bairro: z.string().trim().max(100).nullish(),
  municipio: z.string().trim().min(1, "Informe a cidade").max(100),
  uf: z.string().trim().length(2, "Informe a UF"),
  cep: z.string().trim().max(10).nullish(),
});
export type GeocodificacaoBuscar = z.infer<typeof geocodificacaoBuscarSchema>;

export const coordenadasSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
});
export type Coordenadas = z.infer<typeof coordenadasSchema>;

/** "Calcular rota" da aba Mapa do cliente: de um ponto (empresa ou eu) até o cliente. */
export const geocodificacaoRotaSchema = z.object({
  origem: coordenadasSchema,
  destino: coordenadasSchema,
});
export type GeocodificacaoRotaPedido = z.infer<typeof geocodificacaoRotaSchema>;

export type GeocodificacaoRota = {
  calculadaPor: RotaCalculadaPor;
  distanciaMetros: number;
  duracaoSegundos: number | null;
  /** Caminho pelas ruas (encoded polyline, precisão 5 — Google e OSRM). */
  polilinha: string | null;
};

/** A empresa ativa como ponto de referência nos mapas. */
export type GeocodificacaoEmpresaLocal = {
  nome: string;
  endereco: string | null;
  bairro: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Links de navegação liberados na empresa (GEO_NAVEGAR_GOOGLE / GEO_NAVEGAR_WAZE). */
  /** GEO_ROTAS_LIGADAS: falso esconde toda ferramenta de rota. */
  rotas: boolean;
  navegacao: { google: boolean; waze: boolean };
};

export const GEOCODIFICACAO_PRECISAO_ROTULO: Record<string, string> = {
  ROOFTOP: "Exata (número do imóvel)",
  RANGE_INTERPOLATED: "Aproximada no trecho da rua",
  GEOMETRIC_CENTER: "Centro da rua ou região",
  APPROXIMATE: "Aproximada (bairro/cidade) — não é gravada",
};
