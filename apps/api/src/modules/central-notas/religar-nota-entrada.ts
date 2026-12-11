import { Prisma, type TenantTx } from '../../common/prisma/prisma.service';

/**
 * Liga cada documento recebido à nota de entrada (SF1) com a mesma chave de
 * acesso — ou desliga, se a nota foi excluída ou trocou de chave. É o que
 * move o documento de "não lançado" para "lançado".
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
        SELECT dr."id" AS documento_id,
               (SELECT ne."id" FROM "notas_entrada" ne
                 WHERE ne."empresaId" = dr."empresaId"
                   AND ne."chaveNfe" = dr."chave"
                   AND ne."deletedAt" IS NULL
                 ORDER BY ne."createdAt"
                 LIMIT 1) AS "id"
          FROM "documentos_recebidos" dr
         WHERE dr."empresaId" = ${empresaId}
           AND dr."chave" = ANY(${lista}::text[])
      ) n
     WHERE d."id" = n.documento_id
       AND d."notaEntradaId" IS DISTINCT FROM n."id"
  `);
}
