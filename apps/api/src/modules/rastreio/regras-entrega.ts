import type { PrismaService } from '../../common/prisma/prisma.service';
import type { ParametrosService } from '../parametros/parametros.service';
import { quemEntrega, raizCnpj, type Transporte } from './entrega';

/**
 * `quemEntrega` já com as regras da empresa: CNPJ das empresas do grupo e os
 * nomes do parâmetro ENTREGA_PROPRIA_NOMES.
 */
export async function regrasDeEntrega(
  prisma: PrismaService,
  parametros: ParametrosService,
  empresa: {
    id: string;
    grupoEconomicoId: string | null;
    cnpj: string | null;
  },
) {
  const doGrupo: { cnpj: string | null }[] = empresa.grupoEconomicoId
    ? await prisma.empresa.findMany({
        where: {
          grupoEconomicoId: empresa.grupoEconomicoId,
          deletedAt: null,
        },
        select: { cnpj: true },
      })
    : [empresa];
  const raizes = new Set(
    doGrupo.map((e) => raizCnpj(e.cnpj)).filter((r): r is string => !!r),
  );
  const nomes = (
    (await parametros.obterTexto(empresa.id, 'ENTREGA_PROPRIA_NOMES')) ?? ''
  )
    .split(';')
    .filter((n) => n.trim());
  return (t: Transporte) => quemEntrega(t, raizes, nomes);
}
