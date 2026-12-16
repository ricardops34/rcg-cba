import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { pesoRealDoCte } from './documento-xml';

const INTERVALO_MS = 6 * 60 * 60_000;
const PRIMEIRA_MS = 3 * 60_000;
const LOTE_XML = 100;
/**
 * A transportadora arredonda o peso para o quilo inteiro ou cobra um mínimo:
 * em carga leve o erro por unidade seria grande demais.
 */
const PESO_MINIMO_KG = 10;

export type CteDeUmProduto = {
  documentoId: string;
  numero: string | null;
  produtoId: string;
  /** Produto nascido na plataforma (sem chave) não vai ao ERP. */
  noErp: boolean;
  quantidade: number;
};

/** Peso bruto de uma unidade, em kg; null quando o CT-e não serve de base. */
export function pesoUnitario(
  pesoKg: number | null,
  quantidade: number,
): number | null {
  if (pesoKg === null || pesoKg < PESO_MINIMO_KG || quantidade <= 0)
    return null;
  return Math.round((pesoKg / quantidade) * 10_000) / 10_000 || null;
}

/**
 * Peso bruto do produto a partir do CT-e (usuário, 16/12/2026). O CT-e só traz
 * o peso da carga inteira; ele diz o peso de um produto quando todas as notas
 * transportadas têm **um produto só**: peso ÷ quantidade. Preenche apenas o
 * cadastro vazio, nunca troca o que existe.
 *
 * É varredura, e não gatilho na chegada do XML, porque a nota costuma chegar
 * do ERP depois do CT-e.
 */
@Injectable()
export class PesoProdutoCteService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PesoProdutoCteService.name);
  private timers: NodeJS.Timeout[] = [];
  private rodando = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.timers = [
      setTimeout(() => void this.varrer(), PRIMEIRA_MS),
      setInterval(() => void this.varrer(), INTERVALO_MS),
    ];
    this.timers.forEach((t) => t.unref());
  }

  onModuleDestroy() {
    // clearTimeout serve aos dois.
    this.timers.forEach((t) => clearTimeout(t));
  }

  async varrer() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        try {
          const n = await this.preencherEmpresa(id);
          if (n)
            this.logger.log(`Peso bruto de ${n} produto(s) da empresa ${id}.`);
        } catch (e) {
          this.logger.error(
            `Peso pelo CT-e da empresa ${id} falhou: ${e instanceof Error ? e.message : e}`,
          );
        }
      }
    } catch (e) {
      this.logger.error(`Falha na varredura do peso pelo CT-e: ${e}`);
    } finally {
      this.rodando = false;
    }
  }

  /** Quantos produtos ganharam peso. */
  preencherEmpresa(empresaId: string): Promise<number> {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const candidatos = await this.ctesDeUmProduto(tx, empresaId);
        const feitos = new Set<string>();
        for (let i = 0; i < candidatos.length; i += LOTE_XML) {
          const lote = candidatos
            .slice(i, i + LOTE_XML)
            .filter((c) => !feitos.has(c.produtoId));
          if (!lote.length) continue;
          const xmls = new Map(
            (
              await tx.documentoRecebidoXml.findMany({
                where: {
                  empresaId,
                  documentoId: { in: lote.map((c) => c.documentoId) },
                },
                select: { documentoId: true, conteudo: true },
              })
            ).map((x) => [x.documentoId, x.conteudo]),
          );
          for (const c of lote) {
            const conteudo = xmls.get(c.documentoId);
            if (!conteudo || feitos.has(c.produtoId)) continue;
            let pesoKg: number | null = null;
            try {
              pesoKg = pesoRealDoCte(conteudo);
            } catch {
              // XML ilegível: tenta o próximo CT-e do produto.
            }
            const pesoBruto = pesoUnitario(pesoKg, c.quantidade);
            if (pesoBruto === null) continue;
            await tx.produto.updateMany({
              where: {
                id: c.produtoId,
                empresaId,
                OR: [{ pesoBruto: null }, { pesoBruto: 0 }],
              },
              data: {
                pesoBruto,
                pesoBrutoOrigem: `CT-e ${c.numero ?? 'sem número'}`,
                pesoBrutoErp: c.noErp ? 'pendente' : null,
                pesoBrutoAlteradoEm: new Date(),
                pesoBrutoErro: null,
              },
            });
            feitos.add(c.produtoId);
          }
        }
        return feitos.size;
      },
      { timeout: 120_000 },
    );
  }

  /**
   * CT-e válidos cujas notas estão **todas** na plataforma e têm, somadas, um
   * produto só, ainda sem peso bruto; a maior quantidade primeiro, que dilui o
   * arredondamento. Nota que aparece em mais de um CT-e fica fora: pode ser
   * carga dividida, e o peso seria só de uma parte.
   */
  private ctesDeUmProduto(tx: TenantTx, empresaId: string) {
    return tx.$queryRaw<CteDeUmProduto[]>`
      WITH cte_nota AS (
        SELECT DISTINCT d."id", d."numero", n.chave
        FROM "documentos_recebidos" d
        CROSS JOIN LATERAL unnest(d."documentosReferenciados") AS n(chave)
        WHERE d."empresaId" = ${empresaId}
          AND d."deletedAt" IS NULL
          AND d."modelo" = '57'
          AND COALESCE(d."situacaoSefaz", 'autorizada') = 'autorizada'
      ),
      repetida AS (
        SELECT chave FROM cte_nota GROUP BY chave HAVING count(*) > 1
      ),
      item AS (
        SELECT s."chaveNfe" AS chave, i."produtoId", i."quantidade"
        FROM "notas_saida" s
        JOIN "notas_saida_itens" i ON i."notaSaidaId" = s."id"
        WHERE s."empresaId" = ${empresaId}
          AND s."deletedAt" IS NULL AND i."deletedAt" IS NULL
          AND s."chaveNfe" IN (SELECT chave FROM cte_nota)
        UNION ALL
        SELECT e."chaveNfe", i."produtoId", i."quantidade"
        FROM "notas_entrada" e
        JOIN "notas_entrada_itens" i ON i."notaEntradaId" = e."id"
        WHERE e."empresaId" = ${empresaId}
          AND e."deletedAt" IS NULL AND i."deletedAt" IS NULL
          AND e."chaveNfe" IN (SELECT chave FROM cte_nota)
          -- Transferência entre filiais tem as duas pontas: conta uma vez.
          AND NOT EXISTS (
            SELECT 1 FROM "notas_saida" s
            WHERE s."empresaId" = ${empresaId}
              AND s."deletedAt" IS NULL
              AND s."chaveNfe" = e."chaveNfe"
          )
      ),
      unico AS (
        SELECT c."id", c."numero", min(i."produtoId") AS "produtoId",
               sum(i."quantidade") AS "quantidade"
        FROM cte_nota c
        LEFT JOIN item i ON i.chave = c.chave
        GROUP BY c."id", c."numero"
        HAVING count(*) = count(i."produtoId")
           AND count(DISTINCT i."produtoId") = 1
           AND sum(i."quantidade") > 0
           AND NOT bool_or(c.chave IN (SELECT chave FROM repetida))
      )
      SELECT u."id" AS "documentoId", u."numero", u."produtoId",
             p."chave" IS NOT NULL AS "noErp", u."quantidade"
      FROM unico u
      JOIN "produtos" p ON p."id" = u."produtoId"
      WHERE p."deletedAt" IS NULL AND COALESCE(p."pesoBruto", 0) = 0
      ORDER BY u."quantidade" DESC`;
  }
}
