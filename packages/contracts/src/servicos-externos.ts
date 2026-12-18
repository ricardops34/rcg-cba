import { z } from "zod";
import { urlHttpsPublica } from "./geocodificacao";

// Plataforma > Endereços dos serviços
// (docs/planos/2026-12-17-enderecos-dos-servicos.md): de onde vêm os documentos
// fiscais e o andamento das entregas. Um cadastro só para a instalação.

/** Como achar o endereço na página oficial de quem mantém o serviço. */
export type FonteEndereco =
  /** Portal da NF-e/CT-e: a linha do serviço na tabela do Ambiente Nacional. */
  | { tipo: "portal"; pagina: string; servico: string }
  /** Página de documentação com o endereço logo abaixo de "Endpoint". */
  | { tipo: "endpoint"; pagina: string }
  /** WSDL: o endereço que o próprio serviço informa. */
  | { tipo: "wsdl"; pagina: string }
  /** Lista de APIs da NFS-e: a pasta da documentação é a da API. */
  | { tipo: "nfse"; pagina: string; restrita: boolean };

export type ServicoExterno = {
  grupo: "NF-e" | "CT-e" | "NFS-e" | "Transportadoras";
  nome: string;
  /** Usado enquanto não houver outro gravado. */
  padrao: string;
  /**
   * O endereço tem de terminar aqui, na troca automática e na manual: é para
   * ele que vão o certificado da empresa ou a senha da transportadora.
   */
  dominio: string;
  fonte: FonteEndereco;
};

const PORTAL_NFE = "https://www.nfe.fazenda.gov.br/portal/webServices.aspx?tipoConteudo=OUC/YVNWZfo=";
const PORTAL_NFE_HOM = "https://hom.nfe.fazenda.gov.br/portal/webServices.aspx?tipoConteudo=OUC/YVNWZfo=";
const PORTAL_CTE = "https://www.cte.fazenda.gov.br/portal/webServices.aspx?tipoConteudo=wpdBtfbTMrw=";
const PORTAL_CTE_HOM = "https://hom.cte.fazenda.gov.br/portal/webServices.aspx?tipoConteudo=wpdBtfbTMrw=";
const PORTAL_NFSE =
  "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao";

const servico = (s: ServicoExterno) => s;
const ssw = (nome: string, caminho: string, fonte: FonteEndereco) =>
  servico({
    grupo: "Transportadoras",
    nome: `SSW: ${nome}`,
    padrao: `https://ssw.inf.br/${caminho}`,
    dominio: "ssw.inf.br",
    fonte,
  });
const ajudaSsw = (pagina: string): FonteEndereco => ({
  tipo: "endpoint",
  pagina: `https://ssw.inf.br/ajuda/${pagina}.html`,
});

export const SERVICOS_EXTERNOS = {
  NFE_DISTRIBUICAO_PRODUCAO: servico({
    grupo: "NF-e",
    nome: "Busca de notas recebidas",
    padrao: "https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx",
    dominio: "fazenda.gov.br",
    fonte: { tipo: "portal", pagina: PORTAL_NFE, servico: "NFeDistribuicaoDFe" },
  }),
  NFE_EVENTO_PRODUCAO: servico({
    grupo: "NF-e",
    nome: "Ciência da operação",
    padrao: "https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
    dominio: "fazenda.gov.br",
    fonte: { tipo: "portal", pagina: PORTAL_NFE, servico: "RecepcaoEvento" },
  }),
  NFE_DISTRIBUICAO_HOMOLOGACAO: servico({
    grupo: "NF-e",
    nome: "Busca de notas recebidas (homologação)",
    padrao: "https://hom1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx",
    dominio: "fazenda.gov.br",
    fonte: { tipo: "portal", pagina: PORTAL_NFE_HOM, servico: "NFeDistribuicaoDFe" },
  }),
  NFE_EVENTO_HOMOLOGACAO: servico({
    grupo: "NF-e",
    nome: "Ciência da operação (homologação)",
    padrao: "https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
    dominio: "fazenda.gov.br",
    fonte: { tipo: "portal", pagina: PORTAL_NFE_HOM, servico: "RecepcaoEvento" },
  }),
  CTE_DISTRIBUICAO_PRODUCAO: servico({
    grupo: "CT-e",
    nome: "Busca de conhecimentos recebidos",
    padrao: "https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx",
    dominio: "fazenda.gov.br",
    fonte: { tipo: "portal", pagina: PORTAL_CTE, servico: "CTeDistribuicaoDFe" },
  }),
  CTE_DISTRIBUICAO_HOMOLOGACAO: servico({
    grupo: "CT-e",
    nome: "Busca de conhecimentos recebidos (homologação)",
    padrao: "https://hom1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx",
    dominio: "fazenda.gov.br",
    fonte: { tipo: "portal", pagina: PORTAL_CTE_HOM, servico: "CTeDistribuicaoDFe" },
  }),
  NFSE_DISTRIBUICAO_PRODUCAO: servico({
    grupo: "NFS-e",
    nome: "Busca de notas de serviço recebidas",
    padrao: "https://adn.nfse.gov.br/contribuintes/DFe/",
    dominio: "nfse.gov.br",
    fonte: { tipo: "nfse", pagina: PORTAL_NFSE, restrita: false },
  }),
  NFSE_DISTRIBUICAO_HOMOLOGACAO: servico({
    grupo: "NFS-e",
    nome: "Busca de notas de serviço recebidas (homologação)",
    padrao: "https://adn.producaorestrita.nfse.gov.br/contribuintes/DFe/",
    dominio: "nfse.gov.br",
    fonte: { tipo: "nfse", pagina: PORTAL_NFSE, restrita: true },
  }),
  SSW_RASTREIO: ssw("rastreio pela chave da nota", "api/trackingdanfe", ajudaSsw("trackingdanfe")),
  SSW_RASTREIO_VENDA: ssw("rastreio com senha, vendas", "api/tracking", ajudaSsw("tracking")),
  SSW_RASTREIO_COMPRA: ssw("rastreio com senha, compras", "api/trackingdest", ajudaSsw("trackingdest")),
  SSW_RASTREIO_PAGADOR: ssw("rastreio com senha, pagador", "api/trackingpag", ajudaSsw("trackingpag")),
  SSW_COTACAO: ssw("cotação de frete", "ws/sswCotacao/index.php", {
    tipo: "wsdl",
    pagina: "https://ssw.inf.br/ws/sswCotacao/index.php?wsdl",
  }),
  SSW_COLETA: ssw("pedido de coleta", "ws/sswColeta/index.php", {
    tipo: "wsdl",
    pagina: "https://ssw.inf.br/ws/sswColeta/index.php?wsdl",
  }),
  SSW_TOKEN: ssw("acesso ao envio de notas", "api/generateToken", ajudaSsw("generateToken")),
  SSW_NOTAS: ssw("envio de notas à transportadora", "api/notfis", ajudaSsw("notfis")),
  FL_RASTREIO: servico({
    grupo: "Transportadoras",
    nome: "FL / Tragetta: rastreio",
    padrao: "https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx",
    dominio: "expressojundiai.com.br",
    fonte: {
      tipo: "wsdl",
      pagina: "https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx?WSDL",
    },
  }),
} satisfies Record<string, ServicoExterno>;
export type ChaveServicoExterno = keyof typeof SERVICOS_EXTERNOS;
export const CHAVES_SERVICOS_EXTERNOS = Object.keys(SERVICOS_EXTERNOS) as [
  ChaveServicoExterno,
  ...ChaveServicoExterno[],
];

/** https público e dentro do domínio oficial do serviço. */
export function enderecoPermitido(chave: ChaveServicoExterno, url: string): boolean {
  if (!urlHttpsPublica(url)) return false;
  const host = /^https:\/\/([^/:?#\\]+)/i.exec(url)?.[1].toLowerCase() ?? "";
  const { dominio } = SERVICOS_EXTERNOS[chave];
  return host === dominio || host.endsWith(`.${dominio}`);
}

/** Como terminou a última conferência com a página oficial. */
export const SITUACOES_CONFERENCIA = ["igual", "atualizado", "diferente", "falha"] as const;

const conferenciaSchema = z.object({
  em: z.string(),
  situacao: z.enum(SITUACOES_CONFERENCIA),
  encontrado: z.string().nullable(),
  mensagem: z.string().nullable(),
});
export type ConferenciaEndereco = z.infer<typeof conferenciaSchema>;

const enderecoGravadoSchema = z.object({
  url: z.string(),
  origem: z.enum(["manual", "automatica"]),
  em: z.string(),
  por: z.string().nullable(),
});

/** O que fica gravado (um parâmetro da empresa que administra a plataforma). */
export const enderecosGravadosSchema = z.object({
  automatico: z.boolean().default(true),
  enderecos: z.record(z.string(), enderecoGravadoSchema).default({}),
  conferencias: z.record(z.string(), conferenciaSchema).default({}),
});
export type EnderecosGravados = z.infer<typeof enderecosGravadosSchema>;

/** GET /plataforma/servicos-externos. */
export const servicosExternosSchema = z.object({
  automatico: z.boolean(),
  servicos: z.array(
    z.object({
      chave: z.enum(CHAVES_SERVICOS_EXTERNOS),
      grupo: z.string(),
      nome: z.string(),
      url: z.string(),
      padrao: z.string(),
      dominio: z.string(),
      paginaOficial: z.string(),
      origem: z.enum(["padrao", "manual", "automatica"]),
      alteradoEm: z.string().nullable(),
      alteradoPor: z.string().nullable(),
      conferencia: conferenciaSchema.nullable(),
    }),
  ),
});
export type ServicosExternos = z.infer<typeof servicosExternosSchema>;
export type ServicoExternoLinha = ServicosExternos["servicos"][number];

/** `url` nula volta ao padrão. */
export const servicoExternoUpdateSchema = z.object({
  url: z.string().trim().max(500).nullable(),
});
export const servicosExternosConfigSchema = z.object({ automatico: z.boolean() });
