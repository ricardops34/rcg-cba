import type { TenantTx } from '../../common/prisma/prisma.service';
import { ctesPorChave } from './ctes-da-nota';

const A = 'a'.repeat(44);
const B = 'b'.repeat(44);

describe('ctesPorChave', () => {
  it('liga o CT-e a cada nota pedida que ele transporta', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        chave: 'c1',
        numero: '10',
        dtEmissao: new Date('2026-12-10'),
        emitenteNome: 'T',
        documentosReferenciados: [A, 'outra'],
      },
      {
        chave: 'c2',
        numero: '11',
        dtEmissao: null,
        emitenteNome: 'T',
        documentosReferenciados: [A],
      },
    ]);
    const tx = { documentoRecebido: { findMany } } as unknown as TenantTx;
    const mapa = await ctesPorChave(tx, 'e1', [A, B, null]);
    expect(mapa.get(A)?.map((c) => c.numero)).toEqual(['10', '11']);
    expect(mapa.has(B)).toBe(false);
    expect(mapa.has('outra')).toBe(false);
  });

  it('sem chave não consulta', async () => {
    const findMany = jest.fn();
    const tx = { documentoRecebido: { findMany } } as unknown as TenantTx;
    expect((await ctesPorChave(tx, 'e1', [null])).size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });
});
