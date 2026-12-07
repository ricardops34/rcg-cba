import { SugestaoCompraService } from './sugestao-compra.service';

/** Sugestão do lead pelos CNAEs dele: principal primeiro, secundárias depois. */
describe('SugestaoCompraService.paraLead', () => {
  const service = new SugestaoCompraService(
    {} as never,
    { obterNumero: jest.fn().mockResolvedValue(12) } as never,
  );
  const lead = { id: 'lead', clienteId: null, municipio: null, uf: null };
  const cnae = (codigo: string, principal: boolean) => ({
    codigo,
    principal,
    descricao: 'Atividade',
  });
  const clientes = Array.from({ length: 6 }, (_, i) => ({
    clienteId: `c${i}`,
    codigo: '5611201',
    comprou: true,
  }));
  const montarTx = (...respostas: unknown[]) => {
    const $queryRaw = jest.fn();
    respostas.forEach((r) => $queryRaw.mockResolvedValueOnce(r));
    return {
      $queryRaw,
      tabelaPreco: { findMany: jest.fn().mockResolvedValue([]) },
      empresa: { findUnique: jest.fn().mockResolvedValue(null) },
    };
  };
  const produto = (id: string) => ({
    produtoId: id,
    codigoErp: id,
    descricao: id,
    clientes: 3,
  });

  it('sem CNAE, explica o motivo e não consulta nada', async () => {
    const tx = montarTx();
    const r = await service.paraLead(tx as never, 'emp', {
      ...lead,
      cnaes: [],
    });
    expect(r.itens).toEqual([]);
    expect(r.aviso).toContain('Lead sem CNAE');
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('traz a principal primeiro e completa com a secundária', async () => {
    const tx = montarTx(
      clientes,
      [produto('p1')],
      clientes.map((c) => ({ ...c, codigo: '4723700' })),
      [{ ...produto('p2'), codigo: '4723700', total: 6 }],
    );
    const r = await service.paraLead(tx as never, 'emp', {
      ...lead,
      cnaes: [cnae('5611201', true), cnae('4723700', false)],
    });
    expect(r.itens.map((i) => [i.produtoId, i.base, i.ordem])).toEqual([
      ['p1', 'principal', 1],
      ['p2', 'secundaria', 2],
    ]);
    expect(r.itens[1].motivo).toContain('4723-7/00');
  });

  it('secundária com menos de 5 clientes não entra', async () => {
    const tx = montarTx(clientes, [produto('p1')], clientes.slice(0, 4));
    const r = await service.paraLead(tx as never, 'emp', {
      ...lead,
      cnaes: [cnae('5611201', true), cnae('4723700', false)],
    });
    expect(r.itens).toHaveLength(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
  });
});
