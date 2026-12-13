import type { CteEntrega } from '@plataforma/contracts';
import type { TenantTx } from '../../common/prisma/prisma.service';

/**
 * CT-e de cada NF-e, pela chave: o CT-e recebido na Central de Notas cita as
 * notas que transporta. Só existe quando o frete é pago pela empresa (é para
 * ela que a SEFAZ entrega o CT-e). Sem valor do frete: quem vê é o vendedor.
 */
export async function ctesPorChave(
  tx: TenantTx,
  empresaId: string,
  chavesNfe: (string | null)[],
): Promise<Map<string, CteEntrega[]>> {
  const chaves = chavesNfe.filter((c): c is string => !!c);
  const mapa = new Map<string, CteEntrega[]>();
  if (chaves.length === 0) return mapa;
  const ctes = await tx.documentoRecebido.findMany({
    where: {
      empresaId,
      deletedAt: null,
      modelo: '57',
      documentosReferenciados: { hasSome: chaves },
      // O CT-e sem protocolo no XML fica com a situação nula e também vale.
      OR: [{ situacaoSefaz: null }, { situacaoSefaz: 'autorizada' }],
    },
    select: {
      chave: true,
      numero: true,
      dtEmissao: true,
      emitenteNome: true,
      documentosReferenciados: true,
    },
    orderBy: [{ dtEmissao: 'asc' }, { numero: 'asc' }],
  });
  for (const { documentosReferenciados, dtEmissao, ...cte } of ctes) {
    const item = { ...cte, dtEmissao: dtEmissao?.toISOString() ?? null };
    for (const chave of documentosReferenciados) {
      if (!chaves.includes(chave)) continue;
      mapa.set(chave, [...(mapa.get(chave) ?? []), item]);
    }
  }
  return mapa;
}
