import { arvoreDoVendedor } from './escopo-vendedores';

/** O efeito no banco foi provado à parte; aqui, que a regra não sai da consulta. */
describe('árvore do vendedor', () => {
  it('inativo abaixo de perfil do tipo Vendedor fica fora', async () => {
    const $queryRaw = jest.fn().mockResolvedValue([{ id: 'v1' }]);
    await expect(
      arvoreDoVendedor({ $queryRaw } as never, 'e1', 'v1'),
    ).resolves.toEqual(['v1']);
    const regra = ($queryRaw.mock.calls[0] as unknown[])
      .slice(1)
      .find((v) => typeof v === 'object') as { sql: string; values: unknown[] };
    expect(regra.sql).toContain('abaixo."ativo" = true');
    expect(regra.sql).toContain(`p."tipo" = 'vendedor'`);
    expect(regra.values).toEqual(['v1']);
  });
});
