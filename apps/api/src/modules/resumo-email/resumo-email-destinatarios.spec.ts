import { ResumoEmailConfigService } from './resumo-email-config.service';

const usuario = (id: string, perfil: string) => ({
  id,
  nome: id,
  email: `${id}@x.com`,
  aniversariante: null,
  perfil: { nome: perfil },
});

describe('destinatários do resumo e das metas', () => {
  it('o perfil Administrativo fica de fora, com ou sem cadastro de vendedor', async () => {
    const tx = {
      vendedor: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              id: 'v1',
              nome: 'V1',
              email: null,
              superiorId: null,
              usuarioId: 'vend',
            },
            {
              id: 'v2',
              nome: 'V2',
              email: null,
              superiorId: null,
              usuarioId: 'adm1',
            },
          ] as never)
          .mockResolvedValueOnce([] as never),
      },
      usuario: {
        findMany: () => [
          usuario('vend', 'Vendedor'),
          usuario('adm1', 'Administrativo'),
        ],
      },
      usuarioEmpresa: {
        findMany: () => [
          { usuario: usuario('adm1', 'Administrativo') },
          { usuario: usuario('adm2', 'Administrativo') },
          { usuario: usuario('dir', 'Diretor Administrativo') },
          { usuario: usuario('dono', 'Administrador Empresa') },
        ],
      },
    };
    const config = new ResumoEmailConfigService({} as never, {} as never);
    const lista = await config.destinatarios(tx as never, 'e');
    expect(lista.map((d) => [d.usuarioId, d.publico])).toEqual([
      ['dir', 'diretoria'],
      ['dono', 'diretoria'],
      ['vend', 'vendedor'],
    ]);
  });
});
