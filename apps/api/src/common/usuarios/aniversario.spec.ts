import {
  comNascimento,
  gravarNascimento,
  gravarNascimentoDoErp,
  juntarAniversarioAoUsuario,
  nascimentoDe,
} from './aniversario';

const dia = (d: string) => new Date(`${d}T00:00:00.000Z`);

function banco() {
  return {
    vendedor: { findFirst: jest.fn() },
    usuario: { findUnique: jest.fn() },
    aniversariante: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      deleteMany: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
  };
}

describe('aniversário num lugar só', () => {
  it('vendedor com usuário grava e lê pelo usuário', async () => {
    const tx = banco();
    tx.vendedor.findFirst.mockResolvedValue({ usuarioId: 'u1' });
    await gravarNascimento(
      tx as never,
      'e1',
      { vendedorId: 'v1' },
      dia('1990-05-12'),
      'eu',
    );
    expect(tx.aniversariante.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        usuarioId: 'u1',
        dia: 12,
        mes: 5,
        ano: 1990,
      }),
    });
    expect(tx.aniversariante.create.mock.calls[0][0].data).not.toHaveProperty(
      'vendedorId',
    );
    const lido = comNascimento({
      id: 'v1',
      usuarioId: 'u1',
      aniversariante: null,
      usuario: { aniversariante: { dia: 12, mes: 5, ano: 1990 } },
    });
    expect(lido).toEqual({
      id: 'v1',
      usuarioId: 'u1',
      dataNascimento: dia('1990-05-12'),
    });
  });

  it('campo vazio não apaga o registro que só tem dia e mês', async () => {
    expect(nascimentoDe({ dia: 1, mes: 2, ano: null })).toBeNull();
    const tx = banco();
    await gravarNascimento(tx as never, 'e1', { usuarioId: 'u1' }, null, 'eu');
    expect(tx.aniversariante.deleteMany).toHaveBeenCalledWith({
      where: { usuarioId: 'u1', ano: { not: null } },
    });
  });

  it('quem já estava no cadastro sem acesso passa a ser o usuário, sem repetir', async () => {
    const tx = banco();
    tx.aniversariante.findMany.mockResolvedValue([
      { id: 'a1', nome: 'José  da Silva' },
    ]);
    tx.usuario.findUnique.mockResolvedValue({ nome: 'JOSE DA SILVA' });
    await gravarNascimento(
      tx as never,
      'e1',
      { usuarioId: 'u1' },
      dia('1990-05-12'),
      'eu',
    );
    expect(tx.aniversariante.create).not.toHaveBeenCalled();
    expect(tx.aniversariante.update).toHaveBeenCalledWith({
      where: { id: 'a1' },
      data: expect.objectContaining({ usuarioId: 'u1', nome: null, ano: 1990 }),
    });
  });

  it('ERP não troca a data informada pela própria pessoa, nem apaga com vazio', async () => {
    const tx = banco();
    const comUsuario = {
      id: 'v1',
      usuarioId: 'u1',
      aniversariante: null,
      usuario: { aniversariante: { dia: 1, mes: 1, ano: 1980 } },
    };
    await gravarNascimentoDoErp(
      tx as never,
      'e1',
      comUsuario,
      dia('1990-05-12'),
      'erp',
    );
    const semUsuario = {
      id: 'v2',
      usuarioId: null,
      aniversariante: null,
      usuario: null,
    };
    await gravarNascimentoDoErp(tx as never, 'e1', semUsuario, null, 'erp');
    expect(tx.aniversariante.updateMany).not.toHaveBeenCalled();
    expect(tx.aniversariante.deleteMany).not.toHaveBeenCalled();
    tx.vendedor.findFirst.mockResolvedValue({ usuarioId: null });
    await gravarNascimentoDoErp(
      tx as never,
      'e1',
      semUsuario,
      dia('1990-05-12'),
      'erp',
    );
    expect(tx.aniversariante.create).toHaveBeenCalledTimes(1);
  });

  it('ao ganhar usuário, o registro do vendedor passa a ele ou some', async () => {
    const tx = banco();
    tx.aniversariante.findMany.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]);
    await juntarAniversarioAoUsuario(tx as never, ['v1', 'v2'], 'u1', 'eu');
    expect(tx.aniversariante.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'a1' } }),
    );
    expect(tx.aniversariante.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a2'] } },
    });

    const outro = banco();
    outro.aniversariante.findMany.mockResolvedValue([{ id: 'a1' }]);
    outro.aniversariante.count.mockResolvedValue(1);
    await juntarAniversarioAoUsuario(outro as never, ['v1'], 'u1', 'eu');
    expect(outro.aniversariante.update).not.toHaveBeenCalled();
    expect(outro.aniversariante.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a1'] } },
    });
  });
});
