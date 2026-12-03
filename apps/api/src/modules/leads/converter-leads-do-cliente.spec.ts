import { converterLeadsDoCliente } from './converter-leads-do-cliente';

function txFalso(
  leads: { id: string; vendedorId: string | null }[],
  pessoas: Record<string, unknown>[] = [],
  contatosDoCliente: { email: string | null; principal: boolean }[] = [],
) {
  const ok = <T>(v: T) => Promise.resolve(v);
  return {
    leadPessoa: { findMany: jest.fn(() => ok(pessoas)) },
    clienteContato: {
      findMany: jest.fn(() => ok(contatosDoCliente)),
      create: jest.fn(() => ok({})),
    },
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

  it('pessoas do lead viram contatos do cliente, sem repetir e-mail nem segundo principal', async () => {
    const tx = txFalso(
      [{ id: 'lead-1', vendedorId: 'v1' }],
      [
        {
          nome: 'Maria',
          cargo: 'Compras',
          email: 'maria@x.com',
          telefone: '67999',
          whatsapp: true,
          principal: true,
        },
        {
          nome: 'João',
          cargo: null,
          email: 'JOAO@x.com',
          telefone: null,
          whatsapp: false,
          principal: false,
        },
      ],
      [{ email: 'joao@x.com', principal: true }],
    );
    await converterLeadsDoCliente(tx as never, {
      empresaId: 'emp',
      clienteId: 'cli-1',
      cnpjCpf: null,
      leadId: 'lead-1',
      usuarioId: 'u',
      origem: 'tela',
    });
    type Chamada = { data: Record<string, unknown> };
    const criados = (
      tx.clienteContato.create.mock.calls as unknown as [Chamada][]
    ).map(([c]) => c.data);
    expect(criados).toHaveLength(1);
    expect(criados[0]).toMatchObject({
      clienteId: 'cli-1',
      nome: 'Maria',
      email: 'maria@x.com',
      whatsapp: true,
      principal: false,
    });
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
