import { z } from "zod";

// Mensagens padrão de validação em português (zod 4). Vale para a API e o web,
// que carregam os contratos; mensagem escrita no schema continua valendo.
z.config(z.locales.ptBR());

export const acaoSchema = z
  .enum([
    "visualizar",
    "cadastrar",
    "editar",
    "excluir",
    "importar",
    "exportar",
    "aprovar",
    "cancelar",
    "bloquear",
  ])
  .describe("Operação controlada pelo RBAC dentro de uma rotina");
export type Acao = z.infer<typeof acaoSchema>;

/**
 * Boolean vindo de query string ("true"/"false"). NÃO usar z.coerce.boolean()
 * pra isso — Boolean("false") é true em JS (string não-vazia é truthy),
 * então ?ativo=false seria coagido pra true. Aceita string ou boolean (já
 * que query params sempre chegam como string, mas o schema também é usado
 * fora de query em alguns lugares).
 */
export const booleanQueryParam = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((v) => v === true || v === "true")
  .optional();

export const auditFieldsSchema = z.object({
  createdAt: z.string().datetime().describe("Data/hora de criação do registro (ISO 8601)"),
  updatedAt: z.string().datetime().describe("Data/hora da última alteração (ISO 8601)"),
  createdBy: z.string().uuid().nullable().describe("Usuário que criou o registro, ou null se criado pelo seed/sistema"),
  updatedBy: z.string().uuid().nullable().describe("Usuário que fez a última alteração"),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1).describe("Página atual, começando em 1"),
  pageSize: z.coerce.number().int().min(1).max(100).default(20).describe("Itens por página (máx. 100)"),
  search: z.string().trim().optional().describe("Busca textual livre, aplicada aos campos relevantes da entidade"),
  sortBy: z.string().optional().describe("Nome do campo para ordenação"),
  sortOrder: z.enum(["asc", "desc"]).default("asc").describe("Direção da ordenação"),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/**
 * Tamanhos de página que o seletor das listagens oferece e que perfil e
 * usuário podem gravar como padrão. O maior não passa do máximo de
 * `paginationQuerySchema.pageSize`.
 */
export const TAMANHOS_PAGINA = [10, 20, 50, 100] as const;
export type TamanhoPagina = (typeof TAMANHOS_PAGINA)[number];
export const tamanhoPaginaSchema = z
  .number()
  .int()
  .refine((n): n is TamanhoPagina => (TAMANHOS_PAGINA as readonly number[]).includes(n), {
    message: `Tamanho de página deve ser ${TAMANHOS_PAGINA.join(", ")}`,
  });

export const PAGINATION_QUERY_EXAMPLE: PaginationQuery = {
  page: 1,
  pageSize: 20,
  search: "andrade",
  sortBy: "razaoSocial",
  sortOrder: "asc",
};

export function paginatedResponseSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({
    data: z.array(item).describe("Itens da página atual"),
    total: z.number().int().describe("Total de registros que atendem ao filtro"),
    page: z.number().int().describe("Página atual"),
    pageSize: z.number().int().describe("Itens por página"),
    totalPages: z.number().int().describe("Total de páginas disponíveis"),
  });
}

/**
 * `.partial()` com a semântica do zod 3: campo ausente continua **ausente**.
 *
 * No zod 4, `.partial()` sobre um campo com `.default()` aplica o default
 * mesmo quando o campo não veio — um PATCH parcial ou uma atualização parcial
 * do ERP zeraria valores, ligaria `ativo` e esvaziaria listas que ninguém
 * mandou mexer. Aqui o default sai de cada campo (também quando embrulhado
 * em optional/nullable/transform) antes de virar opcional; a descrição do
 * campo (usada no Swagger) é mantida.
 */
export function parcial<Shape extends z.core.$ZodShape, Config extends z.core.$ZodObjectConfig>(
  schema: z.ZodObject<Shape, Config>,
): z.ZodObject<{ -readonly [k in keyof Shape]: z.ZodOptional<Shape[k]> }, Config> {
  const base = schema.partial();
  const ajustes: Record<string, z.ZodType> = {};
  for (const [chave, campo] of Object.entries(schema.shape)) {
    const sem = semDefault(campo as z.ZodType);
    if (sem !== campo) ajustes[chave] = sem.optional();
  }
  return (Object.keys(ajustes).length ? base.extend(ajustes) : base) as unknown as typeof base;
}

/** O mesmo schema sem `.default()`/`.prefault()` em nenhuma camada; o mesmo objeto se não havia. */
export function semDefault(campo: z.ZodType): z.ZodType {
  const descricao = campo.description;
  const comDescricao = (s: z.ZodType) => (descricao && s.description !== descricao ? s.describe(descricao) : s);
  if (campo instanceof z.ZodDefault || campo instanceof z.ZodPrefault) {
    return comDescricao(semDefault(campo.unwrap() as z.ZodType));
  }
  if (campo instanceof z.ZodOptional) {
    const dentro = semDefault(campo.unwrap() as z.ZodType);
    return dentro === campo.unwrap() ? campo : comDescricao(dentro.optional());
  }
  if (campo instanceof z.ZodNullable) {
    const dentro = semDefault(campo.unwrap() as z.ZodType);
    return dentro === campo.unwrap() ? campo : comDescricao(dentro.nullable());
  }
  if (campo instanceof z.ZodPipe) {
    const entrada = campo.in as z.ZodType;
    const dentro = semDefault(entrada);
    return dentro === entrada ? campo : comDescricao(dentro.pipe(campo.out as z.ZodType));
  }
  return campo;
}

/**
 * Data no Swagger como `string` `date-time` — é como ela viaja no JSON. O
 * conversor do zod 4 (usado pelo nestjs-zod) recusa `Date` e derrubava a API
 * na subida ("Date cannot be represented in JSON Schema"). A validação não muda.
 */
export function comoDataNoSwagger<T extends z.ZodType>(schema: T): T {
  schema._zod.toJSONSchema = () => ({ type: "string", format: "date-time" });
  return schema;
}

/**
 * `z.coerce.date()` que o Swagger sabe descrever. Embrulhado num pipe porque
 * `.describe()`/`.refine()` clonam o schema e o clone perderia o ajuste; o
 * clone do pipe mantém as partes internas. Valida igual: coage e confere Date.
 */
export const dataCoagida = () =>
  z.pipe(comoDataNoSwagger(z.coerce.date()), comoDataNoSwagger(z.date()));
