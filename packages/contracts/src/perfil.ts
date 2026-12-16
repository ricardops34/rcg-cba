import { z } from "zod";
import {
  acaoSchema,
  auditFieldsSchema,
  booleanQueryParam,
  paginationQuerySchema,
  tamanhoPaginaSchema,
  parcial,
} from "./common";

/**
 * O que o perfil é, para as regras do sistema (quem recebe o resumo por e-mail,
 * qual perfil o vendedor novo ganha) não dependerem do nome, que é livre. Não
 * concede acesso: isso continua nas permissões.
 */
export const PERFIL_TIPOS = [
  "plataforma",
  "administrador",
  "diretor",
  "gerente",
  "supervisor",
  "administrativo",
  "vendedor",
  "outro",
] as const;
export type PerfilTipo = (typeof PERFIL_TIPOS)[number];

/** Os dois primeiros são dos perfis de sistema: só o seed e a migration os dão. */
export const PERFIL_TIPOS_ESCOLHA = [
  "diretor",
  "gerente",
  "supervisor",
  "administrativo",
  "vendedor",
  "outro",
] as const satisfies readonly PerfilTipo[];

export const PERFIL_TIPO_LABEL: Record<PerfilTipo, string> = {
  plataforma: "Administrador da plataforma",
  administrador: "Administrador da empresa",
  diretor: "Diretor",
  gerente: "Gerente",
  supervisor: "Supervisor",
  administrativo: "Administrativo",
  vendedor: "Vendedor",
  outro: "Outro",
};

export const perfilCreateSchema = z.object({
  nome: z.string().trim().min(2).max(80).describe("Nome do perfil (ex.: Administrador Empresa, Gerente)"),
  tipo: z
    .enum(PERFIL_TIPOS_ESCOLHA)
    .default("outro")
    .describe("O que o perfil é, para as regras do sistema; não concede acesso"),
  descricao: z
    .string()
    .trim()
    .max(255)
    .optional()
    .describe("Descrição livre do que este perfil representa"),
  ativo: z.boolean().default(true).describe("Perfis inativos não podem ser atribuídos a novos usuários"),
  rotinaInicialId: z
    .string()
    .nullable()
    .optional()
    .describe("ID da rotina inicial padrão para este perfil"),
  carteiraCompleta: z
    .boolean()
    .default(false)
    .describe(
      "Vê a carteira de clientes inteira da empresa. Sem isso, o usuário vê só a carteira do Vendedor ligado a ele e a do time abaixo",
    ),
  tamanhoPagina: tamanhoPaginaSchema
    .nullable()
    .optional()
    .describe(
      "Itens por página das listagens para quem tem este perfil (10, 20, 50 ou 100); null = o padrão de cada tela. O usuário pode trocar o seu em Meu perfil",
    ),
});
export type PerfilCreate = z.infer<typeof perfilCreateSchema>;

export const perfilCopiarSchema = z.object({
  nome: z.string().trim().min(2).max(80).describe("Nome do novo perfil (deve ser diferente dos já existentes)"),
});
export type PerfilCopiar = z.infer<typeof perfilCopiarSchema>;

export const perfilUpdateSchema = parcial(perfilCreateSchema);
export type PerfilUpdate = z.infer<typeof perfilUpdateSchema>;

// administraPlataforma fica de fora de perfilCreateSchema/perfilUpdateSchema
// de propósito: só o seed e a migration concedem esse acesso. Deixar de fora
// do que a API aceita ao criar/editar fecha, de um só lugar, o caminho de um
// admin de empresa se auto-promover a admin da plataforma pela tela de
// Perfis (que já é protegida por PlatformAdminGuard, mas é defesa em
// profundidade — ver UsuariosService.garantirPodeAtribuirPerfil para a trava
// que de fato importa: atribuir esse perfil a um vínculo).
export const perfilSchema = perfilCreateSchema.extend({
  id: z.string().uuid().describe("Identificador único do perfil (UUID v4)"),
  tipo: z.enum(PERFIL_TIPOS).describe("O que o perfil é; o dos perfis de sistema não muda"),
  sistemaBase: z
    .boolean()
    .describe("Perfis base do sistema têm acesso total e não podem ser excluídos"),
  administraPlataforma: z
    .boolean()
    .describe("Perfil de administração da plataforma (todas as empresas) — não concedível pela API"),
  grupoEconomicoId: z
    .string()
    .nullable()
    .describe(
      "Dono do perfil. Nulo = perfil da plataforma, que vale para todas as empresas e só o administrador da plataforma altera; preenchido = perfil do grupo econômico",
    ),
  rotinaInicialNome: z.string().nullable().optional().describe("Nome da rotina inicial vinculada"),
  rotinaInicialRota: z.string().nullable().optional().describe("Rota da rotina inicial vinculada (ex.: /comercial/dashboard)"),
  ...auditFieldsSchema.shape,
});
export type Perfil = z.infer<typeof perfilSchema>;

export const perfilPermissaoItemSchema = z.object({
  rotinaId: z.string().min(1).describe("Rotina (funcionalidade) sendo permissionada"),
  acao: acaoSchema.describe("Operação dentro da rotina"),
  permitido: z.boolean().describe("true libera a ação, false bloqueia"),
});
export type PerfilPermissaoItem = z.infer<typeof perfilPermissaoItemSchema>;

export const perfilPermissoesUpdateSchema = z.object({
  permissoes: z
    .array(perfilPermissaoItemSchema)
    .describe("Lista completa de permissões a aplicar (upsert por rotina+ação)"),
});
export type PerfilPermissoesUpdate = z.infer<
  typeof perfilPermissoesUpdateSchema
>;

export const perfilQuerySchema = paginationQuerySchema.extend({
  ativo: booleanQueryParam,
  sistemaBase: booleanQueryParam,
  tipo: z.enum(PERFIL_TIPOS).optional().describe("Filtra pelo tipo do perfil"),
});
export type PerfilQuery = z.infer<typeof perfilQuerySchema>;

export const PERFIL_CREATE_EXAMPLE: PerfilCreate = {
  nome: "Gerente",
  tipo: "gerente",
  descricao: "Acesso aos cadastros comerciais",
  ativo: true,
  carteiraCompleta: false,
};

export const PERFIL_PERMISSOES_UPDATE_EXAMPLE: PerfilPermissoesUpdate = {
  permissoes: [
    {
      rotinaId: "seed-rotina-produtos",
      acao: "visualizar",
      permitido: true,
    },
    {
      rotinaId: "seed-rotina-produtos",
      acao: "editar",
      permitido: false,
    },
  ],
};
