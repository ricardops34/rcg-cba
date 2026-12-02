import { z } from "zod";
import { tamanhoPaginaSchema } from "./common";
import { notificacaoTipoSchema } from "./notificacao";
import { situacaoEmpresaSchema } from "./empresa";

export const loginSchema = z.object({
  email: z.string().trim().email().describe("E-mail cadastrado do usuário"),
  senha: z
    .string()
    .min(1, "Informe a senha")
    .describe("Senha em texto plano (validada via bcrypt no servidor)"),
  empresaAlias: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .optional()
    .describe(
      "Alias da empresa em que o usuário quer entrar; se omitido, entra na primeira empresa ativa",
    ),
});
export type LoginInput = z.infer<typeof loginSchema>;

/**
 * "Esqueci minha senha": pede o link por e-mail. A resposta é sempre a mesma,
 * exista o e-mail ou não — a tela não revela quem tem conta.
 */
export const esqueciSenhaSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido").describe("E-mail cadastrado"),
  empresaAlias: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .optional()
    .describe("Alias da empresa da tela de login: o e-mail sai no nome e no servidor dela"),
});
export type EsqueciSenhaInput = z.infer<typeof esqueciSenhaSchema>;

/** Cria a senha nova a partir do link recebido por e-mail. */
export const redefinirSenhaSchema = z.object({
  token: z.string().trim().min(20).describe("O token do link (uso único)"),
  novaSenha: z
    .string()
    .min(1, "Informe a nova senha")
    .describe("Validada pela política de senha da empresa do usuário"),
});
export type RedefinirSenhaInput = z.infer<typeof redefinirSenhaSchema>;

export const authTokensSchema = z.object({
  accessToken: z
    .string()
    .describe(
      "JWT de curta duração (15 min) enviado no header Authorization: Bearer",
    ),
  refreshToken: z
    .string()
    .optional()
    .describe(
      "Não vem mais no corpo: o refresh token (opaco, 7 dias, rotativo a cada uso) viaja no cookie HttpOnly `rt`, usado só em /auth/refresh",
    ),
  expiresIn: z.number().int().describe("Validade do accessToken em segundos"),
});
export type AuthTokens = z.infer<typeof authTokensSchema>;

export const loginResultSchema = authTokensSchema.extend({
  mustChangePassword: z
    .boolean()
    .describe(
      "Se true, a senha expirou ou foi redefinida por um admin — o frontend deve levar o usuário à tela de troca de senha antes de liberar a navegação normal",
    ),
});
export type LoginResult = z.infer<typeof loginResultSchema>;

export const refreshInputSchema = z.object({
  refreshToken: z
    .string()
    .optional()
    .describe(
      "Refresh token obtido no login ou no refresh anterior. Opcional: o navegador o envia no cookie HttpOnly `rt`",
    ),
});
export type RefreshInput = z.infer<typeof refreshInputSchema>;

export const switchEmpresaInputSchema = z.object({
  empresaId: z
    .string()
    .uuid()
    .describe(
      "Empresa para a qual a sessão deve trocar (o usuário precisa ter vínculo ativo com ela)",
    ),
});
export type SwitchEmpresaInput = z.infer<typeof switchEmpresaInputSchema>;

/** Sem a conferência das duas senhas: base para trocar a regra da nova senha (zod 4 não estende objeto refinado). */
export const changePasswordBaseSchema = z.object({
  senhaAtual: z.string().min(1, "Informe a senha atual"),
  novaSenha: z.string().min(1, "Informe a nova senha"),
  confirmarNovaSenha: z.string().min(1, "Confirme a nova senha"),
});
export const changePasswordSchema = changePasswordBaseSchema
  .refine((v) => v.novaSenha === v.confirmarNovaSenha, {
    message: "As senhas não conferem",
    path: ["confirmarNovaSenha"],
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

const dataNascimentoSchema = z.string().date("Informe uma data válida")
  .refine((v) => v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10), "Informe uma data de nascimento válida");

export const updateOwnProfileSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome").max(120),
  whatsapp: z.string().trim().max(20).refine(
    (v) => v === "" || /^(?:\+?55[\s.-]?)?\(?[1-9]\d\)?[\s.-]?9?\d{4}[\s.-]?\d{4}$/.test(v),
    "Informe o WhatsApp com DDD (ex.: 65 99999-9999)",
  ).optional(),
  dataNascimento: dataNascimentoSchema.optional(),
  nomeWhatsapp: z
    .string()
    .trim()
    .max(40, "Use até 40 caracteres")
    .optional()
    .describe("Assina as mensagens de WhatsApp; vazio volta a assinar com o nome completo"),
  usarNomeWhatsapp: z
    .boolean()
    .optional()
    .describe("Liga/desliga o nome do WhatsApp sem apagar o texto salvo"),
});
export type UpdateOwnProfileInput = z.infer<typeof updateOwnProfileSchema>;

export const updateRotinaInicialSchema = z.object({
  rotinaId: z
    .string()
    .min(1)
    .nullable()
    .describe("Rotina que abre ao entrar; null volta para a rotina inicial do perfil"),
});
export type UpdateRotinaInicialInput = z.infer<typeof updateRotinaInicialSchema>;

export const updateTamanhoPaginaSchema = z.object({
  tamanhoPagina: tamanhoPaginaSchema
    .nullable()
    .describe("Itens por página das listagens (10, 20, 50 ou 100); null volta para o padrão do perfil"),
});
export type UpdateTamanhoPaginaInput = z.infer<typeof updateTamanhoPaginaSchema>;

/** Quantos atalhos o usuário escolhe, fora os fixos (Posição de Cliente e Orçamentos). */
export const MAX_ATALHOS_INICIO = 7;

export const atalhosInicioSchema = z
  .array(
    z
      .string()
      .max(200)
      .regex(/^\/[a-z0-9/_-]*$/i, "Rota inválida")
      .describe("Rota da tela, como aparece no menu (ex.: /crm/agenda)"),
  )
  .max(MAX_ATALHOS_INICIO, `Escolha até ${MAX_ATALHOS_INICIO} atalhos`)
  .refine((rotas) => new Set(rotas).size === rotas.length, "Atalho repetido");

export const updateAtalhosInicioSchema = z.object({
  atalhos: atalhosInicioSchema
    .nullable()
    .describe("Atalhos da tela inicial, em ordem; null volta para a lista padrão"),
});
export type UpdateAtalhosInicioInput = z.infer<typeof updateAtalhosInicioSchema>;

export const completeFirstAccessSchema = updateOwnProfileSchema.extend({
  telefoneInstitucional: z.string().trim().min(1, "Informe o telefone celular")
    .max(30).regex(/^\+?[\d\s().-]+$/, "Informe um telefone válido")
    .refine((v) => { const digits = v.replace(/\D/g, ""); return digits.length >= 10 && digits.length <= 15; }, "Informe o telefone com DDD"),
  dataNascimento: dataNascimentoSchema,
});
export type CompleteFirstAccessInput = z.infer<typeof completeFirstAccessSchema>;

export const avatarPadraoSchema = z.object({
  avatar: z.enum([
    "corporativo-01",
    "corporativo-02",
    "corporativo-03",
    "corporativo-04",
    "corporativo-05",
    "corporativo-06",
    "corporativo-07",
    "corporativo-08",
    "corporativo-09",
    "corporativo-10",
    "corporativo-11",
    "corporativo-12",
  ]),
});
export type AvatarPadraoInput = z.infer<typeof avatarPadraoSchema>;

export const currentUserSchema = z.object({
  id: z.string().uuid().describe("Identificador do usuário autenticado"),
  nome: z.string().describe("Nome completo do usuário"),
  avatarUrl: z.string().nullable(),
  telefoneInstitucional: z.string().nullable(),
  whatsapp: z.string().nullable().optional(),
  nomeWhatsapp: z.string().nullable().optional().describe("Nome que assina as mensagens de WhatsApp"),
  usarNomeWhatsapp: z.boolean().describe("Liga/desliga o nome do WhatsApp sem apagar o texto salvo"),
  dataNascimento: z.string().nullable(),
  mustCompleteFirstAccess: z.boolean(),
  email: z.string().email().describe("E-mail do usuário"),
  administradorPlataforma: z
    .boolean()
    .describe(
      "Autoriza administrar o catálogo global e a área /plataforma (todas as empresas). " +
        "Vem do perfil do vínculo ATIVO — quem troca de empresa para uma onde tem outro perfil perde este acesso até voltar",
    ),
  empresaAtivaId: z
    .string()
    .uuid()
    .describe("Empresa atualmente ativa na sessão"),
  suporte: z
    .object({
      empresaId: z.string().uuid(),
      nomeFantasia: z.string(),
      validoAte: z.string().datetime(),
    })
    .nullable()
    .optional()
    .describe(
      "Preenchido na sessão de suporte da plataforma no ambiente de um cliente " +
        "(Entrar como suporte), com o prazo da liberação dele; null fora dela",
    ),
  personificacao: z
    .object({
      administradorNome: z.string(),
    })
    .nullable()
    .optional()
    .describe(
      "Preenchido na sessão de personificação (Testar como este usuário), com o " +
        "nome de quem personifica; null fora dela",
    ),
  empresas: z
    .array(
      z.object({
        empresaId: z.string().uuid().describe("Identificador da empresa"),
        nomeFantasia: z.string().describe("Nome fantasia da empresa"),
        alias: z
          .string()
          .nullable()
          .describe("Alias de login (?empresa=<alias>), quando cadastrado"),
        logoUrl: z
          .string()
          .nullable()
          .describe("Caminho do logo da empresa, quando cadastrado"),
        bannerAtivo: z
          .boolean()
          .describe("Exibe a faixa institucional no topo do sistema"),
        bannerCor: z
          .string()
          .nullable()
          .describe(
            "Cor de fundo da faixa (#rrggbb), ou null para a cor do tema",
          ),
        bannerImagemUrl: z
          .string()
          .nullable()
          .describe("Caminho da imagem da faixa, quando cadastrada"),
        situacao: situacaoEmpresaSchema.describe(
          "Situação da assinatura desta empresa",
        ),
        testeExpiraEm: z
          .string()
          .datetime()
          .nullable()
          .describe("Fim da avaliação, quando a empresa está em teste"),
        ePlataforma: z
          .boolean()
          .default(false)
          .describe("Se esta empresa é a gestora/administradora da plataforma SaaS"),
        perfilId: z.string().uuid().describe("Perfil do usuário nesta empresa"),
        perfilNome: z.string().describe("Nome do perfil, para exibição"),
      }),
    )
    .describe("Todas as empresas às quais o usuário está vinculado"),
  permissoes: z
    .array(z.string())
    .describe(
      "Permissões da empresa ativa, no formato 'rotinaCodigo.acao' (ex.: 'empresas.editar')",
    ),
  mustChangePassword: z
    .boolean()
    .describe(
      "Se true, a senha expirou ou foi redefinida por um admin — o frontend deve bloquear a navegação até a troca (ver POST /auth/login)",
    ),
  rotinaInicialRota: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Tela que abre ao entrar na empresa ativa: a escolhida pelo usuário, se ele ainda a enxerga; senão a do perfil (ex.: /comercial/dashboard)",
    ),
  rotinaInicialId: z
    .string()
    .nullable()
    .optional()
    .describe("Rotina inicial escolhida pelo próprio usuário nesta empresa; null = segue a do perfil"),
  rotinaInicialPerfilNome: z
    .string()
    .nullable()
    .optional()
    .describe("Nome da rotina inicial do perfil, usada quando o usuário não escolhe uma"),
  tamanhoPagina: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe(
      "Itens por página das listagens: o do usuário, senão o do perfil; null = o padrão de cada tela",
    ),
  tamanhoPaginaUsuario: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Tamanho escolhido pelo próprio usuário em Meu perfil; null = segue o do perfil"),
  tamanhoPaginaPerfil: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Tamanho definido no perfil do usuário; null = o padrão de cada tela"),
  notificacoesSilenciadas: z
    .array(notificacaoTipoSchema)
    .optional()
    .describe("Tipos de notificação que o usuário desligou do sino"),
  navegadorSilenciadas: z
    .array(notificacaoTipoSchema)
    .optional()
    .describe("Tipos que ficam no sino mas não viram notificação do navegador"),
  atalhosInicio: z
    .array(z.string())
    .nullable()
    .optional()
    .describe("Atalhos da tela inicial escolhidos pelo usuário; null = a lista padrão"),
});
export type CurrentUser = z.infer<typeof currentUserSchema>;

export const LOGIN_EXAMPLE: LoginInput = {
  email: "admin@demo.com",
  senha: "Admin@123",
};

export const AUTH_TOKENS_EXAMPLE: AuthTokens = {
  accessToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  refreshToken:
    "e143916e8210830c2fd02dfdc1fc27b6119fc73a9dfaf9132daca18487c129f",
  expiresIn: 900,
};

export const CURRENT_USER_EXAMPLE: CurrentUser = {
  avatarUrl: null,
  telefoneInstitucional: null,
  usarNomeWhatsapp: true,
  dataNascimento: null,
  mustCompleteFirstAccess: false,
  id: "827167a9-93f9-4fd8-9cc5-dcd8077c600d",
  nome: "Administrador do Sistema",
  email: "admin@demo.com",
  administradorPlataforma: true,
  empresaAtivaId: "2113ce67-5cf9-40e6-b1ed-fa88281c2a92",
  empresas: [
    {
      empresaId: "2113ce67-5cf9-40e6-b1ed-fa88281c2a92",
      nomeFantasia: "Empresa Demo",
      alias: "demo",
      logoUrl: null,
      bannerAtivo: false,
      bannerCor: null,
      bannerImagemUrl: null,
      situacao: "ativa",
      testeExpiraEm: null,
      ePlataforma: true,
      perfilId: "06b281c4-c6d6-454c-82c6-75106224bbfc",
      perfilNome: "Administrador da Plataforma",
    },
  ],
  permissoes: ["empresas.visualizar", "empresas.editar", "clientes.cadastrar"],
  mustChangePassword: false,
};
