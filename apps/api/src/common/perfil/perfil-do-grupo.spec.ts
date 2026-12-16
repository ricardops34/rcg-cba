import { escolherPerfilVendedor } from './perfil-do-grupo';

const p = (id: string, nome: string, grupoEconomicoId: string | null) => ({
  id,
  nome,
  grupoEconomicoId,
});

describe('escolherPerfilVendedor', () => {
  const modelo = p('m', 'Vendedor', null);
  it.each([
    ['o do grupo substitui o da plataforma', [modelo, p('g', 'Vendedor', 'x')], 'g'],
    ['outro do mesmo tipo não toma o lugar', [p('s', 'Vendedor Sênior', 'x'), modelo], 'm'],
    ['sem o da plataforma, o do grupo', [p('s', 'Representante', 'x')], 's'],
    ['nenhum', [], undefined],
  ])('%s', (_, perfis, id) => {
    expect(escolherPerfilVendedor(perfis)?.id).toBe(id);
  });
});
