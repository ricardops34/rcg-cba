import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AmarracaoProduto,
  AmarracaoProdutoCreate,
  AmarracaoProdutoQuery,
  AmarracaoProdutoUpdate,
} from '@plataforma/contracts';
import { type Prisma, PrismaService } from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';

type Tx = Prisma.TransactionClient;

const PARCEIRO = {
  select: { id: true, codigoErp: true, razaoSocial: true, nomeFantasia: true },
} as const;
const INCLUDE = {
  fornecedor: PARCEIRO,
  cliente: PARCEIRO,
  produto: {
    select: {
      id: true,
      codigoErp: true,
      descricao: true,
      unidade: true,
      segundaUnidade: true,
    },
  },
} as const;
type Linha = Prisma.AmarracaoProdutoGetPayload<{ include: typeof INCLUDE }>;

const SORT_FIELDS: Record<
  string,
  Prisma.AmarracaoProdutoOrderByWithRelationInput
> = {
  codigoParceiro: { codigoParceiro: 'asc' },
  descricaoParceiro: { descricaoParceiro: 'asc' },
  situacaoErp: { situacaoErp: 'asc' },
  updatedAt: { updatedAt: 'asc' },
};

function paraTela(r: Linha): AmarracaoProduto {
  return {
    id: r.id,
    tipo: r.tipo as AmarracaoProduto['tipo'],
    chave: r.chave,
    fornecedor: r.fornecedor,
    cliente: r.cliente,
    produto: r.produto,
    codigoParceiro: r.codigoParceiro,
    descricaoParceiro: r.descricaoParceiro,
    unidadeNfe: r.unidadeNfe as AmarracaoProduto['unidadeNfe'],
    ativo: r.ativo,
    origem: r.origem as AmarracaoProduto['origem'],
    situacaoErp: r.situacaoErp as AmarracaoProduto['situacaoErp'],
    erroErp: r.erroErp,
    alteradoEm: r.alteradoEm.toISOString(),
    enviadoEm: r.enviadoEm?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/**
 * Amarração produto × parceiro na tela (Central de Notas, fase 1b). O que
 * se cria ou altera aqui fica `pendente` até o ERP gravar na SA5/SA7 e
 * confirmar (ver `IntegracaoAmarracoesService`).
 */
@Injectable()
export class AmarracoesProdutoService {
  constructor(private readonly prisma: PrismaService) {}

  listar(empresaId: string, query: AmarracaoProdutoQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where: Prisma.AmarracaoProdutoWhereInput = {
        empresaId,
        deletedAt: null,
        ...(query.tipo ? { tipo: query.tipo } : {}),
        ...(query.fornecedorId ? { fornecedorId: query.fornecedorId } : {}),
        ...(query.clienteId ? { clienteId: query.clienteId } : {}),
        ...(query.produtoId ? { produtoId: query.produtoId } : {}),
        ...(query.situacaoErp ? { situacaoErp: query.situacaoErp } : {}),
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  codigoParceiro: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
                {
                  descricaoParceiro: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
                {
                  produto: {
                    descricao: { contains: query.search, mode: 'insensitive' },
                  },
                },
                {
                  produto: {
                    codigoErp: { contains: query.search, mode: 'insensitive' },
                  },
                },
                {
                  fornecedor: {
                    razaoSocial: {
                      contains: query.search,
                      mode: 'insensitive',
                    },
                  },
                },
                {
                  cliente: {
                    razaoSocial: {
                      contains: query.search,
                      mode: 'insensitive',
                    },
                  },
                },
              ],
            }
          : {}),
      };
      const base = query.sortBy ? SORT_FIELDS[query.sortBy] : undefined;
      const orderBy = base
        ? Object.fromEntries(
            Object.keys(base).map((k) => [k, query.sortOrder ?? 'asc']),
          )
        : { codigoParceiro: 'asc' as const };
      const [rows, total] = await Promise.all([
        tx.amarracaoProduto.findMany({
          where,
          include: INCLUDE,
          orderBy: [orderBy, { id: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.amarracaoProduto.count({ where }),
      ]);
      return buildPaginatedResult(rows.map(paraTela), total, query);
    });
  }

  detalhar(empresaId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) =>
      paraTela(await this.buscar(tx, empresaId, id)),
    );
  }

  private async buscar(tx: Tx, empresaId: string, id: string) {
    const row = await tx.amarracaoProduto.findFirst({
      where: { id, empresaId, deletedAt: null },
      include: INCLUDE,
    });
    if (!row) throw new NotFoundException('Amarração não encontrada');
    return row;
  }

  /**
   * Um código do parceiro aponta para um produto só — é o que a Central usa
   * para achar o produto no XML. Na SA7 (chave sem o código) o cliente tem
   * ainda uma amarração por produto; na SA5 o código está na chave única
   * (X2_UNICO, confirmado pelo usuário em 10/12/2026) e o mesmo produto pode
   * ter vários códigos no fornecedor.
   */
  private async conferirDuplicidade(
    tx: Tx,
    empresaId: string,
    tipo: string,
    parceiro: { fornecedorId: string | null; clienteId: string | null },
    produtoId: string,
    codigoParceiro: string,
    ignorarId?: string,
  ) {
    const base = {
      empresaId,
      tipo,
      deletedAt: null,
      ativo: true,
      fornecedorId: parceiro.fornecedorId,
      clienteId: parceiro.clienteId,
      ...(ignorarId ? { id: { not: ignorarId } } : {}),
    };
    const mesmoProduto =
      tipo === 'cliente'
        ? await tx.amarracaoProduto.findFirst({
            where: { ...base, produtoId },
            select: { codigoParceiro: true },
          })
        : null;
    if (mesmoProduto) {
      throw new ConflictException(
        `Este produto já está amarrado a este parceiro (código ${mesmoProduto.codigoParceiro}).`,
      );
    }
    const mesmoCodigo = await tx.amarracaoProduto.findFirst({
      where: {
        ...base,
        codigoParceiro: { equals: codigoParceiro, mode: 'insensitive' },
      },
      select: { produto: { select: { codigoErp: true, descricao: true } } },
    });
    if (mesmoCodigo) {
      throw new ConflictException(
        `O código ${codigoParceiro} já aponta para o produto ${mesmoCodigo.produto.codigoErp ?? ''} ${mesmoCodigo.produto.descricao}.`.trim(),
      );
    }
  }

  criar(empresaId: string, usuarioId: string, dto: AmarracaoProdutoCreate) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const fornecedorId =
        dto.tipo === 'fornecedor' ? (dto.fornecedorId ?? null) : null;
      const clienteId = dto.tipo === 'cliente' ? (dto.clienteId ?? null) : null;
      if (fornecedorId) {
        const ok = await tx.fornecedor.count({
          where: { id: fornecedorId, empresaId, deletedAt: null },
        });
        if (!ok) throw new BadRequestException('Fornecedor não encontrado');
      }
      if (clienteId) {
        const ok = await tx.cliente.count({
          where: { id: clienteId, empresaId, deletedAt: null },
        });
        if (!ok) throw new BadRequestException('Cliente não encontrado');
      }
      const produto = await tx.produto.findFirst({
        where: { id: dto.produtoId, empresaId, deletedAt: null },
        select: { segundaUnidade: true },
      });
      if (!produto) throw new BadRequestException('Produto não encontrado');
      if (dto.unidadeNfe === '2' && !produto.segundaUnidade) {
        throw new BadRequestException(
          'O produto não tem 2ª unidade no cadastro do ERP.',
        );
      }
      await this.conferirDuplicidade(
        tx,
        empresaId,
        dto.tipo,
        { fornecedorId, clienteId },
        dto.produtoId,
        dto.codigoParceiro,
      );
      const row = await tx.amarracaoProduto.create({
        data: {
          empresaId,
          tipo: dto.tipo,
          fornecedorId,
          clienteId,
          produtoId: dto.produtoId,
          codigoParceiro: dto.codigoParceiro,
          descricaoParceiro: dto.descricaoParceiro ?? null,
          unidadeNfe:
            dto.tipo === 'fornecedor' ? (dto.unidadeNfe ?? '1') : null,
          origem: 'plataforma',
          situacaoErp: 'pendente',
          alteradoEm: new Date(),
          createdBy: usuarioId,
          updatedBy: usuarioId,
        },
        include: INCLUDE,
      });
      return paraTela(row);
    });
  }

  /**
   * Altera o lado do parceiro e devolve a amarração à fila. `alteradoEm` novo
   * é a versão: uma confirmação do ERP feita sobre a leitura antiga dá 409.
   */
  alterar(
    empresaId: string,
    usuarioId: string,
    id: string,
    dto: AmarracaoProdutoUpdate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const atual = await this.buscar(tx, empresaId, id);
      const codigo = dto.codigoParceiro ?? atual.codigoParceiro;
      // Na SA5 o código está na chave: trocar o de uma amarração que já está
      // no ERP seria outra amarração. Antes de ir ao ERP, pode.
      if (
        atual.tipo === 'fornecedor' &&
        atual.chave &&
        codigo !== atual.codigoParceiro
      ) {
        throw new BadRequestException(
          'O código do fornecedor faz parte da chave no ERP. Para usar outro código, inclua uma amarração nova.',
        );
      }
      if (atual.tipo !== 'fornecedor' && dto.unidadeNfe) {
        throw new BadRequestException(
          'Unidade da NF-e só vale para amarração com fornecedor',
        );
      }
      if (dto.unidadeNfe === '2' && !atual.produto.segundaUnidade) {
        throw new BadRequestException(
          'O produto não tem 2ª unidade no cadastro do ERP.',
        );
      }
      if (codigo.toLowerCase() !== atual.codigoParceiro.toLowerCase()) {
        const outro = await tx.amarracaoProduto.findFirst({
          where: {
            empresaId,
            tipo: atual.tipo,
            deletedAt: null,
            ativo: true,
            id: { not: id },
            fornecedorId: atual.fornecedorId,
            clienteId: atual.clienteId,
            codigoParceiro: { equals: codigo, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (outro) {
          throw new ConflictException(
            `O código ${codigo} já aponta para outro produto deste parceiro.`,
          );
        }
      }
      const row = await tx.amarracaoProduto.update({
        where: { id },
        data: {
          codigoParceiro: codigo,
          ...(dto.descricaoParceiro !== undefined
            ? { descricaoParceiro: dto.descricaoParceiro }
            : {}),
          ...(dto.unidadeNfe !== undefined && atual.tipo === 'fornecedor'
            ? { unidadeNfe: dto.unidadeNfe ?? '1' }
            : {}),
          situacaoErp: 'pendente',
          erroErp: null,
          alteradoEm: new Date(),
          updatedBy: usuarioId,
        },
        include: INCLUDE,
      });
      return paraTela(row);
    });
  }

  /**
   * Só a amarração que nunca chegou ao ERP (sem chave) é excluída aqui. A que
   * já está na SA5/SA7 se exclui no ERP — a varredura traz a exclusão.
   */
  excluir(empresaId: string, usuarioId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const atual = await this.buscar(tx, empresaId, id);
      if (atual.chave) {
        throw new ConflictException(
          'Esta amarração já está no ERP: exclua por lá, e a exclusão chega pela integração.',
        );
      }
      await tx.amarracaoProduto.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: usuarioId, ativo: false },
      });
      return { id };
    });
  }
}
