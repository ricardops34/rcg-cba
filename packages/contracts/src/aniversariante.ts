import { z } from "zod";

/**
 * Cadastro de Aniversariantes: dia e mês de quem trabalha na empresa, com ou
 * sem acesso ao sistema. O ano nunca sai por aqui — só existe para quem
 * informou a data completa no próprio perfil.
 */

export const vinculoAniversarianteSchema = z
  .enum(["usuario", "vendedor", "nenhum"])
  .describe("usuario = usa o sistema; vendedor = vendedor sem usuário; nenhum = só o aniversário");
export type VinculoAniversariante = z.infer<typeof vinculoAniversarianteSchema>;

export const VINCULO_ANIVERSARIANTE_LABEL: Record<VinculoAniversariante, string> = {
  usuario: "Usuário",
  vendedor: "Vendedor",
  nenhum: "Sem acesso ao sistema",
};

export const aniversarianteCadastroSchema = z.object({
  id: z.string(),
  nome: z.string(),
  setor: z.string().nullable(),
  dia: z.number().int(),
  mes: z.number().int(),
  vinculo: vinculoAniversarianteSchema,
  usuarioId: z.string().nullable(),
  vendedorId: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
export type AniversarianteCadastro = z.infer<typeof aniversarianteCadastroSchema>;

/** 29/02 vale: o ano de referência é bissexto. */
export function diaMesValido(dia: number, mes: number): boolean {
  const data = new Date(Date.UTC(2000, mes - 1, dia));
  return data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

const DATA_INVALIDA = { message: "Esse dia não existe no mês escolhido", path: ["dia"] };
const dia = z.number().int().min(1, "Informe o dia").max(31, "Informe o dia");
const mes = z.number().int().min(1, "Informe o mês").max(12, "Informe o mês");
const setor = z.string().trim().max(60).nullable().optional();

export const aniversarianteSalvarSchema = z
  .object({
    nome: z.string().trim().max(120).nullable().optional().describe("Obrigatório só para quem não é usuário nem vendedor"),
    usuarioId: z.string().uuid().nullable().optional(),
    vendedorId: z.string().uuid().nullable().optional().describe("Vendedor com usuário fica ligado pelo usuário"),
    setor,
    dia,
    mes,
  })
  .refine((v) => diaMesValido(v.dia, v.mes), DATA_INVALIDA)
  .refine((v) => !!(v.usuarioId || v.vendedorId || v.nome), {
    message: "Informe o nome ou escolha a pessoa",
    path: ["nome"],
  });
export type AniversarianteSalvar = z.infer<typeof aniversarianteSalvarSchema>;

/** Quem já está no sistema e ainda não tem aniversário cadastrado. */
export const aniversariantePessoaSchema = z.object({
  vinculo: z.enum(["usuario", "vendedor"]),
  id: z.string(),
  nome: z.string(),
});
export type AniversariantePessoa = z.infer<typeof aniversariantePessoaSchema>;

export const ANIVERSARIANTES_IMPORTACAO_MAX = 1000;

export const aniversarianteImportarSchema = z.object({
  linhas: z
    .array(
      z
        .object({ nome: z.string().trim().min(2, "Informe o nome").max(120), dia, mes, setor })
        .refine((v) => diaMesValido(v.dia, v.mes), DATA_INVALIDA),
    )
    .min(1, "Nenhuma linha para importar")
    .max(ANIVERSARIANTES_IMPORTACAO_MAX),
});
export type AniversarianteImportar = z.infer<typeof aniversarianteImportarSchema>;

export interface AniversarianteImportarResultado {
  criados: number;
  atualizados: number;
  /** Usuário ou vendedor que já tinha a data: vale a que está lá. */
  mantidos: string[];
}
