import { FornecedorCentralService } from './fornecedor-central.service';

const XML = `<nfeProc><NFe><infNFe><emit><CNPJ>99888777000166</CNPJ><xNome>FORNECEDOR TESTE</xNome>
<enderEmit><xLgr>RUA A</xLgr><nro>1</nro><xMun>SAO PAULO</xMun><UF>SP</UF><fone>1133334444</fone></enderEmit>
<IE>123</IE></emit></infNFe></NFe></nfeProc>`;

const montar = (consultarCnpj: jest.Mock) => {
  const tx = {
    documentoRecebido: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'd',
        fornecedorId: null,
        clienteId: null,
        xml: { conteudo: XML },
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    fornecedor: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'f' }),
    },
  };
  const prisma = {
    withTenant: (_: string, f: (t: unknown) => unknown) => f(tx),
  };
  return {
    tx,
    s: new FornecedorCentralService(
      prisma as never,
      { consultarCnpj } as never,
    ),
  };
};

const RECEITA = {
  nomeFantasia: 'FANTASIA',
  telefone: '1199999999',
  email: 'nfe@teste.com',
  cep: '01001000',
  endereco: 'OUTRA RUA, 9',
  situacaoCadastral: 'BAIXADA',
};

describe('Fornecedor cadastrado pela Central', () => {
  it('a Receita completa o que falta e o XML vence no que traz', async () => {
    const { s } = montar(jest.fn().mockResolvedValue(RECEITA));
    expect(await s.emitente('emp', 'd')).toMatchObject({
      endereco: 'RUA A, 1',
      telefone: '1133334444',
      nomeFantasia: 'FANTASIA',
      email: 'nfe@teste.com',
      cep: '01001000',
      receita: {
        situacaoCadastral: 'BAIXADA',
        completados: ['nome fantasia', 'e-mail', 'CEP'],
      },
    });
  });

  it('Receita fora do ar não impede o cadastro', async () => {
    const { s, tx } = montar(jest.fn().mockRejectedValue(new Error('fora')));
    expect((await s.emitente('emp', 'd')).receita).toBeNull();
    const r = await s.cadastrar('emp', 'u', 'd', {
      email: null,
      telefone: null,
    });
    expect(r).toEqual({ fornecedorId: 'f', documentosLigados: 2 });
    expect(tx.fornecedor.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cnpjCpf: '99888777000166',
          situacaoErp: 'pendente',
        }) as unknown,
      }),
    );
  });
});
