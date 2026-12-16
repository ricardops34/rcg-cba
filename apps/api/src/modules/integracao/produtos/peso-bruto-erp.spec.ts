import { ConflictException } from '@nestjs/common';
import {
  IntegracaoProdutosService,
  pesoBrutoDoErp,
} from './integracao-produtos.service';

const atual = (
  pesoBruto: number | null,
  pesoBrutoOrigem: string | null,
  pesoBrutoErp: string | null,
) => ({ pesoBruto, pesoBrutoOrigem, pesoBrutoErp });

describe('Peso bruto entre a plataforma e o ERP', () => {
  it('zero ou ausente não apaga; o do ERP vale sobre o calculado', () => {
    const calculado = atual(4, 'CT-e 1', 'pendente');
    expect(pesoBrutoDoErp(0, calculado)).toEqual({});
    expect(pesoBrutoDoErp(undefined, calculado)).toEqual({});
    expect(pesoBrutoDoErp(5, calculado)).toEqual({
      pesoBruto: 5,
      pesoBrutoOrigem: null,
      pesoBrutoErp: null,
      pesoBrutoErro: null,
    });
    expect(pesoBrutoDoErp(5, null)).toMatchObject({ pesoBruto: 5 });
  });

  it('não desfaz o digitado que espera envio, e o eco mantém a origem', () => {
    expect(pesoBrutoDoErp(5, atual(6, null, 'pendente'))).toEqual({});
    expect(pesoBrutoDoErp(4, atual(4, 'CT-e 1', 'gravado'))).toEqual({
      pesoBruto: 4,
      pesoBrutoErp: 'gravado',
      pesoBrutoErro: null,
    });
  });

  const montar = (count: number) => {
    const updateMany = jest.fn().mockResolvedValue({ count });
    const tx = {
      produto: {
        findFirst: () => Promise.resolve({ pesoBruto: 4.12345 }),
        updateMany,
      },
    };
    const s = new IntegracaoProdutosService(
      {
        withTenant: (_: string, f: (t: typeof tx) => unknown) => f(tx),
      } as never,
      {} as never,
    );
    return { s, updateMany };
  };
  const alteradoEm = '2026-12-16T18:22:35.000Z';

  it('confirma com o valor que ficou no ERP; a origem só cai se for outro', async () => {
    const { s, updateMany } = montar(1);
    await s.confirmarPeso('e', 'k', 'p', { alteradoEm, pesoBruto: 4.1235 });
    await s.confirmarPeso('e', 'k', 'p', { alteradoEm, pesoBruto: 7 });
    const dados = updateMany.mock.calls.map(
      ([a]) => (a as { data: object }).data,
    );
    expect(dados[0]).not.toHaveProperty('pesoBrutoOrigem');
    expect(dados[1]).toMatchObject({ pesoBruto: 7, pesoBrutoOrigem: null });
  });

  it('versão antiga é recusada', async () => {
    const { s } = montar(0);
    await expect(
      s.confirmarPeso('e', 'k', 'p', { alteradoEm, pesoBruto: 4 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
