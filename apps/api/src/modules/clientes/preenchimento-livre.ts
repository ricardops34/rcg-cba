import {
  contatoPreenchido,
  contatoVazioNoCadastro,
} from '@plataforma/contracts';

/**
 * O que o vendedor grava no cliente **sem aprovação** (decisão do usuário,
 * 2026-12-09 — docs/planos/2026-12-09-concorrentes-contatos-vendedor.md):
 *
 * - **Contato vazio:** telefone e e-mail principais e os campos dos 4 contatos
 *   do ERP que estão vazios no cadastro (regra em `contatoVazioNoCadastro`, nos
 *   contratos, a mesma que a tela usa). Preencher não tira informação de
 *   ninguém; trocar um valor existente continua pedindo aprovação.
 * - **Concorrência:** "Atendido por concorrente" e qual. São da plataforma
 *   (não vão ao ERP) e não passam por aprovação.
 *
 * Tudo isso continua indo pela fila de alterações, aplicado direto: fica no
 * histórico, e o contato volta ao ERP como qualquer mudança no cadastro.
 */

export { contatoVazioNoCadastro };

export const CAMPOS_CONCORRENCIA = [
  'atendidoConcorrente',
  'concorrenteId',
] as const;

/**
 * Separa do payload o que grava direto. `livres` só leva contato que **chega
 * preenchido** num campo vazio — mandar vazio para vazio não é mudança.
 * Concorrência vai sempre em `livres`.
 */
export function separarPreenchimentoLivre(
  cliente: Record<string, unknown>,
  input: Record<string, unknown>,
): { livres: Record<string, unknown>; resto: Record<string, unknown> } {
  const livres: Record<string, unknown> = {};
  const resto: Record<string, unknown> = {};
  for (const [campo, valor] of Object.entries(input)) {
    if ((CAMPOS_CONCORRENCIA as readonly string[]).includes(campo)) {
      livres[campo] = valor;
    } else if (
      contatoVazioNoCadastro(cliente, campo) &&
      contatoPreenchido(campo, valor)
    ) {
      livres[campo] = valor;
    } else {
      resto[campo] = valor;
    }
  }
  return { livres, resto };
}
