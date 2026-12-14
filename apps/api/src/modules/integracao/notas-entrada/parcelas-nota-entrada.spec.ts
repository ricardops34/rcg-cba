import { integracaoNotaEntradaCreateSchema } from '@plataforma/contracts';
import { Prisma } from '../../../common/prisma/prisma.service';
import {
  parcelasDaIntegracao,
  parcelasParaGravar,
} from './parcelas-nota-entrada';

const ler = (parcelas?: unknown) =>
  integracaoNotaEntradaCreateSchema.parse({
    chave: 'X',
    codigoErp: 'X',
    numero: '1',
    ...(parcelas === undefined ? {} : { parcelas }),
  }).parcelas;

describe('parcelas da nota de entrada', () => {
  it('grava o que o ERP manda e devolve igual', () => {
    const gravadas = parcelasParaGravar(
      ler([
        {
          parcela: '01',
          vencimento: '2026-12-26',
          vencimentoReal: '2026-12-28',
          valor: 100.5,
          saldo: 0,
          dtBaixa: '2026-12-28',
          natureza: '20101',
        },
      ]),
    );
    expect(gravadas).toEqual([
      {
        parcela: '01',
        vencimento: '2026-12-26',
        vencimentoReal: '2026-12-28',
        valor: 100.5,
        saldo: 0,
        dtBaixa: '2026-12-28',
        natureza: '20101',
      },
    ]);
    const lidas = parcelasDaIntegracao(gravadas as Prisma.JsonValue);
    expect(parcelasParaGravar(lidas)).toEqual(gravadas);
  });

  it('parcela única: número vazio e campos ausentes', () => {
    expect(parcelasParaGravar(ler([{ parcela: '', natureza: '' }]))).toEqual([
      {
        parcela: '',
        vencimento: null,
        vencimentoReal: null,
        valor: 0,
        saldo: 0,
        dtBaixa: null,
        natureza: null,
      },
    ]);
  });

  it('lista vazia é "sem título"; omitida é "o ERP não informa"', () => {
    expect(parcelasParaGravar(ler([]))).toEqual([]);
    expect(parcelasParaGravar(ler())).toBe(Prisma.DbNull);
  });
});
