import { z } from "zod";
import { auditFieldsSchema, paginationQuerySchema, parcial } from "./common";

/**
 * Situação da assinatura de uma empresa no SaaS. Substituiu o booleano `ativo`:
 * ele dizia "pode entrar", isto diz isso e o porquê, num campo só.
 *
 * `teste` e `ativa` entram; `suspensa` e `cancelada` não.
 */
export const situacaoEmpresaSchema = z.enum([
  "teste",
  "ativa",
  "suspensa",
  "cancelada",
]);
export type SituacaoEmpresa = z.infer<typeof situacaoEmpresaSchema>;

/** Rótulos das situações, para tela e relatório não os reinventarem cada um. */
export const SITUACAO_EMPRESA_LABEL: Record<SituacaoEmpresa, string> = {
  teste: "Em teste",
  ativa: "Ativa",
  suspensa: "Suspensa",
  cancelada: "Cancelada",
};

/** Campo de texto opcional que também aceita "" vindo do formulário. */
const opt = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

export const empresaCreateSchema = z.object({
  tipoPessoa: z.enum(["fisica", "juridica"]).optional(),
  razaoSocial: z
    .string()
    .trim()
    .min(2)
    .max(150)
    .describe("Razão social da empresa, conforme registrada na Receita Federal"),
  nomeFantasia: z
    .string()
    .trim()
    .min(2)
    .max(150)
    .describe("Nome fantasia usado na interface do sistema"),
  cnpj: z
    .string()
    .trim()
    .regex(/^(\d{11}|\d{14})$/, "Informe CPF com 11 ou CNPJ com 14 dígitos")
    .describe("CPF ou CNPJ somente números; nome do campo mantido por compatibilidade"),
  alias: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9-]+$/, "Alias deve conter apenas letras minúsculas, números e hífen")
    .nullable()
    .optional()
    .describe("Identificador curto usado na URL de login (?empresa=<alias>) e no branding"),
  logoUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .describe("Caminho relativo do logo da empresa (definido via upload)"),
  logoDanfeUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .describe(
      "Caminho relativo do logo impresso no DANFE (definido via upload, PNG ou JPEG). Sem ele, o DANFE usa o logo da empresa",
    ),
  ePlataforma: z
    .boolean()
    .default(false)
    .describe("Define se esta empresa é a gestora/administradora da plataforma SaaS"),

  // Faixa institucional no topo do sistema (associação, certificação, grupo).
  // Só aparece dentro do sistema, nunca no login — lá ainda não há empresa.
  bannerAtivo: z
    .boolean()
    .default(false)
    .describe("Exibe a faixa institucional no topo do sistema"),
  bannerCor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Informe a cor no formato #rrggbb")
    .nullable()
    .optional()
    .or(z.literal(""))
    .describe("Cor de fundo da faixa, em hexadecimal; vazio usa a cor do tema"),
  bannerImagemUrl: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .describe("Caminho relativo da imagem da faixa (definido via upload)"),
  situacao: situacaoEmpresaSchema
    .default("ativa")
    .describe(
      "Situação da assinatura. Fonte única do acesso: teste e ativa entram, suspensa e cancelada não",
    ),
  testeExpiraEm: z
    .string()
    .datetime()
    .nullable()
    .optional()
    .describe("Fim do período de avaliação; só se aplica a situacao = teste"),
  limiteUsuarios: z
    .number()
    .int()
    .min(1)
    .nullable()
    .optional()
    .describe("Teto de usuários com vínculo ativo; nulo = sem limite"),

  // Identificação fiscal, endereço e contato — é o que sai no cabeçalho dos
  // documentos emitidos pro cliente (proposta de orçamento em PDF). Todos
  // opcionais, no mesmo padrão do cadastro de Cliente.
  inscricaoEstadual: opt(20).describe("Inscrição estadual, como deve sair nos documentos"),
  inscricaoMunicipal: opt(20),
  endereco: opt(150).describe("Logradouro e número"),
  complemento: opt(100),
  bairro: opt(100),
  municipio: opt(100),
  uf: opt(2),
  cep: opt(10),
  telefone: opt(20).describe("Telefone geral da empresa"),
  email: z.string().trim().max(120).email("E-mail inválido").optional().or(z.literal("")),
  site: opt(150),

  // O que a IA pode contar sobre a empresa no atendimento institucional. O
  // resto da ficha (endereço, contato, horários) já está acima e vai junto —
  // ver `fichaDaEmpresa`, na triagem. Antes disto, o cadastro não chegava à IA:
  // era preciso redigitar tudo no texto livre de Administração > WhatsApp.
  telefone2: opt(20).describe("Segundo telefone, para quem atende em mais de um número"),
  email2: z
    .string()
    .trim()
    .max(120)
    .email("E-mail inválido")
    .optional()
    .or(z.literal("")),
  // ISO, e não `z.coerce.date()`, pelo mesmo motivo de `testeExpiraEm`: o
  // formulário guarda o valor como string e converte na hora de exibir no
  // `input[type=date]` (ver `paraCampoData`).
  fundadaEm: z
    .string()
    .datetime()
    .nullable()
    .optional()
    .describe("Data de fundação; vira 'no mercado desde' na resposta da IA"),
  historia: opt(4000).describe("A história da empresa, escrita por ela"),
  segmentos: opt(300).describe("Em que a empresa atua, em uma linha"),
  termosUso: z
    .string()
    .trim()
    .max(100_000)
    .nullable()
    .optional()
    .or(z.literal(""))
    .describe(
      "Termos de uso customizados da empresa (em Markdown formatado). Se vazio, pode adotar a sugestão padrão da plataforma",
    ),
  grupoEconomicoId: z
    .string()
    .uuid()
    .optional()
    .describe(
      "Grupo econômico em que a empresa nasce (só administrador da plataforma; o administrador de um grupo cria sempre no próprio grupo). Ausente: nasce um grupo com o nome dela",
    ),
});
export type EmpresaCreate = z.infer<typeof empresaCreateSchema>;

export const empresaBrandingSchema = z.object({
  alias: z.string().describe("Alias da empresa"),
  nomeFantasia: z.string().describe("Nome fantasia exibido na tela de login"),
  logoUrl: z.string().nullable().describe("Caminho relativo do logo, ou null se não houver"),
});
export type EmpresaBranding = z.infer<typeof empresaBrandingSchema>;

// Trocar de grupo não é edição da empresa: passa pela tela do grupo, que
// move os usuários junto (GruposEconomicosService.salvar).
export const empresaUpdateSchema = parcial(empresaCreateSchema.omit({ grupoEconomicoId: true }));
export type EmpresaUpdate = z.infer<typeof empresaUpdateSchema>;

export const empresaSchema = empresaCreateSchema.extend({
  id: z.string().uuid().describe("Identificador único da empresa (UUID v4)"),
  ...auditFieldsSchema.shape,
});
export type Empresa = z.infer<typeof empresaSchema>;

export const empresaQuerySchema = paginationQuerySchema.extend({
  situacao: situacaoEmpresaSchema.optional(),
});
export type EmpresaQuery = z.infer<typeof empresaQuerySchema>;

export const EMPRESA_CREATE_EXAMPLE: EmpresaCreate = {
  razaoSocial: "Comercial Andrade Ltda",
  nomeFantasia: "Andrade Distribuidora",
  cnpj: "12345678000199",
  alias: "andrade",
  logoUrl: null,
  ePlataforma: false,
  bannerAtivo: true,
  bannerCor: "#bd1e7d",
  bannerImagemUrl: "/uploads/banners/andrade-associada.png",
  situacao: "ativa",
  testeExpiraEm: null,
  limiteUsuarios: 25,
  inscricaoEstadual: "283456789",
  inscricaoMunicipal: "",
  endereco: "AV. AFONSO PENA 1234",
  complemento: "GALPÃO 2",
  bairro: "CENTRO",
  municipio: "CAMPO GRANDE",
  uf: "MS",
  cep: "79002070",
  telefone: "6733214000",
  email: "comercial@andrade.com.br",
  site: "www.andrade.com.br",
  termosUso: null,
};

export const EMPRESA_EXAMPLE: Empresa = {
  ...EMPRESA_CREATE_EXAMPLE,
  id: "2113ce67-5cf9-40e6-b1ed-fa88281c2a92",
  createdAt: "2026-07-08T00:47:25.545Z",
  updatedAt: "2026-07-08T00:47:25.545Z",
  createdBy: null,
  updatedBy: null,
};

export const EMPRESA_BRANDING_EXAMPLE: EmpresaBranding = {
  alias: "andrade",
  nomeFantasia: "Andrade Distribuidora",
  logoUrl: "/uploads/logos/andrade.png",
};
