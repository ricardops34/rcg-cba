import { ResumoEmailConfigService } from './resumo-email-config.service';

const usuario = (id: string, tipo: string) => ({
  id,
  nome: id,
  email: `${id}@x.com`,
  aniversariante: null,
  perfil: { tipo },
});
const vendedor = (id: string, usuarioId: string) => ({
  id,
  nome: id,
  email: null,
  superiorId: null,
  usuarioId,
});

describe('destinatários do resumo e das metas', () => {
  it('Administrativo fica de fora, e Vendedor nunca entra na diretoria', async () => {
    const vinculos = jest
      .fn<Promise<unknown>, [{ where: object }]>()
      .mockResolvedValue([{ usuario: usuario('dono', 'administrador') }]);
    const tx = {
      vendedor: {
        findMany: jest
          .fn<Promise<unknown>, []>()
          .mockResolvedValueOnce([
            vendedor('v1', 'vend'),
            vendedor('v2', 'adm'),
          ])
          .mockResolvedValueOnce([]),
      },
      usuario: {
        findMany: () => [
          usuario('vend', 'vendedor'),
          usuario('adm', 'administrativo'),
        ],
      },
      usuarioEmpresa: { findMany: vinculos },
    };
    const config = new ResumoEmailConfigService({} as never, {} as never);
    const lista = await config.destinatarios(tx as never, 'e');
    expect(lista.map((d) => [d.usuarioId, d.publico])).toEqual([
      ['dono', 'diretoria'],
      ['vend', 'vendedor'],
    ]);
    expect(vinculos.mock.calls[0][0].where).toMatchObject({
      usuario: { perfil: { tipo: { notIn: ['administrativo', 'vendedor'] } } },
    });
  });
});
