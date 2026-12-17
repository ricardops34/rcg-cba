/* eslint-disable @typescript-eslint/no-unsafe-assignment -- matchers do jest devolvem any */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { OrcamentoLinkService, hashToken } from './orcamento-link.service';
import { abrirParametro } from '../parametros/parametros-cripto';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

jest.mock('../../common/escopo/escopo-vendedores', () => ({
  resolverEscopoOrcamentos: jest.fn().mockResolvedValue(null),
}));

process.env.PARAMETROS_CRYPTO_KEY ??= Buffer.alloc(32, 5).toString('base64');

const EMPRESA = '7f8226bb-7076-4c08-92f3-0693333d618e';
const TOKEN = `${EMPRESA}.abc`;
const AMANHA = new Date(Date.now() + 2 * 86_400_000);
const ONTEM = new Date(Date.now() - 3 * 86_400_000);

/** Orçamento e itens simulados; `regraMaxima` faz o desconto bater o limite. */
function montar(opcoes: {
  status?: string;
  dataValidade?: Date | null;
  autorizado?: boolean;
  descontoNoLimite?: boolean;
  itens?: number;
  link?: Record<string, unknown> | null;
  jaDecidido?: boolean;
  base?: string | null;
  /** Subtotal 100; a condição tem este mínimo (e o acréscimo, se houver). */
  minimo?: number;
  acrescimo?: number;
  semCondicao?: boolean;
}) {
  const base = opcoes.base ?? null;
  const orc = {
    id: 'o1',
    empresaId: EMPRESA,
    status: opcoes.status ?? 'enviado',
    dataValidade:
      opcoes.dataValidade === undefined ? AMANHA : opcoes.dataValidade,
    descontoAutorizadoEm: opcoes.autorizado ? new Date() : null,
    titulo: 't',
    numero: 1,
    clienteId: 'c',
    vendedorId: 'v',
    oportunidadeId: null,
  };
  const link =
    opcoes.link === undefined
      ? {
          id: 'l1',
          empresaId: EMPRESA,
          orcamentoId: 'o1',
          revogadoEm: null,
          token: TOKEN,
        }
      : opcoes.link;
  const tx = {
    orcamento: {
      findFirst: jest.fn().mockResolvedValue(orc),
      findFirstOrThrow: jest.fn().mockResolvedValue(orc),
      findUnique: jest.fn().mockResolvedValue({
        vlrTotal: 100,
        condicaoPagamento: opcoes.semCondicao
          ? null
          : {
              id: 'c1',
              valorMinimo: opcoes.minimo ?? null,
              acrescimoFinanceiro: opcoes.acrescimo ?? null,
            },
      }),
      update: jest.fn().mockResolvedValue(orc),
      updateMany: jest
        .fn()
        .mockResolvedValue({ count: opcoes.jaDecidido ? 0 : 1 }),
    },
    orcamentoItem: {
      count: jest.fn().mockResolvedValue(opcoes.itens ?? 2),
      findMany: jest.fn().mockResolvedValue([
        {
          percDesconto: opcoes.descontoNoLimite ? 20 : 5,
          regraDesconto: { percDescontoMaximo: 20 },
        },
      ]),
    },
    orcamentoLink: {
      findUnique: jest.fn().mockResolvedValue(link),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    atividade: {
      create: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    vendedor: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    usuario: { findFirst: jest.fn().mockResolvedValue(null) },
    notificacao: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    withTenant: (_e: string, fn: (t: unknown) => unknown) => fn(tx),
  };
  const servico = new OrcamentoLinkService(
    prisma as never,
    { obterTexto: jest.fn().mockResolvedValue(base) } as never,
  );
  return { servico, tx };
}

const usuario = {
  id: 'u1',
  empresaAtivaId: EMPRESA,
} as unknown as AuthenticatedUser;
const origem = { ip: '1.1.1.1', agente: 'teste' };

describe('OrcamentoLinkService — gerar', () => {
  it('sem condição de pagamento não gera link', async () => {
    const { servico, tx } = montar({ status: 'rascunho', semCondicao: true });
    await expect(servico.gerar(EMPRESA, usuario, 'o1')).rejects.toThrow(
      /condição de pagamento/,
    );
    expect(tx.orcamentoLink.create).not.toHaveBeenCalled();
  });

  it('desconto no limite sem autorização não gera link', async () => {
    const { servico, tx } = montar({ descontoNoLimite: true });
    await expect(servico.gerar(EMPRESA, usuario, 'o1')).rejects.toThrow(
      ConflictException,
    );
    expect(tx.orcamentoLink.create).not.toHaveBeenCalled();
  });

  it('desconto autorizado gera o link', async () => {
    const { servico, tx } = montar({
      descontoNoLimite: true,
      autorizado: true,
    });
    const r = await servico.gerar(EMPRESA, usuario, 'o1');
    expect(r.token.startsWith(`${EMPRESA}.`)).toBe(true);
    expect(tx.orcamentoLink.create).toHaveBeenCalled();
  });

  it('o endereço base vem do parâmetro, sem barra no fim', async () => {
    const { servico } = montar({ base: 'https://crm.empresa.com.br/' });
    const r = await servico.gerar(EMPRESA, usuario, 'o1');
    expect(r.url).toBe(`https://crm.empresa.com.br/o/${r.token}`);
  });

  it('rascunho vira enviado ao gerar', async () => {
    const { servico, tx } = montar({ status: 'rascunho' });
    await servico.gerar(EMPRESA, usuario, 'o1');
    expect(tx.orcamento.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'enviado' }),
      }),
    );
  });

  it.each(['aprovado', 'recusado', 'expirado'])(
    'orçamento %s não gera link',
    async (status) => {
      const { servico } = montar({ status });
      await expect(servico.gerar(EMPRESA, usuario, 'o1')).rejects.toThrow(
        ConflictException,
      );
    },
  );

  it('total abaixo do mínimo da condição não gera link', async () => {
    const { servico, tx } = montar({ minimo: 150 });
    await expect(servico.gerar(EMPRESA, usuario, 'o1')).rejects.toThrow(
      /abaixo do valor mínimo/,
    );
    expect(tx.orcamentoLink.create).not.toHaveBeenCalled();
  });

  it('o acréscimo da condição conta para alcançar o mínimo', async () => {
    // 100 + 10% = 110 ≥ 105
    const { servico, tx } = montar({ minimo: 105, acrescimo: 10 });
    await servico.gerar(EMPRESA, usuario, 'o1');
    expect(tx.orcamentoLink.create).toHaveBeenCalled();
  });

  it('orçamento vencido e sem itens não geram link', async () => {
    await expect(
      montar({ dataValidade: ONTEM }).servico.gerar(EMPRESA, usuario, 'o1'),
    ).rejects.toThrow(ConflictException);
    await expect(
      montar({ itens: 0 }).servico.gerar(EMPRESA, usuario, 'o1'),
    ).rejects.toThrow(ConflictException);
  });
});

describe('OrcamentoLinkService — decidir', () => {
  it('aprova uma vez, gravando o canal link', async () => {
    const { servico, tx } = montar({});
    await expect(
      servico.decidir(TOKEN, 'aprovado', undefined, origem),
    ).resolves.toEqual({ situacao: 'aprovado' });
    expect(tx.orcamento.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'enviado',
          clienteDecididoEm: null,
        }),
        data: expect.objectContaining({
          clienteDecisaoCanal: 'link',
          status: 'aprovado',
        }),
      }),
    );
  });

  it('total abaixo do mínimo: o cliente não aprova pelo link', async () => {
    const { servico, tx } = montar({ minimo: 150 });
    await expect(
      servico.decidir(TOKEN, 'aprovado', undefined, origem),
    ).rejects.toThrow(ConflictException);
    expect(tx.orcamento.updateMany).not.toHaveBeenCalled();
  });

  it('segunda resposta (corrida) é recusada', async () => {
    const { servico } = montar({ jaDecidido: true });
    await expect(
      servico.decidir(TOKEN, 'aprovado', undefined, origem),
    ).rejects.toThrow(ConflictException);
  });

  it('recusa exige justificativa', async () => {
    const { servico } = montar({});
    await expect(
      servico.decidir(TOKEN, 'recusado', '  ', origem),
    ).rejects.toThrow('justificativa');
  });

  it('orçamento já decidido, vencido, revogado ou com pendência não aceita resposta', async () => {
    const casos = [
      montar({ status: 'aprovado' }),
      montar({ dataValidade: ONTEM }),
      montar({
        link: {
          id: 'l1',
          empresaId: EMPRESA,
          orcamentoId: 'o1',
          revogadoEm: new Date(),
        },
      }),
      montar({ descontoNoLimite: true }),
    ];
    for (const { servico } of casos) {
      await expect(
        servico.decidir(TOKEN, 'aprovado', undefined, origem),
      ).rejects.toThrow(ConflictException);
    }
  });

  it('token malformado ou inexistente dá 404', async () => {
    await expect(
      montar({}).servico.decidir('lixo', 'aprovado', undefined, origem),
    ).rejects.toThrow(NotFoundException);
    await expect(
      montar({ link: null }).servico.decidir(
        TOKEN,
        'aprovado',
        undefined,
        origem,
      ),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('OrcamentoLinkService — token guardado sem estar em claro (SEC-14)', () => {
  it('grava o hash e o token cifrado; o vendedor recebe o token legível', async () => {
    const { servico, tx } = montar({});
    const r = await servico.gerar(EMPRESA, usuario, 'o1');
    const dados = (
      (tx.orcamentoLink.create.mock.calls as unknown[][])[0][0] as {
        data: { token: string; tokenCifrado: string };
      }
    ).data;
    expect(dados.token).toBe(hashToken(r.token));
    expect(dados.token).not.toContain(EMPRESA);
    expect(abrirParametro(dados.tokenCifrado)).toBe(r.token);
  });

  it('a rota pública procura pelo hash do token recebido', async () => {
    const { servico, tx } = montar({});
    await servico.ver(TOKEN).catch(() => undefined);
    expect(tx.orcamentoLink.findUnique).toHaveBeenCalledWith({
      where: { token: hashToken(TOKEN) },
    });
  });

  it('link antigo (token em claro) continua valendo e é convertido', async () => {
    const { servico, tx } = montar({});
    const antigo = {
      id: 'l1',
      empresaId: EMPRESA,
      orcamentoId: 'o1',
      revogadoEm: null,
      token: TOKEN,
      tokenCifrado: null,
    };
    tx.orcamentoLink.findUnique.mockReset();
    tx.orcamentoLink.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(antigo);
    await servico.ver(TOKEN).catch(() => undefined);
    const conversao = (
      tx.orcamentoLink.update.mock.calls as unknown[][]
    )[0][0] as {
      data: { token: string; tokenCifrado: string };
    };
    expect(conversao.data.token).toBe(hashToken(TOKEN));
    expect(abrirParametro(conversao.data.tokenCifrado)).toBe(TOKEN);
  });
});
