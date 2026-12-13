import type { TenantTx } from '../../common/prisma/prisma.service';
import { notaDaChave, notasDoCte } from './notas-do-cte';

const chave = (numero: string) =>
  `5126121111111100019155001${numero.padStart(9, '0')}1123456780`;

describe('notas do CT-e', () => {
  it('lê número, série e emitente da chave', () => {
    expect(chave('4567')).toHaveLength(44);
    expect(notaDaChave(chave('4567'))).toEqual({
      emitenteDocumento: '11111111000191',
      serie: '1',
      numero: '4567',
    });
  });

  it('acha a nota de saída, a de entrada, a da Central e mantém a que falta', async () => {
    const chaves = ['1', '2', '3', '4'].map(chave);
    const lista = (linhas: unknown[]) => ({
      findMany: jest.fn().mockResolvedValue(linhas),
    });
    const comum = { dtEmissao: null, vlrBruto: 100 };
    const tx = {
      notaSaida: lista([
        {
          ...comum,
          id: 's',
          chaveNfe: chaves[0],
          entregaSituacao: 'entregue',
          cliente: { razaoSocial: 'CLIENTE' },
          fornecedor: null,
        },
      ]),
      notaEntrada: lista([
        {
          ...comum,
          id: 'e',
          chaveNfe: chaves[1],
          cliente: null,
          fornecedor: { razaoSocial: 'FORNECEDOR' },
        },
      ]),
      documentoRecebido: lista([
        {
          id: 'd',
          chave: chaves[2],
          dtEmissao: null,
          valorTotal: 30,
          emitenteNome: 'EMITENTE',
        },
      ]),
    } as unknown as TenantTx;
    const notas = await notasDoCte(tx, 'e1', chaves);
    expect(notas.map((n) => [n.origem, n.id, n.parceiro, n.valor])).toEqual([
      ['saida', 's', 'CLIENTE', 100],
      ['entrada', 'e', 'FORNECEDOR', 100],
      ['central', 'd', 'EMITENTE', 30],
      [null, null, null, null],
    ]);
    expect(notas[3].numero).toBe('4');
  });
});
