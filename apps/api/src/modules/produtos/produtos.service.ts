import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import type {
  ProdutoCreate,
  ProdutoQuery,
  ProdutoUpdate,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { basename, join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  PRODUTOS_DIR,
  extensaoPorMime,
  produtoFotoPublicPath,
} from '../../common/uploads/uploads.config';
import {
  apagarArquivosDaFoto,
  gerarMiniaturaProduto,
} from './produto-miniatura';

const SORT_FIELDS = new Set([
  'descricao',
  'codigoErp',
  'marca',
  'ultimoPreco',
  'ativo',
]);

/**
 * Campos que o import do ERP grava (ver `integracao-produtos.service.ts`) e
 * que por isso não se editam pela tela num produto que tem `chave`: o próximo
 * sync do ERP sobrescreveria o que a pessoa digitou, sem avisar ninguém.
 *
 * Produto nascido na plataforma não tem `chave` — nele tudo é editável, e o
 * import (que casa por `chave`) nunca encosta.
 *
 * A exibição das fotos na proposta é configuração da empresa, não do
 * produto (parâmetro `ORCAMENTO_EXIBIR_FOTOS_PRODUTOS`).
 */
const CAMPOS_DO_ERP = [
  'codigoErp',
  'descricao',
  'unidade',
  'categoriaId',
  'subCategoriaId',
  'armazemId',
  'marca',
  'codigoBarras',
  'codigoFornecedor',
  'ncm',
  'qtdEmbalagem',
  'peso',
  'ultimoPreco',
  'observacao',
  'ativo',
] as const;

// Cadastros auxiliares anexados às respostas (colunas da listagem/form).
const CATEGORIA_SELECT = {
  select: { id: true, codigoErp: true, descricao: true },
};
const ARMAZEM_SELECT = {
  select: { id: true, codigoErp: true, descricao: true },
};
// Regra de desconto vinculada (SZ0): acompanha a leitura pra tela exibir sem
// um segundo fetch.
const REGRA_DESCONTO_SELECT = {
  select: { id: true, codigoErp: true, descricao: true },
};
const PRODUTO_INCLUDE = {
  categoria: CATEGORIA_SELECT,
  subCategoria: CATEGORIA_SELECT,
  armazem: ARMAZEM_SELECT,
  fabricante: {
    select: {
      id: true,
      codigoErp: true,
      razaoSocial: true,
      nomeFantasia: true,
    },
  },
  regraDesconto: REGRA_DESCONTO_SELECT,
  fotos: {
    orderBy: [{ principal: 'desc' as const }, { ordem: 'asc' as const }],
  },
};

import { PRODUTO_DE_CATEGORIA_ATIVA } from '../../common/produtos/produto-de-categoria-ativa';

@Injectable()
export class ProdutosService {
  constructor(private readonly prisma: PrismaService) {}

  private limpar<T extends Record<string, unknown>>(input: T) {
    // Campos string vazios do formulário viram null no banco.
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) out[k] = v === '' ? null : v;
    return out;
  }

  findAll(empresaId: string, query: ProdutoQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const categoriaIds = query.categoriaIds?.length
        ? query.categoriaIds
        : query.categoriaId
          ? [query.categoriaId]
          : undefined;
      const where = {
        empresaId,
        deletedAt: null,
        // Comercial › Produtos e seletor do orçamento: só o catálogo que se
        // vende (categoria ou subcategoria ativa e usada — ver
        // PRODUTO_DE_CATEGORIA_ATIVA), o mesmo da Consulta de Estoque. O
        // cadastro não pede, e vê tudo. Em AND porque a busca já usa o OR.
        ...(query.categoriaAtiva ? { AND: [PRODUTO_DE_CATEGORIA_ATIVA] } : {}),
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(categoriaIds ? { categoriaId: { in: categoriaIds } } : {}),
        ...(query.fabricanteIds?.length
          ? { fabricanteId: { in: query.fabricanteIds } }
          : {}),
        ...(query.regraDescontoId
          ? { regraDescontoId: query.regraDescontoId }
          : {}),
        ...(query.subCategoriaId
          ? { subCategoriaId: query.subCategoriaId }
          : {}),
        ...(query.armazemId ? { armazemId: query.armazemId } : {}),
        // Seletor do orçamento: só o que tem preço na tabela do orçamento.
        ...(query.comPrecoNaTabela
          ? {
              tabelasPrecoItens: {
                some: {
                  tabelaPrecoId: query.comPrecoNaTabela,
                  deletedAt: null,
                  preco: { gt: 0 },
                },
              },
            }
          : {}),
        ...(query.search
          ? {
              OR: [
                {
                  descricao: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  codigoErp: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                // Seletor de produto: só código e descrição (buscaCodigoDescricao).
                ...(query.buscaCodigoDescricao
                  ? []
                  : [
                      {
                        marca: {
                          contains: query.search,
                          mode: 'insensitive' as const,
                        },
                      },
                      {
                        categoria: {
                          descricao: {
                            contains: query.search,
                            mode: 'insensitive' as const,
                          },
                        },
                      },
                      {
                        codigoBarras: {
                          contains: query.search,
                          mode: 'insensitive' as const,
                        },
                      },
                      // Códigos de fora: fornecedor (B1_XFOR) e fabricante (B1_XCOD).
                      ...(
                        ['codigoFabricante', 'codigoNoFabricante'] as const
                      ).map((campo) => ({
                        [campo]: {
                          contains: query.search,
                          mode: 'insensitive' as const,
                        },
                      })),
                    ]),
              ],
            }
          : {}),
      };
      const sortField =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? query.sortBy
          : 'descricao';
      const [data, total] = await Promise.all([
        tx.produto.findMany({
          where,
          include: PRODUTO_INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: query.sortOrder },
        }),
        tx.produto.count({ where }),
      ]);
      if (!query.comSaldo) return buildPaginatedResult(data, total, query);

      // Saldo da página, numa consulta só: mesma regra do preço do item no
      // orçamento (OrcamentosService.precoProduto) — armazéns de revenda,
      // disponível ou, na falta dele, o saldo.
      const estoque = await tx.estoque.findMany({
        where: {
          empresaId,
          produtoId: { in: data.map((p) => p.id) },
          deletedAt: null,
          armazem: { revenda: true },
        },
        select: { produtoId: true, saldo: true, disponivel: true },
      });
      const saldo = new Map<string, number>();
      for (const e of estoque) {
        saldo.set(
          e.produtoId,
          (saldo.get(e.produtoId) ?? 0) + (e.disponivel ?? e.saldo),
        );
      }
      return buildPaginatedResult(
        data.map((p) => ({ ...p, saldoEstoque: saldo.get(p.id) ?? 0 })),
        total,
        query,
      );
    });
  }

  /**
   * Preço de venda do produto em cada tabela de preço ativa — a aba Preços do
   * detalhe. Tabela e item precisam estar ativos.
   *
   * Cada linha leva a regra de desconto que vale naquela tabela, na mesma
   * precedência do orçamento (`resolverRegrasDescontoDosItens`): produto
   * (B1_XDESC) → item da tabela (DA1_XDESC) → categoria → padrão da empresa.
   * Produto antes da tabela desde 2026-10-13 (decisão do usuário).
   */
  precos(empresaId: string, produtoId: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const regraSelect = {
        select: {
          id: true,
          codigoErp: true,
          descricao: true,
          percDescontoMaximo: true,
        },
      };
      const [itens, produto, padrao] = await Promise.all([
        tx.tabelaPrecoItem.findMany({
          where: {
            empresaId,
            produtoId,
            ativo: true,
            deletedAt: null,
            tabelaPreco: { is: { ativo: true, deletedAt: null } },
          },
          select: {
            id: true,
            preco: true,
            tabelaPreco: {
              select: { id: true, codigoErp: true, descricao: true },
            },
            regraDesconto: regraSelect,
          },
          orderBy: { tabelaPreco: { descricao: 'asc' } },
        }),
        tx.produto.findFirst({
          where: { id: produtoId, empresaId },
          select: {
            regraDesconto: regraSelect,
            categoria: { select: { regraDesconto: regraSelect } },
          },
        }),
        tx.regraDesconto.findFirst({
          where: { empresaId, padrao: true, ativo: true, deletedAt: null },
          ...regraSelect,
        }),
      ]);

      // Sem regra no produto nem no item da tabela: categoria, depois padrão.
      const herdada = produto?.categoria?.regraDesconto
        ? {
            regra: produto.categoria.regraDesconto,
            origem: 'categoria' as const,
          }
        : padrao
          ? { regra: padrao, origem: 'padrao' as const }
          : { regra: null, origem: null };

      return {
        data: itens.map((i) => {
          const { regra, origem } = produto?.regraDesconto
            ? { regra: produto.regraDesconto, origem: 'produto' as const }
            : i.regraDesconto
              ? { regra: i.regraDesconto, origem: 'tabela' as const }
              : herdada;
          return {
            id: i.id,
            preco: i.preco,
            tabela: i.tabelaPreco,
            regraDesconto: regra,
            regraDescontoOrigem: origem,
          };
        }),
      };
    });
  }

  /**
   * Opções dos filtros da listagem de produtos. Vive nesta rota para que
   * consultar o catálogo não exija permissão adicional nos cadastros de
   * Categorias ou Fornecedores.
   */
  opcoesFiltro(empresaId: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const [categorias, fabricantes] = await Promise.all([
        tx.categoria.findMany({
          where: {
            empresaId,
            categoriaPaiId: null,
            deletedAt: null,
            produtos: { some: { empresaId, deletedAt: null } },
          },
          select: { id: true, codigoErp: true, descricao: true },
          orderBy: [{ descricao: 'asc' }, { codigoErp: 'asc' }],
        }),
        tx.fornecedor.findMany({
          where: {
            empresaId,
            deletedAt: null,
            produtos: { some: { empresaId, deletedAt: null } },
          },
          select: {
            id: true,
            codigoErp: true,
            razaoSocial: true,
            nomeFantasia: true,
          },
          orderBy: [{ nomeFantasia: 'asc' }, { razaoSocial: 'asc' }],
        }),
      ]);

      return { categorias, fabricantes };
    });
  }

  async findOne(empresaId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const produto = await tx.produto.findFirst({
        where: { id, empresaId, deletedAt: null },
        include: PRODUTO_INCLUDE,
      });
      if (!produto) throw new NotFoundException('Produto não encontrado');
      return produto;
    });
  }

  create(empresaId: string, user: AuthenticatedUser, input: ProdutoCreate) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      return tx.produto.create({
        data: {
          ...(this.limpar(input) as object),
          empresaId,
          createdBy: user.id,
          updatedBy: user.id,
        } as never,
        include: PRODUTO_INCLUDE,
      });
    });
  }

  async update(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: ProdutoUpdate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const produto = await tx.produto.findFirst({
        where: { id, empresaId, deletedAt: null },
      });
      if (!produto) throw new NotFoundException('Produto não encontrado');

      const dados = this.limpar(input);

      // A tela manda o formulário inteiro, então só interessa o que o usuário
      // de fato mudou — comparar com o que está gravado evita recusar um
      // "salvar" que nem tocou nos campos do ERP.
      if (produto.chave) {
        const bloqueados = CAMPOS_DO_ERP.filter(
          (campo) =>
            dados[campo] !== undefined &&
            dados[campo] !== (produto as Record<string, unknown>)[campo],
        );
        if (bloqueados.length > 0) {
          throw new BadRequestException(
            `Este produto vem do ERP (chave ${produto.chave}). ` +
              `Altere no ERP — o próximo import sobrescreveria o que for ` +
              `mudado aqui em: ${bloqueados.join(', ')}.`,
          );
        }
      }

      return tx.produto.update({
        where: { id },
        data: {
          ...(dados as object),
          // Digitado na tela: deixa de ser o peso calculado do CT-e.
          ...(dados.pesoBruto !== undefined &&
          dados.pesoBruto !== produto.pesoBruto
            ? {
                pesoBrutoOrigem: null,
                pesoBrutoErro: null,
                // Só o produto do ERP é enviado, e nunca para zerar o de lá.
                pesoBrutoErp:
                  produto.chave && dados.pesoBruto ? 'pendente' : null,
                pesoBrutoAlteradoEm: new Date(),
              }
            : {}),
          updatedBy: user.id,
        } as never,
        include: PRODUTO_INCLUDE,
      });
    });
  }

  async remove(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const produto = await tx.produto.findFirst({
        where: { id, empresaId, deletedAt: null },
      });
      if (!produto) throw new NotFoundException('Produto não encontrado');
      // Excluir um produto do ERP aqui não resolveria nada: o próximo import
      // recria pela mesma `chave`. A baixa é no ERP, que então manda a
      // exclusão pela integração.
      if (produto.chave) {
        throw new BadRequestException(
          `Este produto vem do ERP (chave ${produto.chave}) e o import o recriaria. ` +
            'Exclua no ERP.',
        );
      }
      return tx.produto.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: user.id, ativo: false },
      });
    });
  }

  async setFoto(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    filename: string,
    originalname: string,
  ) {
    // Antes da transação: o arquivo já está em disco, e redimensionar não
    // precisa segurar a conexão do banco.
    const miniaturaUrl = await gerarMiniaturaProduto(filename);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const produto = await tx.produto.findFirst({
        where: { id, empresaId, deletedAt: null },
      });
      if (!produto) {
        void apagarArquivosDaFoto(
          produtoFotoPublicPath(filename),
          miniaturaUrl,
        );
        throw new NotFoundException('Produto não encontrado');
      }
      const ultima = await tx.produtoFoto.findFirst({
        where: { produtoId: id, empresaId },
        orderBy: { ordem: 'desc' },
      });
      await tx.produtoFoto.create({
        data: {
          empresaId,
          produtoId: id,
          url: produtoFotoPublicPath(filename),
          miniaturaUrl,
          nomeArquivo: basename(originalname.replaceAll('\\', '/')).slice(
            0,
            255,
          ),
          principal: !ultima,
          ordem: (ultima?.ordem ?? -1) + 1,
          createdBy: user.id,
        },
      });
      return tx.produto.findUniqueOrThrow({
        where: { id },
        include: PRODUTO_INCLUDE,
      });
    });
  }

  /**
   * Mesma gravação do upload da tela, mas a partir de um arquivo que já está
   * em disco — é o caminho do anexo do assistente.
   *
   * Copia em vez de mover: o anexo tem ciclo de vida próprio e pode ser lido
   * de novo se a gravação for refeita (ver `AgenteAnexosService`).
   */
  async setFotoDeArquivo(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    origem: { caminho: string; nomeOriginal: string; mime: string },
  ) {
    const produto = await this.prisma.withTenant(empresaId, (tx) =>
      tx.produto.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { id: true },
      }),
    );
    if (!produto) throw new NotFoundException('Produto não encontrado');

    if (!existsSync(PRODUTOS_DIR)) mkdirSync(PRODUTOS_DIR, { recursive: true });
    const filename = `${randomUUID()}${extensaoPorMime(origem.mime)}`;
    await copyFile(origem.caminho, join(PRODUTOS_DIR, filename));

    return this.setFoto(empresaId, user, id, filename, origem.nomeOriginal);
  }

  async definirFotoPrincipal(
    empresaId: string,
    user: AuthenticatedUser,
    produtoId: string,
    fotoId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const foto = await tx.produtoFoto.findFirst({
        where: { id: fotoId, produtoId, empresaId },
      });
      if (!foto) throw new NotFoundException('Foto não encontrada');
      await tx.produtoFoto.updateMany({
        where: { produtoId, empresaId, principal: true },
        data: { principal: false },
      });
      await tx.produtoFoto.update({
        where: { id: fotoId },
        data: { principal: true },
      });
      return tx.produto.update({
        where: { id: produtoId },
        data: { updatedBy: user.id },
        include: PRODUTO_INCLUDE,
      });
    });
  }

  async removerFoto(
    empresaId: string,
    user: AuthenticatedUser,
    produtoId: string,
    fotoId: string,
  ) {
    const removida = await this.prisma.withTenant(empresaId, async (tx) => {
      const foto = await tx.produtoFoto.findFirst({
        where: { id: fotoId, produtoId, empresaId },
      });
      if (!foto) throw new NotFoundException('Foto não encontrada');
      await tx.produtoFoto.delete({ where: { id: fotoId } });
      if (foto.principal) {
        const proxima = await tx.produtoFoto.findFirst({
          where: { produtoId, empresaId },
          orderBy: { ordem: 'asc' },
        });
        if (proxima) {
          await tx.produtoFoto.update({
            where: { id: proxima.id },
            data: { principal: true },
          });
        }
      }
      const produto = await tx.produto.update({
        where: { id: produtoId },
        data: { updatedBy: user.id },
        include: PRODUTO_INCLUDE,
      });
      return { produto, url: foto.url, miniaturaUrl: foto.miniaturaUrl };
    });
    await apagarArquivosDaFoto(removida.url, removida.miniaturaUrl);
    return removida.produto;
  }
}
