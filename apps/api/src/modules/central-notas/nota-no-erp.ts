import type { NotaNoErp } from '@plataforma/contracts';
import type { TenantTx } from '../../common/prisma/prisma.service';
import { lerParcelas } from '../integracao/notas-entrada/parcelas-nota-entrada';

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Códigos distintos e não vazios. */
const distintos = (codigos: (string | null)[]) => [
  ...new Set(codigos.filter((c): c is string => !!c)),
];

const porCodigo = (
  linhas: { codigoErp: string | null; descricao: string }[],
) => {
  const mapa = new Map(linhas.map((l) => [l.codigoErp, l.descricao]));
  return (codigo: string | null) =>
    codigo ? { codigo, descricao: mapa.get(codigo) ?? null } : null;
};

/**
 * A nota de entrada como o ERP devolveu, para o detalhe da Central (usuário,
 * 2026-12-13): TES, natureza, financeiro, impostos e o produto de cada item.
 * TES, natureza e centro de custo são gravados como código; a descrição vem do
 * cadastro, quando ele já foi carregado.
 */
export async function notaNoErp(
  tx: TenantTx,
  empresaId: string,
  id: string | null,
): Promise<NotaNoErp | null> {
  if (!id) return null;
  const nota = await tx.notaEntrada.findFirst({
    where: { id, empresaId, deletedAt: null },
    include: {
      condicaoPagamento: { select: { codigoErp: true, descricao: true } },
      itens: {
        where: { deletedAt: null, ativo: true },
        orderBy: { item: 'asc' },
        include: {
          produto: { select: { codigoErp: true, descricao: true } },
          armazem: { select: { codigoErp: true, descricao: true } },
        },
      },
    },
  });
  if (!nota) return null;

  const cadastro = (codigos: string[]) => ({
    where: { empresaId, deletedAt: null, codigoErp: { in: codigos } },
    select: { codigoErp: true, descricao: true },
  });
  const tes = porCodigo(
    await tx.tes.findMany(cadastro(distintos(nota.itens.map((i) => i.tes)))),
  );
  const centro = porCodigo(
    await tx.centroCusto.findMany(
      cadastro(distintos(nota.itens.map((i) => i.centroCusto))),
    ),
  );
  const parcelas = lerParcelas(nota.parcelas);
  const daParcela = distintos((parcelas ?? []).map((p) => p.natureza));
  const natureza = porCodigo(
    await tx.natureza.findMany(
      cadastro(distintos([nota.natureza, ...daParcela])),
    ),
  );

  // O código no fornecedor (SA5) ou no cliente, na devolução (SA7).
  const produtos = distintos(nota.itens.map((i) => i.produtoId));
  const amarracoes =
    produtos.length && (nota.fornecedorId || nota.clienteId)
      ? await tx.amarracaoProduto.findMany({
          where: {
            empresaId,
            deletedAt: null,
            ativo: true,
            produtoId: { in: produtos },
            ...(nota.fornecedorId
              ? { tipo: 'fornecedor', fornecedorId: nota.fornecedorId }
              : { tipo: 'cliente', clienteId: nota.clienteId }),
          },
          select: { produtoId: true, codigoParceiro: true },
          orderBy: { codigoParceiro: 'asc' },
        })
      : [];
  const codigosParceiro = new Map<string, string[]>();
  for (const a of amarracoes) {
    codigosParceiro.set(a.produtoId, [
      ...(codigosParceiro.get(a.produtoId) ?? []),
      a.codigoParceiro,
    ]);
  }

  return {
    id: nota.id,
    dtEntrada: dia(nota.dtEntrada),
    condicaoPagamento: nota.condicaoPagamento && {
      codigo: nota.condicaoPagamento.codigoErp ?? '',
      descricao: nota.condicaoPagamento.descricao,
    },
    // A natureza costuma estar só no título: vale a dele quando é uma só.
    natureza: natureza(
      nota.natureza ?? (daParcela.length === 1 ? daParcela[0] : null),
    ),
    geraDuplicata: nota.geraDuplicata,
    duplicata: nota.duplicata,
    parcelas:
      parcelas?.map((p) => ({ ...p, natureza: natureza(p.natureza) })) ?? null,
    vlrBruto: nota.vlrBruto,
    vlrIcms: nota.vlrIcms,
    vlrIcmsSt: nota.vlrIcmsSt,
    vlrIpi: nota.vlrIpi,
    vlrFrete: nota.vlrFrete,
    vlrDesconto: nota.vlrDesconto,
    itens: nota.itens.map((i) => ({
      id: i.id,
      item: i.item,
      produto: i.produto,
      codigoParceiro:
        (i.produtoId && codigosParceiro.get(i.produtoId)?.join(', ')) || null,
      tes: tes(i.tes),
      cfop: i.cfop,
      centroCusto: centro(i.centroCusto),
      armazem: i.armazem && {
        codigo: i.armazem.codigoErp ?? '',
        descricao: i.armazem.descricao,
      },
      pedidoCompra: i.pedidoCompra,
      itemPedidoCompra: i.itemPedidoCompra,
      quantidade: i.quantidade,
      vlrUnitario: i.vlrUnitario,
      vlrTotal: i.vlrTotal,
      vlrIcms: i.vlrIcms,
      vlrIcmsSt: i.vlrIcmsSt,
      vlrIpi: i.vlrIpi,
    })),
  };
}
