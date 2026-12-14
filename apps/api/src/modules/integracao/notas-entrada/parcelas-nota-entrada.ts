import type { IntegracaoNotaEntradaParcela } from '@plataforma/contracts';
import { Prisma } from '../../../common/prisma/prisma.service';

/** A parcela como fica na coluna `notas_entrada.parcelas` (datas AAAA-MM-DD). */
export type ParcelaGravada = {
  parcela: string;
  vencimento: string | null;
  vencimentoReal: string | null;
  valor: number;
  saldo: number;
  dtBaixa: string | null;
  natureza: string | null;
};

const dia = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : null;

/** O que o ERP mandou, para gravar; omitido ou null = ele não informa. */
export function parcelasParaGravar(
  parcelas: IntegracaoNotaEntradaParcela[] | null | undefined,
): ParcelaGravada[] | typeof Prisma.DbNull {
  if (!parcelas) return Prisma.DbNull;
  return parcelas.map((p) => ({
    parcela: p.parcela,
    vencimento: dia(p.vencimento),
    vencimentoReal: dia(p.vencimentoReal),
    valor: p.valor,
    saldo: p.saldo,
    dtBaixa: dia(p.dtBaixa),
    natureza: p.natureza || null,
  }));
}

export function lerParcelas(
  valor: Prisma.JsonValue | null,
): ParcelaGravada[] | null {
  return Array.isArray(valor) ? (valor as ParcelaGravada[]) : null;
}

const data = (d: string | null) => (d ? new Date(`${d}T00:00:00.000Z`) : null);

/** De volta ao formato da integração, para a leitura pela API. */
export function parcelasDaIntegracao(
  valor: Prisma.JsonValue | null,
): IntegracaoNotaEntradaParcela[] | null {
  return (
    lerParcelas(valor)?.map((p) => ({
      ...p,
      vencimento: data(p.vencimento),
      vencimentoReal: data(p.vencimentoReal),
      dtBaixa: data(p.dtBaixa),
    })) ?? null
  );
}
