import type { NotaTransportada, SituacaoEntrega } from '@plataforma/contracts';
import type { TenantTx } from '../../common/prisma/prisma.service';

const semZeros = (v: string) => v.replace(/^0+(?=.)/, '');

/** Número e série dentro da chave de acesso: valem mesmo sem a nota aqui. */
export function notaDaChave(chave: string) {
  return {
    emitenteDocumento: chave.slice(6, 20),
    serie: semZeros(chave.slice(22, 25)),
    numero: semZeros(chave.slice(25, 34)),
  };
}

/**
 * As NF-e que o CT-e transporta, com o que a plataforma sabe de cada uma: a
 * nota de saída (frete de venda), a de entrada (frete de compra já lançado) ou
 * o próprio documento na Central (compra ainda não lançada). A que não está
 * aqui aparece só com o número, para não sumir da conferência.
 */
export async function notasDoCte(
  tx: TenantTx,
  empresaId: string,
  chaves: string[],
): Promise<NotaTransportada[]> {
  if (chaves.length === 0) return [];
  const where = { empresaId, deletedAt: null };
  const parceiro = { select: { razaoSocial: true } };
  const saidas = await tx.notaSaida.findMany({
    where: { ...where, chaveNfe: { in: chaves } },
    select: {
      id: true,
      chaveNfe: true,
      dtEmissao: true,
      vlrBruto: true,
      entregaSituacao: true,
      cliente: parceiro,
      fornecedor: parceiro,
    },
  });
  const entradas = await tx.notaEntrada.findMany({
    where: { ...where, chaveNfe: { in: chaves } },
    select: {
      id: true,
      chaveNfe: true,
      dtEmissao: true,
      vlrBruto: true,
      cliente: parceiro,
      fornecedor: parceiro,
    },
  });
  const documentos = await tx.documentoRecebido.findMany({
    where: { ...where, chave: { in: chaves } },
    select: {
      id: true,
      chave: true,
      dtEmissao: true,
      valorTotal: true,
      emitenteNome: true,
    },
  });
  return chaves.map((chave): NotaTransportada => {
    const { numero, serie } = notaDaChave(chave);
    const base = { chave, numero, serie };
    const saida = saidas.find((n) => n.chaveNfe === chave);
    if (saida) {
      return {
        ...base,
        origem: 'saida',
        id: saida.id,
        parceiro: (saida.cliente ?? saida.fornecedor)?.razaoSocial ?? null,
        dtEmissao: saida.dtEmissao?.toISOString() ?? null,
        valor: saida.vlrBruto,
        entregaSituacao: saida.entregaSituacao as SituacaoEntrega | null,
      };
    }
    const entrada = entradas.find((n) => n.chaveNfe === chave);
    if (entrada) {
      return {
        ...base,
        origem: 'entrada',
        id: entrada.id,
        parceiro: (entrada.fornecedor ?? entrada.cliente)?.razaoSocial ?? null,
        dtEmissao: entrada.dtEmissao?.toISOString() ?? null,
        valor: entrada.vlrBruto,
        entregaSituacao: null,
      };
    }
    const doc = documentos.find((d) => d.chave === chave);
    return {
      ...base,
      origem: doc ? 'central' : null,
      id: doc?.id ?? null,
      parceiro: doc?.emitenteNome ?? null,
      dtEmissao: doc?.dtEmissao?.toISOString() ?? null,
      valor: doc?.valorTotal ?? null,
      entregaSituacao: null,
    };
  });
}
