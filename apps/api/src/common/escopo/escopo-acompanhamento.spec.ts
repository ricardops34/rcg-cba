import { resolverEscopoAcompanhamento } from './escopo-vendedores';

const montar = (tipo: string, temVendedor = true) => ({
  usuario: { findFirst: () => Promise.resolve({ perfil: { tipo } }) },
  vendedor: {
    findFirst: () => Promise.resolve(temVendedor ? { id: 'v1' } : null),
  },
  usuarioEmpresa: {
    findFirst: () =>
      Promise.resolve({ usuario: { perfil: { carteiraCompleta: true } } }),
  },
  $queryRaw: () => Promise.resolve([{ id: 'v1' }, { id: 'v2' }]),
});
const escopo = (tx: ReturnType<typeof montar>, isAdmin = false) =>
  resolverEscopoAcompanhamento(tx as never, 'e1', {
    id: 'u1',
    isAdmin,
  } as never);

describe('escopo do acompanhamento', () => {
  it('perfil Vendedor: só ele, mesmo com gente abaixo', async () => {
    await expect(escopo(montar('vendedor'))).resolves.toEqual(['v1']);
  });
  it('perfil Vendedor sem cadastro de vendedor: nada', async () => {
    await expect(escopo(montar('vendedor', false))).resolves.toEqual([]);
  });
  it('supervisor vê a equipe; administrador, tudo', async () => {
    await expect(escopo(montar('supervisor'))).resolves.toEqual(['v1', 'v2']);
    await expect(escopo(montar('administrador'), true)).resolves.toBeNull();
  });
});
