import { z } from "zod";
import { auditFieldsSchema, parcial } from "./common";

export const moduloCreateSchema = z.object({
  nome: z.string().trim().min(2).max(80).describe("Nome do módulo exibido no menu lateral"),
  icone: z
    .string()
    .trim()
    .max(60)
    .optional()
    .describe("Nome do ícone (lucide-react) exibido junto ao módulo"),
  ordem: z.coerce.number().int().min(0).default(0).describe("Posição de exibição no menu (crescente)"),
  ativo: z.boolean().default(true).describe("Módulos inativos ficam ocultos do menu"),
  disponivelTelaPequena: z
    .boolean()
    .default(true)
    .describe("Permite exibir as telas deste módulo em dispositivos com largura menor que 768 px"),
});
export type ModuloCreate = z.infer<typeof moduloCreateSchema>;
export const moduloUpdateSchema = parcial(moduloCreateSchema);
export type ModuloUpdate = z.infer<typeof moduloUpdateSchema>;
export const moduloSchema = moduloCreateSchema.extend({
  id: z.string().uuid().describe("Identificador único do módulo (UUID v4)"),
  ...auditFieldsSchema.shape,
});
export type Modulo = z.infer<typeof moduloSchema>;

export const menuCreateSchema = z.object({
  moduloId: z.string().min(1).describe("Módulo ao qual este menu pertence"),
  menuPaiId: z
    .string()
    .min(1)
    .nullable()
    .default(null)
    .describe("Menu pai, para criar submenus; null para menu de primeiro nível"),
  nome: z.string().trim().min(2).max(80).describe("Nome do item de menu"),
  icone: z.string().trim().max(60).optional().describe("Nome do ícone (lucide-react)"),
  rota: z
    .string()
    .trim()
    .max(150)
    .optional()
    .describe("Rota do front-end associada a este menu, ex.: /admin/empresas"),
  ordem: z.coerce.number().int().min(0).default(0).describe("Posição de exibição dentro do módulo"),
  ativo: z.boolean().default(true).describe("Menus inativos ficam ocultos"),
  disponivelTelaPequena: z
    .boolean()
    .default(true)
    .describe("Permite acessar esta tela em dispositivos com largura menor que 768 px"),
});
export type MenuCreate = z.infer<typeof menuCreateSchema>;
export const menuUpdateSchema = parcial(menuCreateSchema);
export type MenuUpdate = z.infer<typeof menuUpdateSchema>;
export const menuSchema = menuCreateSchema.extend({
  id: z.string().uuid().describe("Identificador único do menu (UUID v4)"),
  ...auditFieldsSchema.shape,
});
export type Menu = z.infer<typeof menuSchema>;

/**
 * Liga/desliga de um módulo ou menu **na empresa ativa** — o outro lado do
 * `ativo` do catálogo, que é global. Só `ativo`: qual empresa vem do token, e
 * qual módulo/menu vem da URL.
 */
export const empresaEstruturaToggleSchema = z
  .object({
    ativo: z.boolean().optional().describe("Se este módulo/menu/rotina fica disponível nesta empresa"),
    telaPequena: z
      .boolean()
      .nullable()
      .optional()
      .describe("Disponível no celular nesta empresa; null volta a seguir o catálogo"),
  })
  .refine((v) => v.ativo !== undefined || v.telaPequena !== undefined, {
    message: "Informe ativo ou telaPequena",
  });
export type EmpresaEstruturaToggle = z.infer<typeof empresaEstruturaToggleSchema>;

export const rotinaCreateSchema = z.object({
  menuId: z.string().min(1).describe("Menu ao qual esta rotina pertence"),
  nome: z.string().trim().min(2).max(80).describe("Nome amigável da rotina"),
  codigo: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9._-]+$/, "Use apenas minúsculas, números, ponto, hífen ou underline")
    .describe(
      "Código único usado nas permissões e no decorator @RequirePermission (ex.: 'empresas', 'clientes')",
    ),
  ativo: z.boolean().default(true).describe("Rotinas inativas não podem receber permissões"),
  disponivelTelaPequena: z
    .boolean()
    .default(true)
    .describe("Permite usar esta rotina em dispositivos com largura menor que 768 px"),
});
export type RotinaCreate = z.infer<typeof rotinaCreateSchema>;
export const rotinaUpdateSchema = parcial(rotinaCreateSchema);
export type RotinaUpdate = z.infer<typeof rotinaUpdateSchema>;
export const rotinaSchema = rotinaCreateSchema.extend({
  id: z.string().uuid().describe("Identificador único da rotina (UUID v4)"),
  ...auditFieldsSchema.shape,
});
export type Rotina = z.infer<typeof rotinaSchema>;

export const MODULO_CREATE_EXAMPLE: ModuloCreate = {
  nome: "Comercial",
  icone: "briefcase",
  ordem: 2,
  ativo: true,
  disponivelTelaPequena: true,
};

export const MENU_CREATE_EXAMPLE: MenuCreate = {
  moduloId: "seed-modulo-administracao",
  menuPaiId: null,
  nome: "Produtos",
  icone: "package",
  rota: "/comercial/produtos",
  ordem: 1,
  ativo: true,
  disponivelTelaPequena: true,
};

export const ROTINA_CREATE_EXAMPLE: RotinaCreate = {
  menuId: "seed-menu-produtos",
  nome: "Produtos",
  codigo: "produtos",
  ativo: true,
  disponivelTelaPequena: true,
};
