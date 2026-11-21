import { converterLeadsDoCliente } from './converter-leads-do-cliente';

function txFalso(leads: { id: string; vendedorId: string | null }[]) {
  const ok = <T>(v: T) => Promise.resolve(v);
  return {
    lead: {
      findMany: jest.fn(() => ok(leads)),
      update: jest.fn(() => ok({})),
    },
    leadEvento: { create: jest.fn(() => ok({})) },
    orcamento: { updateMany: jest.fn(() => ok({ count: 1 })) },
  };
}

describe('converterLeadsDoCliente', () => {
  it('liga e converte o lead aberto com o mesmo CNPJ, com histórico', async () => {
    const tx = txFalso([{ id: 'lead-1', vendedorId: 'v1' }]);
    const n = await converterLeadsDoCliente(tx as never, {
      empresaId: 'emp',
      clienteId: 'cli-1',
      cnpjCpf: '11.222.333/0001-81',
      usuarioId: null,
      origem: 'erp',
    });
    expect(n).toBe(1);
    type Chamada = {
      where?: Record<string, unknown>;
      data?: Record<string, unknown>;
    };
    const [[busca]] = tx.lead.findMany.mock.calls as unknown as [[Chamada]];
    expect(busca.where).toMatchObject({
      clienteId: null,
      OR: [{ cnpj: '11222333000181' }],
    });
    const [[gravado]] = tx.lead.update.mock.calls as unknown as [[Chamada]];
    expect(gravado.data).toMatchObject({
      clienteId: 'cli-1',
      situacao: 'convertido',
    });
    const [[evento]] = tx.leadEvento.create.mock.calls as unknown as [
      [Chamada],
    ];
    expect(evento.data).toMatchObject({ tipo: 'convertido', leadId: 'lead-1' });
  });

  it('CPF ou vazio não procura lead', async () => {
    const tx = txFalso([]);
    expect(
      await converterLeadsDoCliente(tx as never, {
        empresaId: 'emp',
        clienteId: 'cli-1',
        cnpjCpf: '12345678901',
        usuarioId: 'u',
        origem: 'tela',
      }),
    ).toBe(0);
    expect(tx.lead.findMany).not.toHaveBeenCalled();
  });
});
