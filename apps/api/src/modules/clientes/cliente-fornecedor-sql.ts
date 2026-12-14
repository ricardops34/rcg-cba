import { Prisma } from '@prisma/client';

const digitos = (coluna: Prisma.Sql) =>
  Prisma.sql`regexp_replace(COALESCE(${coluna}, ''), '[^0-9]', '', 'g')`;

/**
 * O cliente `c` também é fornecedor ativo da empresa: mesmo CNPJ/CPF, só os
 * dígitos (a regra de `fornecedoresPorDocumento`). Fica fora das
 * oportunidades da carteira (pedido do usuário, 13/12/2026). Outra filial do
 * mesmo grupo não conta: pode ser só cliente.
 *
 * Lista solta (sem correlação com `c`) para o banco montar uma vez só.
 */
export function clienteTambemFornecedorSql(empresaId: string): Prisma.Sql {
  return Prisma.sql`${digitos(Prisma.sql`c."cnpjCpf"`)} IN (
    SELECT ${digitos(Prisma.sql`f."cnpjCpf"`)}
      FROM "fornecedores" f
     WHERE f."empresaId" = ${empresaId}
       AND f."deletedAt" IS NULL AND f."ativo" = true
       AND length(${digitos(Prisma.sql`f."cnpjCpf"`)}) IN (11, 14)
  )`;
}
