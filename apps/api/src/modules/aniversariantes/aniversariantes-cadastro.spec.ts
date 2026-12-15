import { AniversariantesCadastroService } from './aniversariantes-cadastro.service';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

const servico = (atual: object) => {
  const update = jest.fn(() =>
    Promise.resolve({ id: 'a', dia: 1, mes: 2, updatedAt: new Date() }),
  );
  const tx = {
    aniversariante: {
      findFirst: jest
        .fn()
        .mockResolvedValueOnce({ id: 'a', ...atual })
        .mockResolvedValue(null),
      update,
    },
    usuario: { count: () => Promise.resolve(1) },
  };
  const s = new AniversariantesCadastroService({
    withTenant: (_: string, f: (t: unknown) => unknown) => f(tx),
  } as never);
  return { s, update };
};
const dados = { dia: 1, mes: 2 };

describe('Aniversariantes — editar', () => {
  it('o registro de quem usa o sistema não é solto nem passado a outro', async () => {
    for (const input of [{ nome: 'Fulano' }, { usuarioId: U2 }]) {
      const { s, update } = servico({ usuarioId: U1, vendedorId: null });
      await expect(
        s.atualizar('e', 'autor', 'a', { ...dados, ...input }),
      ).rejects.toThrow('não muda de pessoa');
      expect(update).not.toHaveBeenCalled();
    }
    const { s, update } = servico({ usuarioId: U1, vendedorId: null });
    await s.atualizar('e', 'autor', 'a', { ...dados, usuarioId: U1 });
    expect(update).toHaveBeenCalled();
  });

  it('o ano do vendedor não vai para outra pessoa', async () => {
    const { s, update } = servico({ usuarioId: null, vendedorId: 'v1' });
    await s.atualizar('e', 'autor', 'a', { ...dados, usuarioId: U2 });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ano: null }) as unknown,
      }),
    );
  });
});
