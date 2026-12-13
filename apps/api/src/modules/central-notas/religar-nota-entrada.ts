import { Prisma, type TenantTx } from '../../common/prisma/prisma.service';

/**
 * Número ou série sem espaços e sem zeros à esquerda: o ERP grava
 * `000045671`/`001`, o XML traz `45671`/`1`. Vazio vira `0` — a série vazia e
 * a série `0` são a mesma coisa nos dois lados.
 */
const normal = (coluna: Prisma.Sql) =>
  Prisma.sql`coalesce(nullif(ltrim(btrim(coalesce(${coluna}, '')), '0'), ''), '0')`;

/**
 * A nota de entrada de um documento recebido (`dr`):
 *
 * 1. pela **chave de acesso** (`chaveNfe` = chave do XML);
 * 2. não havendo, pela nota **sem chave** do mesmo emitente (CNPJ do
 *    fornecedor ou, na devolução, do cliente) com o mesmo número e série —
 *    nota digitada no ERP sem o `F1_CHVNFE` (pedido do usuário, 2026-12-12).
 *    Nota com outra chave nunca casa por número: é outro documento.
 */
const NOTA_DO_DOCUMENTO = Prisma.sql`
  coalesce(
    (SELECT ne."id" FROM "notas_entrada" ne
      WHERE ne."empresaId" = dr."empresaId"
        AND ne."chaveNfe" = dr."chave"
        AND ne."deletedAt" IS NULL
      ORDER BY ne."createdAt"
      LIMIT 1),
    (SELECT ne."id" FROM "notas_entrada" ne
      WHERE ne."empresaId" = dr."empresaId"
        AND ne."deletedAt" IS NULL
        AND coalesce(ne."chaveNfe", '') = ''
        AND dr."emitenteDocumento" IS NOT NULL
        AND dr."numero" IS NOT NULL
        AND (EXISTS (SELECT 1 FROM "fornecedores" f
                      WHERE f."id" = ne."fornecedorId"
                        AND f."cnpjCpf" = dr."emitenteDocumento")
          OR EXISTS (SELECT 1 FROM "clientes" c
                      WHERE c."id" = ne."clienteId"
                        AND c."cnpjCpf" = dr."emitenteDocumento"))
        AND ${normal(Prisma.sql`ne."numero"`)} = ${normal(Prisma.sql`dr."numero"`)}
        AND ${normal(Prisma.sql`ne."serie"`)} = ${normal(Prisma.sql`dr."serie"`)}
      ORDER BY ne."createdAt"
      LIMIT 1)
  )`;

/**
 * Liga cada documento recebido à nota de entrada (SF1) — pela chave de
 * acesso ou, na nota sem chave, por emitente + número + série — ou desliga,
 * se a nota foi excluída ou trocou de chave. É o que move o documento de
 * "não lançado" para "lançado".
 *
 * Chamado dos dois lados: quando o XML chega à Central e quando a nota de
 * entrada chega pela integração. As duas ordens acontecem: o XML pode vir da
 * SEFAZ antes da digitação, ou o ERP lançar antes de alguém enviar o XML.
 */
export async function religarNotaEntrada(
  tx: TenantTx,
  empresaId: string,
  chaves: (string | null | undefined)[],
): Promise<void> {
  const lista = [...new Set(chaves.filter((c): c is string => !!c))];
  if (lista.length === 0) return;
  await tx.$executeRaw(Prisma.sql`
    UPDATE "documentos_recebidos" d
       SET "notaEntradaId" = n."id", "updatedAt" = now()
      FROM (
        SELECT dr."id" AS documento_id, ${NOTA_DO_DOCUMENTO} AS "id"
          FROM "documentos_recebidos" dr
         WHERE dr."empresaId" = ${empresaId}
           AND dr."chave" = ANY(${lista}::text[])
      ) n
     WHERE d."id" = n.documento_id
       AND d."notaEntradaId" IS DISTINCT FROM n."id"
  `);
}

/**
 * Lado da integração: religa os documentos que a gravação de uma nota de
 * entrada pode ter mudado — os das chaves (antes e depois), os que já
 * estavam ligados a ela e, quando ela não tem chave, os do mesmo emitente,
 * número e série.
 */
export async function religarDocumentosDaNota(
  tx: TenantTx,
  empresaId: string,
  notaEntradaId: string,
  chaves: (string | null | undefined)[],
): Promise<void> {
  const ligados = await tx.$queryRaw<{ chave: string }[]>(Prisma.sql`
    SELECT dr."chave" FROM "documentos_recebidos" dr
     WHERE dr."empresaId" = ${empresaId}
       AND dr."notaEntradaId" = ${notaEntradaId}
    UNION
    SELECT dr."chave"
      FROM "notas_entrada" ne
      JOIN "documentos_recebidos" dr ON dr."empresaId" = ne."empresaId"
      LEFT JOIN "fornecedores" f ON f."id" = ne."fornecedorId"
      LEFT JOIN "clientes" c ON c."id" = ne."clienteId"
     WHERE ne."id" = ${notaEntradaId}
       AND ne."empresaId" = ${empresaId}
       AND coalesce(ne."chaveNfe", '') = ''
       AND dr."deletedAt" IS NULL
       AND dr."emitenteDocumento" = coalesce(f."cnpjCpf", c."cnpjCpf")
       AND ${normal(Prisma.sql`ne."numero"`)} = ${normal(Prisma.sql`dr."numero"`)}
       AND ${normal(Prisma.sql`ne."serie"`)} = ${normal(Prisma.sql`dr."serie"`)}
  `);
  await religarNotaEntrada(tx, empresaId, [
    ...chaves,
    ...ligados.map((l) => l.chave),
  ]);
}
