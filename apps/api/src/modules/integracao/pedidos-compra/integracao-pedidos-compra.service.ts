import { Injectable, NotFoundException } from '@nestjs/common';
import {
  PrismaService,
  Prisma,
  type TenantTx,
} from '../../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import type {
  IntegracaoLoteResultado,
  IntegracaoPedidoCompra,
  IntegracaoPedidoCompraCreate,
  IntegracaoPedidoCompraItem,
  IntegracaoPedidoCompraLoteItem,
  IntegracaoPedidoCompraQuery,
} from '@plataforma/contracts';
import { autorIntegracao } from '../common/autor-integracao';
import { camposDaDecisao, decidirUpsert } from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';
import { criarFilhos, sincronizarFilhos } from '../common/sincronizar-filhos';

const INCLUDE = {
  fornecedor: { select: { chave: true } },
  condicaoPagamento: { select: { chave: true } },
  itens: {
    orderBy: { item: 'asc' },
    include: {
      produto: { select: { chave: true } },
      armazem: { select: { chave: true } },
      centroCusto: { select: { chave: true } },
    },
  },
} satisfies Prisma.PedidoCompraInclude;
type PedidoComRelacoes = Prisma.PedidoCompraGetPayload<{
  include: typeof INCLUDE;
}>;

type Situacao = 'aberto' | 'parcial' | 'atendido';

/** Em aberto no item: zero quando eliminado por resíduo ou encerrado. */
export function saldoDoItem(i: {
  quantidade: number;
  quantidadeEntregue: number;
  residuo: boolean;
  encerrado: boolean;
}): number {
  if (i.residuo || i.encerrado) return 0;
  return Math.max(0, i.quantidade - i.quantidadeEntregue);
}

/**
 * Situação do pedido pelos itens vivos: nada em aberto = atendido; algo em
 * aberto com algo já entregue = parcial; o resto, aberto.
 */
export function situacaoDoPedido(
  itens: Array<{ saldo: number; quantidadeEntregue: number }>,
): Situacao {
  if (itens.length === 0) return 'aberto';
  const emAberto = itens.some((i) => i.saldo > 0);
  if (!emAberto) return 'atendido';
  return itens.some((i) => i.quantidadeEntregue > 0) ? 'parcial' : 'aberto';
}

/**
 * Pedido de compra (SC7) — Central de Notas, fase 1c. Espelho do ERP com o
 * mesmo ciclo das notas de entrada: `POST` = upsert por chave com os itens
 * casados pela chave de cada um (`sincronizarFilhos`), `PUT` em lote,
 * `DELETE` = soft delete. Sem `PATCH`: o mapeador manda o pedido inteiro.
 */
@Injectable()
export class IntegracaoPedidosCompraService {
  constructor(private readonly prisma: PrismaService) {}

  private paraLeitura(row: PedidoComRelacoes): IntegracaoPedidoCompra {
    return {
      id: row.id,
      chave: row.chave ?? '',
      codigoErp: row.codigoErp,
      numero: row.numero,
      fornecedorChave: row.fornecedor?.chave ?? null,
      condicaoChave: row.condicaoPagamento?.chave ?? null,
      dtEmissao: row.dtEmissao,
      liberado: row.liberado,
      observacao: row.observacao,
      situacao: row.situacao as Situacao,
      vlrTotal: row.vlrTotal,
      ativo: row.ativo,
      itens: row.itens.map((i) => ({
        delete: false,
        chave: i.chave ?? '',
        item: i.item,
        produtoChave: i.produto?.chave ?? null,
        armazemChave: i.armazem?.chave ?? null,
        centroCustoChave: i.centroCusto?.chave ?? null,
        quantidade: i.quantidade,
        quantidadeEntregue: i.quantidadeEntregue,
        precoUnitario: i.precoUnitario,
        vlrTotal: i.vlrTotal,
        dtEntrega: i.dtEntrega,
        residuo: i.residuo,
        encerrado: i.encerrado,
        ativo: i.ativo,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  findAll(empresaId: string, query: IntegracaoPedidoCompraQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where: Prisma.PedidoCompraWhereInput = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.fornecedorChave
          ? { fornecedor: { chave: query.fornecedorChave } }
          : {}),
        ...(query.search
          ? { numero: { contains: query.search, mode: 'insensitive' } }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.pedidoCompra.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { chave: 'asc' },
        }),
        tx.pedidoCompra.count({ where }),
      ]);
      return buildPaginatedResult(
        data.map((r) => this.paraLeitura(r)),
        total,
        query,
      );
    });
  }

  findOne(empresaId: string, chave: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.pedidoCompra.findFirst({
        where: { empresaId, chave, deletedAt: null },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException('Pedido de compra não encontrado');
      return this.paraLeitura(row);
    });
  }

  /** Chave → id; vazia, nula. Inexistente: 404 com o nome do campo. */
  private async resolver(
    codigo: string | null | undefined,
    campo: string,
    finder: (chave: string) => Promise<{ id: string } | null>,
  ): Promise<string | null> {
    if (!codigo) return null;
    const row = await finder(codigo);
    if (!row)
      throw new NotFoundException(`${campo} '${codigo}' não encontrado`);
    return row.id;
  }

  private montarItens(
    tx: TenantTx,
    empresaId: string,
    itens: IntegracaoPedidoCompraItem[],
  ) {
    const onde = { empresaId, deletedAt: null };
    return Promise.all(
      itens.map(async (item) => {
        const produtoId = await this.resolver(
          item.produtoChave,
          'itens[].produtoChave',
          (chave) =>
            tx.produto.findFirst({
              where: { ...onde, chave },
              select: { id: true },
            }),
        );
        // Armazém e centro de custo são informativos no espelho: inexistente
        // na plataforma, o item fica sem eles e o pedido entra — mesma regra
        // do armazém na nota de entrada (28/09/2026).
        const armazem = item.armazemChave
          ? await tx.armazem.findFirst({
              where: { ...onde, chave: item.armazemChave },
              select: { id: true },
            })
          : null;
        const centroCusto = item.centroCustoChave
          ? await tx.centroCusto.findFirst({
              where: { ...onde, chave: item.centroCustoChave },
              select: { id: true },
            })
          : null;
        return {
          delete: item.delete,
          empresaId,
          chave: item.chave,
          item: item.item ?? null,
          produtoId,
          armazemId: armazem?.id ?? null,
          centroCustoId: centroCusto?.id ?? null,
          quantidade: item.quantidade,
          quantidadeEntregue: item.quantidadeEntregue,
          precoUnitario: item.precoUnitario,
          vlrTotal: item.vlrTotal,
          dtEntrega: item.dtEntrega ?? null,
          residuo: item.residuo,
          encerrado: item.encerrado,
          saldo: saldoDoItem(item),
          ativo: item.ativo,
        };
      }),
    );
  }

  /**
   * Total e situação saem dos itens **gravados** (não só dos que vieram):
   * o item que não veio no envio não mudou, e continua contando.
   */
  private async recalcular(tx: TenantTx, id: string) {
    const itens = await tx.pedidoCompraItem.findMany({
      where: { pedidoCompraId: id, deletedAt: null, ativo: true },
      select: { saldo: true, quantidadeEntregue: true, vlrTotal: true },
    });
    return tx.pedidoCompra.update({
      where: { id },
      data: {
        situacao: situacaoDoPedido(itens),
        vlrTotal: itens.reduce((s, i) => s + i.vlrTotal, 0),
      },
      include: INCLUDE,
    });
  }

  async create(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoPedidoCompraCreate,
  ) {
    return (await this.upsert(empresaId, apiKeyId, input)).registro;
  }

  upsert(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoPedidoCompraCreate,
  ) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.pedidoCompra.findFirst({
        where: { empresaId, chave: input.chave },
      });
      const decisao = decidirUpsert(existente);
      const onde = { empresaId, deletedAt: null };
      const fornecedorId = await this.resolver(
        input.fornecedorChave,
        'fornecedorChave',
        (chave) =>
          tx.fornecedor.findFirst({
            where: { ...onde, chave },
            select: { id: true },
          }),
      );
      const condicaoPagamentoId = await this.resolver(
        input.condicaoChave,
        'condicaoChave',
        (chave) =>
          tx.condicaoPagamento.findFirst({
            where: { ...onde, chave },
            select: { id: true },
          }),
      );
      const itensData = await this.montarItens(tx, empresaId, input.itens);
      const dados = {
        chave: input.chave,
        codigoErp: input.codigoErp ?? null,
        numero: input.numero,
        fornecedorId,
        condicaoPagamentoId,
        dtEmissao: input.dtEmissao ?? null,
        liberado: input.liberado ?? null,
        observacao: input.observacao ?? null,
        ativo: input.ativo,
        updatedBy: autor,
      };

      const salvo =
        decisao === 'criar'
          ? await tx.pedidoCompra.create({
              data: {
                ...dados,
                empresaId,
                createdBy: autor,
                itens: { create: criarFilhos(itensData) },
              },
              select: { id: true },
            })
          : await tx.pedidoCompra.update({
              where: { id: existente!.id },
              data: {
                ...dados,
                ...camposDaDecisao(decisao),
                itens: sincronizarFilhos(
                  { campo: 'pedidoCompraId', id: existente!.id },
                  itensData,
                ),
              },
              select: { id: true },
            });
      const row = await this.recalcular(tx, salvo.id);
      return { registro: this.paraLeitura(row), decisao };
    });
  }

  upsertLote(
    empresaId: string,
    apiKeyId: string,
    registros: IntegracaoPedidoCompraLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as IntegracaoPedidoCompraCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.pedidoCompra.findFirst({
        where: { empresaId, chave, deletedAt: null },
        select: { id: true },
      });
      if (!existente) return;
      await tx.pedidoCompra.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }
}
