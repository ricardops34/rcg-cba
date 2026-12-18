import { BadRequestException, Injectable } from '@nestjs/common';
import type { CentralEmitidasQuery, NotaEmitida } from '@plataforma/contracts';
import { Prisma, PrismaService } from '../../common/prisma/prisma.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { extrairNfe, NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import { desenharDanfe, juntarNumPdf } from '../notas-saida/danfe-pdf';
import { NotasSaidaService } from '../notas-saida/notas-saida.service';
import { NotasEntradaService } from '../notas-entrada/notas-entrada.service';

const ORDENACAO: Record<string, Prisma.Sql> = {
  dtEmissao: Prisma.sql`"dtEmissao"`,
  numero: Prisma.sql`numero`,
  vlrBruto: Prisma.sql`"vlrBruto"`,
};

type Linha = Omit<NotaEmitida, 'participante' | 'dtEmissao'> & {
  dtEmissao: Date | null;
  pCodigo: string | null;
  pRazao: string | null;
  pFantasia: string | null;
  pFornecedor: boolean;
};

/**
 * Central de Notas, "Emitidas pela empresa" (usuário, 17/12/2026): as NF-e
 * de saída e as de entrada de formulário próprio que têm o XML na plataforma,
 * numa lista só, lidas das próprias tabelas (sem cópia).
 *
 * A saída segue o recorte da carteira, como na tela de Notas de Saída; a
 * entrada, o da Central, que já lista todo documento recebido.
 */
@Injectable()
export class CentralEmitidasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly saida: NotasSaidaService,
    private readonly entrada: NotasEntradaService,
  ) {}

  listar(empresaId: string, user: AuthenticatedUser, q: CentralEmitidasQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const de = q.emissaoDe
        ? Prisma.sql`AND n."dtEmissao" >= ${q.emissaoDe}::date`
        : Prisma.empty;
      const ate = q.emissaoAte
        ? Prisma.sql`AND n."dtEmissao" <= ${q.emissaoAte}::date`
        : Prisma.empty;
      const termo = q.search ? `%${q.search}%` : null;
      const busca = termo
        ? Prisma.sql`AND (n.numero ILIKE ${termo} OR n."chaveNfe" ILIKE ${termo}
            OR c."razaoSocial" ILIKE ${termo} OR c."nomeFantasia" ILIKE ${termo}
            OR f."razaoSocial" ILIKE ${termo} OR f."nomeFantasia" ILIKE ${termo})`
        : Prisma.empty;
      const carteira = escopo
        ? Prisma.sql`AND c."vendedorId" IN (${escopo.length ? Prisma.join(escopo) : Prisma.sql`NULL`})`
        : Prisma.empty;

      const uniao = Prisma.sql`
        SELECT n.id, 'saida' AS origem, n."dtEmissao", n.numero, n.serie, n."chaveNfe",
               n.tipo, n."situacaoNfe", n."vlrBruto", n."entregaSituacao",
               COALESCE(f."codigoErp", c."codigoErp") AS "pCodigo",
               COALESCE(f."razaoSocial", c."razaoSocial") AS "pRazao",
               COALESCE(f."nomeFantasia", c."nomeFantasia") AS "pFantasia",
               (f.id IS NOT NULL) AS "pFornecedor"
          FROM notas_saida n
          LEFT JOIN clientes c ON c.id = n."clienteId"
          LEFT JOIN fornecedores f ON f.id = n."fornecedorId"
         WHERE n."empresaId" = ${empresaId} AND n."deletedAt" IS NULL
           AND n."xmlRecebidoEm" IS NOT NULL ${de} ${ate} ${busca} ${carteira}
        UNION ALL
        SELECT n.id, 'entrada', n."dtEmissao", n.numero, n.serie, n."chaveNfe",
               n.tipo, n."situacaoNfe", n."vlrBruto", NULL,
               COALESCE(c."codigoErp", f."codigoErp"),
               COALESCE(c."razaoSocial", f."razaoSocial"),
               COALESCE(c."nomeFantasia", f."nomeFantasia"),
               (c.id IS NULL AND f.id IS NOT NULL)
          FROM notas_entrada n
          LEFT JOIN clientes c ON c.id = n."clienteId"
          LEFT JOIN fornecedores f ON f.id = n."fornecedorId"
         WHERE n."empresaId" = ${empresaId} AND n."deletedAt" IS NULL
           AND n."formularioProprio" AND n."xmlRecebidoEm" IS NOT NULL
           ${de} ${ate} ${busca}`;

      const ordem = ORDENACAO[q.sortBy ?? ''] ?? ORDENACAO.dtEmissao;
      const direcao =
        q.sortOrder === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
      const { skip, take } = paginationToSkipTake(q);
      const [linhas, contagem] = await Promise.all([
        tx.$queryRaw<Linha[]>(Prisma.sql`
          SELECT * FROM (${uniao}) e
          ORDER BY ${ordem} ${direcao} NULLS LAST, numero ${direcao}, id
          LIMIT ${take} OFFSET ${skip}`),
        tx.$queryRaw<{ total: bigint }[]>(
          Prisma.sql`SELECT count(*) AS total FROM (${uniao}) e`,
        ),
      ]);

      const data: NotaEmitida[] = linhas.map((l) => ({
        id: l.id,
        origem: l.origem,
        dtEmissao: l.dtEmissao ? l.dtEmissao.toISOString() : null,
        numero: l.numero,
        serie: l.serie,
        chaveNfe: l.chaveNfe,
        tipo: l.tipo,
        situacaoNfe: l.situacaoNfe,
        vlrBruto: Number(l.vlrBruto),
        entregaSituacao: l.entregaSituacao,
        participante: l.pRazao
          ? {
              codigoErp: l.pCodigo,
              razaoSocial: l.pRazao,
              nomeFantasia: l.pFantasia,
              fornecedor: l.pFornecedor,
            }
          : null,
      }));
      return buildPaginatedResult(data, Number(contagem[0]?.total ?? 0), q);
    });
  }

  /** XML das marcadas (saída e entrada), cada um no recorte da sua tela. */
  async xmls(empresaId: string, user: AuthenticatedUser, ids: string[]) {
    const [saidas, entradas] = await Promise.all([
      this.saida.xmlsLote(empresaId, user, ids),
      this.entrada.xmlsLote(empresaId, user, ids),
    ]);
    return [...saidas, ...entradas];
  }

  /** DANFEs das marcadas num PDF só. */
  async danfes(empresaId: string, user: AuthenticatedUser, ids: string[]) {
    const xmls = await this.xmls(empresaId, user, ids);
    const desenhos = xmls.flatMap((x) => {
      try {
        const nfe = extrairNfe(x.conteudo);
        nfe.cancelada ||= x.cancelada;
        return [
          (pdf: Parameters<typeof desenharDanfe>[0]) => desenharDanfe(pdf, nfe),
        ];
      } catch (erro) {
        if (erro instanceof NfeXmlInvalidoError) return [];
        throw erro;
      }
    });
    if (!desenhos.length) {
      throw new BadRequestException(
        'Nenhuma das notas marcadas tem XML para imprimir.',
      );
    }
    return {
      quantidade: desenhos.length,
      conteudo: await juntarNumPdf(desenhos),
    };
  }
}
