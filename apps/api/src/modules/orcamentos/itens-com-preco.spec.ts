import { BadRequestException } from '@nestjs/common';
import type { TenantTx } from '../../common/prisma/prisma.service';
import { garantirItensComPreco } from './calcular-itens-orcamento';

/** Orçamento da plataforma não leva item sem preço (decisão de 01/12/2026). */
describe('garantirItensComPreco', () => {
  const tx = {
    produto: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { codigoErp: '1216000009', descricao: 'ODIM -RODO PLASTICO' },
        ]),
    },
  } as unknown as TenantTx;

  it('aceita item com preço na tabela e preço unitário', async () => {
    await expect(
      garantirItensComPreco(tx, 'e1', [
        { produtoId: 'p1', vlrTabela: 82.68, vlrUnitario: 82.68 },
      ]),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['sem preço na tabela', { vlrTabela: null, vlrUnitario: 10 }],
    ['preço de tabela zero', { vlrTabela: 0, vlrUnitario: 10 }],
    ['preço unitário zero', { vlrTabela: 10, vlrUnitario: 0 }],
  ])('recusa item %s, dizendo qual é', async (_caso, precos) => {
    const promessa = garantirItensComPreco(tx, 'e1', [
      { produtoId: 'p1', vlrTabela: 82.68, vlrUnitario: 82.68 },
      { produtoId: 'p2', ...precos },
    ]);
    await expect(promessa).rejects.toBeInstanceOf(BadRequestException);
    await expect(promessa).rejects.toThrow('1216000009 — ODIM -RODO PLASTICO');
  });
});
