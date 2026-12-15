import { Prisma } from '@prisma/client';
import {
  ENTREGA_EM_ABERTO,
  ORDEM_ATENCAO_ENTREGA,
  type EntregaPedido,
  type SituacaoEntrega,
} from '@plataforma/contracts';
import type { QuemEntrega, Transporte } from '../rastreio/entrega';
import type { TenantTx } from '../../common/prisma/prisma.service';

export type NotaDoPedido = {
  orcamentoId: string;
  notaId: string;
  situacao: SituacaoEntrega | null;
  transportadora: string | null;
};

/**
 * Notas de saída dos pedidos, com quem entrega cada uma. O ERP manda número,
 * série e emissão (`notasErp`); a nota é achada por eles no mesmo cliente, sem
 * olhar os zeros à esquerda (o histórico importado grava sem).
 *
 * Um dos dois filtros é obrigatório: sem nenhum, leria a base inteira.
 */
export function notasDosPedidos(
  tx: TenantTx,
  empresaId: string,
  filtro: { ids: string[] } | { situacoes: SituacaoEntrega[] },
): Promise<NotaDoPedido[]> {
  const lista = 'ids' in filtro ? filtro.ids : filtro.situacoes;
  if (lista.length === 0) return Promise.resolve([]);
  const recorte =
    'ids' in filtro
      ? Prisma.sql`o."id" IN (${Prisma.join(lista)})`
      : Prisma.sql`n."entregaSituacao" IN (${Prisma.join(lista)})`;
  return tx.$queryRaw<NotaDoPedido[]>`
    SELECT DISTINCT o."id" AS "orcamentoId", n."id" AS "notaId",
           n."entregaSituacao" AS "situacao",
           n."transportadoraNome" AS "transportadora"
      FROM "orcamentos" o
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(o."notasErp") = 'array' THEN o."notasErp" ELSE '[]'::jsonb END
      ) e
      JOIN "notas_saida" n
        ON n."empresaId" = o."empresaId"
       AND n."clienteId" = o."clienteId"
       AND n."deletedAt" IS NULL
       AND ltrim(n."numero", '0') = ltrim(e->>'numero', '0')
       AND to_char(n."dtEmissao", 'YYYY-MM-DD') = e->>'emissao'
       AND (COALESCE(e->>'serie', '') = '' OR n."serie" = e->>'serie')
     WHERE o."empresaId" = ${empresaId}
       AND o."deletedAt" IS NULL
       AND ${recorte}
  `;
}

/**
 * Hora da emissão, que só existe no XML (`dhEmi`; o ERP manda só o dia). O
 * recorte é feito no banco para não trazer o XML inteiro, e o fuso sai: vale a
 * hora local de quem emitiu.
 */
export async function horasDeEmissao(
  tx: TenantTx,
  empresaId: string,
  notaIds: string[],
): Promise<Map<string, string>> {
  if (notaIds.length === 0) return new Map();
  const linhas = await tx.$queryRaw<{ notaId: string; em: string | null }[]>`
    SELECT x."notaSaidaId" AS "notaId",
           substring(x."conteudo" from '<dhEmi>([0-9-]{10}T[0-9:]{8})') AS "em"
      FROM "nota_saida_xml" x
     WHERE x."empresaId" = ${empresaId}
       AND x."notaSaidaId" IN (${Prisma.join(notaIds)})
  `;
  return new Map(linhas.flatMap((l) => (l.em ? [[l.notaId, l.em]] : [])));
}

type TransporteDaNota = {
  entregaSituacao: string | null;
  transportadoraNome: string | null;
  transportadoraDocumento: string | null;
};

/**
 * A trilha só aparece quando há o que acompanhar (decisão do usuário,
 * 2026-12-13): rastreio ligado e alguma entrega que não seja própria. Sem
 * nota, ou com a nota sem transportadora, vale a do pedido; sem nenhuma das
 * duas, não aparece.
 */
export function acompanhaEntrega(
  rastreioLigado: boolean,
  notas: TransporteDaNota[],
  pedido: Transporte,
  quemLeva: (t: Transporte) => QuemEntrega,
): boolean {
  if (!rastreioLigado) return false;
  const acompanha = (quem: QuemEntrega) => quem !== null && quem !== 'propria';
  const doPedido = quemLeva(pedido);
  if (notas.length === 0) return acompanha(doPedido);
  return notas.some((n) => {
    if (n.entregaSituacao === 'propria') return false;
    const daNota = quemLeva({
      nome: n.transportadoraNome,
      documento: n.transportadoraDocumento,
    });
    return acompanha(daNota ?? doPedido);
  });
}

/**
 * Nota em aberto que o rastreio não consulta mais, pela idade: a mesma janela
 * de `RastreioService.rastrear`. A tela avisa em vez de mostrar a trilha parada
 * (pedido do usuário, 15/12/2026).
 */
export function foraDoRastreio(
  nota: { entregaSituacao: string | null; dtEmissao: Date | null },
  dias: number,
  agora = new Date(),
): boolean {
  return (
    !!nota.dtEmissao &&
    (ENTREGA_EM_ABERTO as string[]).includes(nota.entregaSituacao ?? '') &&
    nota.dtEmissao.getTime() < agora.getTime() - dias * 86_400_000
  );
}

/**
 * Uma entrega por pedido, para a listagem: com várias notas, vale a que mais
 * pede atenção — o pedido só aparece Entregue quando todas foram.
 */
export function resumirEntrega(
  notas: Pick<NotaDoPedido, 'situacao' | 'transportadora'>[],
  transportadoraDoPedido: string | null,
): EntregaPedido | null {
  for (const situacao of ORDEM_ATENCAO_ENTREGA) {
    const nota = notas.find((n) => n.situacao === situacao);
    if (nota) return { situacao, transportadora: nota.transportadora };
  }
  // Antes de faturar (ou com a nota sem XML): só a transportadora do pedido.
  return transportadoraDoPedido
    ? { situacao: null, transportadora: transportadoraDoPedido }
    : null;
}
