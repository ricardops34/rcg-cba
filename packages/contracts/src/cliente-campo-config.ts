import { z } from "zod";
import { clienteCreateSchema } from "./cliente";
import { parcial } from "./common";

// Lista canônica derivada do schema de criação/edição de Cliente — evita
// duplicar os nomes de campo à mão e ficar fora de sincronia se um campo
// novo for adicionado lá.
export const CAMPOS_CLIENTE_CONFIGURAVEIS = [
  ...(Object.keys(clienteCreateSchema.shape) as [string, ...string[]]),
  // `cnaes` não é coluna do cliente — é a coleção de ramos de atividade, que
  // grava por conta própria (`cliente_cnaes`). Entra aqui porque a pergunta
  // "quem pode mexer nisso?" é a mesma dos outros campos, e a seção de CNAE do
  // formulário respeita esta chave como respeita as demais.
  "cnaes",
] as [string, ...string[]];

/**
 * Quem pode mexer no campo:
 * - `permitir`: edita sempre;
 * - `bloquear`: somente leitura;
 * - `se_vazio`: edita enquanto o cadastro não tem valor — depois de preenchido,
 *   trava (só quem aprova, pela fila de alterações, muda).
 */
export const MODOS_CAMPO_CLIENTE = ["permitir", "bloquear", "se_vazio"] as const;
export const modoCampoClienteSchema = z.enum(MODOS_CAMPO_CLIENTE);
export type ModoCampoCliente = z.infer<typeof modoCampoClienteSchema>;

export const MODO_CAMPO_CLIENTE_LABEL: Record<ModoCampoCliente, string> = {
  permitir: "Permitir",
  bloquear: "Bloquear",
  se_vazio: "Permitir se vazio",
};

export const clienteCampoConfigItemSchema = z.object({
  campo: z.enum(CAMPOS_CLIENTE_CONFIGURAVEIS),
  modo: modoCampoClienteSchema,
});
export type ClienteCampoConfigItem = z.infer<typeof clienteCampoConfigItemSchema>;

export const clienteCamposConfigUpdateSchema = z.object({
  campos: z.array(clienteCampoConfigItemSchema).min(1),
});
export type ClienteCamposConfigUpdate = z.infer<typeof clienteCamposConfigUpdateSchema>;

// Leitura: mapa campo -> modo (campo sem linha configurada = "permitir").
export const clienteCamposConfigSchema = z.record(z.string(), modoCampoClienteSchema);
export type ClienteCamposConfig = z.infer<typeof clienteCamposConfigSchema>;

/**
 * O campo está travado agora? `valorAtual` é o que o cadastro tem hoje; só o
 * modo `se_vazio` olha para ele.
 */
export function campoClienteTravado(
  config: ClienteCamposConfig | undefined,
  campo: string,
  valorAtual: unknown,
): boolean {
  const modo = config?.[campo] ?? "permitir";
  if (modo === "permitir") return false;
  if (modo === "bloquear") return true;
  return !(
    valorAtual == null ||
    valorAtual === "" ||
    (Array.isArray(valorAtual) && valorAtual.length === 0)
  );
}

export const CLIENTE_CAMPOS_CONFIG_UPDATE_EXAMPLE: ClienteCamposConfigUpdate = {
  campos: [
    { campo: "razaoSocial", modo: "bloquear" },
    { campo: "cnpjCpf", modo: "bloquear" },
    { campo: "telefone", modo: "se_vazio" },
    { campo: "observacao", modo: "permitir" },
  ],
};

/**
 * Contatos que o vendedor preenche **sem aprovação** quando estão vazios no
 * cadastro (decisão do usuário, 2026-12-09 — docs/planos/
 * 2026-12-09-concorrentes-contatos-vendedor.md): telefone e e-mail principais
 * e os campos dos 4 contatos do ERP. Vale mesmo com o campo bloqueado em
 * Cadastros > Campos do Cliente. A API usa a mesma função para decidir.
 */
export const CAMPOS_CONTATO_LIVRES: readonly string[] = [
  "telefone",
  "email",
  ...[1, 2, 3, 4].flatMap((p) => [
    `contato${p}Tipo`,
    `contato${p}Nome`,
    `contato${p}Telefone`,
    `contato${p}Whatsapp`,
    `contato${p}Email`,
  ]),
];

function valorVazio(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "");
}

/**
 * O campo de contato está vazio no cadastro. Tipo e "é WhatsApp" de um
 * contato contam como vazios quando o contato inteiro (nome, telefone e
 * e-mail) está vazio — é o contato sendo criado.
 */
export function contatoVazioNoCadastro(
  cliente: Record<string, unknown> | undefined,
  campo: string,
): boolean {
  if (!cliente || !CAMPOS_CONTATO_LIVRES.includes(campo)) return false;
  const m = /^contato([1-4])(Tipo|Whatsapp)$/.exec(campo);
  if (m) {
    const p = m[1];
    return (
      valorVazio(cliente[`contato${p}Nome`]) &&
      valorVazio(cliente[`contato${p}Telefone`]) &&
      valorVazio(cliente[`contato${p}Email`])
    );
  }
  return valorVazio(cliente[campo]);
}

/** O valor enviado preenche de fato (o "é WhatsApp" desmarcado não conta). */
export function contatoPreenchido(campo: string, valor: unknown): boolean {
  if (/Whatsapp$/.test(campo)) return valor === true;
  return !valorVazio(valor);
}

/**
 * Complemento pela Posição de Cliente (2026-12-10): concorrência e contatos
 * vazios, para quem tem `posicao-cliente.visualizar` — sem precisar de
 * `clientes.editar`. Só estes campos: o servidor recusa contato que já tem
 * valor (trocar continua no cadastro, com aprovação).
 */
export const clienteComplementoSchema = parcial(
  clienteCreateSchema.pick({
    atendidoConcorrente: true,
    concorrenteId: true,
    telefone: true,
    email: true,
    contato1Tipo: true,
    contato1Nome: true,
    contato1Telefone: true,
    contato1Whatsapp: true,
    contato1Email: true,
    contato2Tipo: true,
    contato2Nome: true,
    contato2Telefone: true,
    contato2Whatsapp: true,
    contato2Email: true,
    contato3Tipo: true,
    contato3Nome: true,
    contato3Telefone: true,
    contato3Whatsapp: true,
    contato3Email: true,
    contato4Tipo: true,
    contato4Nome: true,
    contato4Telefone: true,
    contato4Whatsapp: true,
    contato4Email: true,
  }),
).strict();
export type ClienteComplemento = z.infer<typeof clienteComplementoSchema>;
