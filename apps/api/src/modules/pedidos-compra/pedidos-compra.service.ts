import { Injectable, NotFoundException } from '@nestjs/common';
import type { PedidoCompra, PedidoCompraQuery } from '@plataforma/contracts';
import { type Prisma, PrismaService } from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';

const CABECALHO = {
  fornecedor: { select: { id: true, codigoErp: true, razaoSocial: true } },
  condicaoPagamento: { select: { codigoErp: true, descricao: true } },
} as const;
const ITENS = {
  itens: {
    where: { deletedAt: null },
    orderBy: { item: 'asc' },
    include: {
      produto: {
        select: { id: true, codigoErp: true, descricao: true, unidade: true },
      },
      armazem: { select: { codigoErp: true, descricao: true } },
      centroCusto: { select: { codigoErp: true, descricao: true } },
    },
  },
} as const;

type Cabecalho = Prisma.PedidoCompraGetPayload<{ include: typeof CABECALHO }>;
type ComItens = Prisma.PedidoCompraGetPayload<{
  include: typeof CABECALHO & typeof ITENS;
}>;

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function paraTela(r: Cabecalho): PedidoCompra {
  return {
    id: r.id,
    chave: r.chave,
    numero: r.numero,
    fornecedor: r.fornecedor,
    condicaoPagamento: r.condicaoPagamento,
    dtEmissao: dia(r.dtEmissao),
    liberado: r.liberado,
    vlrTotal: r.vlrTotal,
    situacao: r.situacao as PedidoCompra['situacao'],
    observacao: r.observacao,
    ativo: r.ativo,
  };
}

const SORT_FIELDS = new Set(['numero', 'dtEmissao', 'vlrTotal', 'situacao']);

/** Consulta dos pedidos de compra (espelho da SC7). */
@Injectable()
export class PedidosCompraService {
  constructor(private readonly prisma: PrismaService) {}

  listar(empresaId: string, query: PedidoCompraQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where: Prisma.PedidoCompraWhereInput = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.fornecedorId ? { fornecedorId: query.fornecedorId } : {}),
        ...(query.situacao ? { situacao: query.situacao } : {}),
        ...(query.search
          ? {
              OR: [
                { numero: { contains: query.search, mode: 'insensitive' } },
                {
                  fornecedor: {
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
      const campo =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? query.sortBy
          : 'dtEmissao';
      const ordem = query.sortBy ? (query.sortOrder ?? 'asc') : 'desc';
      const [rows, total] = await Promise.all([
        tx.pedidoCompra.findMany({
          where,
          include: CABECALHO,
          orderBy: [{ [campo]: ordem }, { numero: 'desc' }],
          ...paginationToSkipTake(query),
        }),
        tx.pedidoCompra.count({ where }),
      ]);
      return buildPaginatedResult(rows.map(paraTela), total, query);
    });
  }

  detalhar(empresaId: string, id: string): Promise<PedidoCompra> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const r: ComItens | null = await tx.pedidoCompra.findFirst({
        where: { id, empresaId, deletedAt: null },
        include: { ...CABECALHO, ...ITENS },
      });
      if (!r) throw new NotFoundException('Pedido de compra não encontrado');
      return {
        ...paraTela(r),
        itens: r.itens.map((i) => ({
          id: i.id,
          item: i.item,
          produto: i.produto,
          armazem: i.armazem,
          centroCusto: i.centroCusto,
          quantidade: i.quantidade,
          quantidadeEntregue: i.quantidadeEntregue,
          saldo: i.saldo,
          precoUnitario: i.precoUnitario,
          vlrTotal: i.vlrTotal,
          dtEntrega: dia(i.dtEntrega),
          residuo: i.residuo,
          encerrado: i.encerrado,
        })),
      };
    });
  }
}
