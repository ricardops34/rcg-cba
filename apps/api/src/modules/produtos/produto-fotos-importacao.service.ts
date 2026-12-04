import { basename } from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ProdutoFotoCriterio,
  ProdutoFotoImportacaoItem,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { produtoFotoPublicPath } from '../../common/uploads/uploads.config';
import {
  apagarArquivosDaFoto,
  gerarMiniaturaProduto,
} from './produto-miniatura';

/** Fotos por chamada da recriação: cabe folgado no tempo de uma requisição. */
const LOTE_MINIATURAS = 100;

function nomeSeguro(original: string) {
  return basename(original.replaceAll('\\', '/')).slice(0, 255);
}

export function codigosDoNome(original: string) {
  const nome = nomeSeguro(original);
  const ponto = nome.lastIndexOf('.');
  const base = (ponto > 0 ? nome.slice(0, ponto) : nome).trim();
  const semSufixo = base.replace(/[_ ](?:principal|\d+)$/i, '').trim();
  return [...new Set([base, semSufixo].filter(Boolean))];
}

@Injectable()
export class ProdutoFotosImportacaoService {
  constructor(private readonly prisma: PrismaService) {}

  async importar(
    empresaId: string,
    user: AuthenticatedUser,
    criterio: ProdutoFotoCriterio,
    files: Express.Multer.File[],
  ) {
    // Miniaturas antes da transação, uma por vez (memória): redimensionar não
    // precisa segurar a conexão do banco.
    const miniaturas = new Map<string, string | null>();
    for (const file of files) {
      miniaturas.set(file.filename, await gerarMiniaturaProduto(file.filename));
    }
    return this.prisma.withTenant(empresaId, async (tx) => {
      const resultado: ProdutoFotoImportacaoItem[] = [];
      for (const file of files) {
        const candidatos = codigosDoNome(file.originalname);
        // Do ERP, o código do fornecedor é o B1_XFOR, gravado em
        // codigoFabricante; codigoFornecedor só existe em produto da plataforma.
        const campos =
          criterio === 'codigo_erp'
            ? ['codigoErp']
            : ['codigoFornecedor', 'codigoFabricante'];
        let produtos: { id: string; codigoErp: string; descricao: string }[] =
          [];
        if (criterio !== 'manual') {
          // O nome completo tem precedência. Só remove `_2`/` principal`
          // quando não existe uma correspondência exata.
          for (const codigo of candidatos) {
            produtos = await tx.produto.findMany({
              where: {
                empresaId,
                deletedAt: null,
                OR: campos.map((campo) => ({
                  [campo]: { equals: codigo, mode: 'insensitive' as const },
                })),
              },
              select: { id: true, codigoErp: true, descricao: true },
              take: 2,
            });
            if (produtos.length) break;
          }
        }
        const produto = produtos.length === 1 ? produtos[0] : null;
        const ultima = produto
          ? await tx.produtoFoto.findFirst({
              where: { empresaId, produtoId: produto.id },
              orderBy: { ordem: 'desc' },
            })
          : null;
        const foto = await tx.produtoFoto.create({
          data: {
            empresaId,
            produtoId: produto?.id ?? null,
            url: produtoFotoPublicPath(file.filename),
            miniaturaUrl: miniaturas.get(file.filename) ?? null,
            nomeArquivo: nomeSeguro(file.originalname),
            principal: !!produto && !ultima,
            ordem: produto ? (ultima?.ordem ?? -1) + 1 : 0,
            createdBy: user.id,
          },
        });
        resultado.push({
          ...foto,
          codigoExtraido: candidatos[0] ?? null,
          situacao:
            criterio === 'manual'
              ? ('manual' as const)
              : produtos.length > 1
                ? ('ambiguo' as const)
                : produto
                  ? ('vinculada' as const)
                  : ('sem_correspondencia' as const),
          produto,
        });
      }
      return resultado;
    });
  }

  listarPendentes(empresaId: string) {
    return this.prisma.withTenant(empresaId, (tx) =>
      tx.produtoFoto.findMany({
        where: { empresaId, produtoId: null },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  vincular(
    empresaId: string,
    user: AuthenticatedUser,
    fotoId: string,
    produtoId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const [foto, produto, ultima] = await Promise.all([
        tx.produtoFoto.findFirst({
          where: { id: fotoId, empresaId, produtoId: null },
        }),
        tx.produto.findFirst({
          where: { id: produtoId, empresaId, deletedAt: null },
        }),
        tx.produtoFoto.findFirst({
          where: { empresaId, produtoId },
          orderBy: { ordem: 'desc' },
        }),
      ]);
      if (!foto) throw new NotFoundException('Foto pendente não encontrada');
      if (!produto) throw new NotFoundException('Produto não encontrado');
      return tx.produtoFoto.update({
        where: { id: fotoId },
        data: {
          produtoId,
          principal: !ultima,
          ordem: (ultima?.ordem ?? -1) + 1,
        },
      });
    });
  }

  /**
   * Recria as miniaturas das fotos da empresa, em lotes por ordem de id.
   *
   * Uma chamada faz até `LOTE_MINIATURAS` fotos e devolve o cursor da
   * próxima; a tela chama de novo até o cursor voltar nulo, mostrando o
   * progresso. Recria todas, inclusive as que já têm: é o caminho para
   * refazer depois de mudar tamanho ou qualidade. Foto cujo arquivo sumiu do
   * disco conta como falha e fica sem miniatura (a tela usa a foto inteira).
   */
  async recriarMiniaturas(empresaId: string, cursor?: string) {
    const { fotos, total } = await this.prisma.withTenant(
      empresaId,
      async (tx) => ({
        fotos: await tx.produtoFoto.findMany({
          where: { empresaId, ...(cursor ? { id: { gt: cursor } } : {}) },
          orderBy: { id: 'asc' },
          take: LOTE_MINIATURAS,
          select: { id: true, url: true },
        }),
        total: await tx.produtoFoto.count({ where: { empresaId } }),
      }),
    );
    const resultados: { id: string; miniaturaUrl: string | null }[] = [];
    for (const foto of fotos) {
      resultados.push({
        id: foto.id,
        miniaturaUrl: await gerarMiniaturaProduto(foto.url),
      });
    }
    await this.prisma.withTenant(empresaId, async (tx) => {
      for (const r of resultados) {
        await tx.produtoFoto.update({
          where: { id: r.id },
          data: { miniaturaUrl: r.miniaturaUrl },
        });
      }
    });
    const geradas = resultados.filter((r) => r.miniaturaUrl).length;
    return {
      total,
      processadas: resultados.length,
      geradas,
      falhas: resultados.length - geradas,
      proximoCursor:
        fotos.length === LOTE_MINIATURAS ? fotos[fotos.length - 1].id : null,
    };
  }

  async removerPendente(empresaId: string, fotoId: string) {
    const foto = await this.prisma.withTenant(empresaId, async (tx) => {
      const encontrada = await tx.produtoFoto.findFirst({
        where: { id: fotoId, empresaId, produtoId: null },
      });
      if (!encontrada)
        throw new NotFoundException('Foto pendente não encontrada');
      await tx.produtoFoto.delete({ where: { id: fotoId } });
      return encontrada;
    });
    await apagarArquivosDaFoto(foto.url, foto.miniaturaUrl);
    return { success: true };
  }
}
