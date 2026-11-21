import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { LeadsService } from './leads.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

jest.mock('../../common/escopo/escopo-vendedores', () => ({
  resolverEscopoVendedores: jest.fn(),
}));
jest.mock('../notificacoes/registrar-notificacao', () => ({
  registrarNotificacao: jest.fn(),
}));
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';

const EMPRESA = 'emp';
const RUBENS = 'vend-rubens';
const ANA = 'vend-ana';

function leadBase(over: Record<string, unknown> = {}) {
  return {
    id: 'lead-1',
    empresaId: EMPRESA,
    vendedorId: null as string | null,
    situacao: 'novo',
    assumidoEm: null as Date | null,
    assumidoPor: null as string | null,
    cnpj: null,
    email: null,
    telefone: null,
    endereco: null,
    bairro: null,
    municipio: null,
    uf: null,
    cep: null,
    ...over,
  };
}

/** tx falso: guarda o lead em memória e anota o que foi gravado. */
function montar(
  lead: ReturnType<typeof leadBase>,
  opcoes: { vendedorDoUsuario: string | null; subordinados: number },
) {
  type Dados = { data: Record<string, unknown> };
  const gravados = {
    eventos: [] as Record<string, unknown>[],
    distribuicoes: [] as Record<string, unknown>[],
  };
  const ok = <T>(v: T) => Promise.resolve(v);
  const tx = {
    lead: {
      findFirst: jest.fn(() => ok({ ...lead })),
      update: jest.fn(({ data }: Dados) =>
        ok({ ...Object.assign(lead, data) }),
      ),
    },
    vendedor: {
      findFirst: jest.fn(() =>
        ok(
          opcoes.vendedorDoUsuario
            ? { id: opcoes.vendedorDoUsuario, usuarioId: 'u' }
            : null,
        ),
      ),
      count: jest.fn(() => ok(opcoes.subordinados)),
      findMany: jest.fn(() =>
        ok([
          { id: RUBENS, nome: 'Rubens' },
          { id: ANA, nome: 'Ana' },
        ]),
      ),
    },
    leadEvento: {
      create: jest.fn(({ data }: Dados) => ok(gravados.eventos.push(data))),
    },
    leadDistribuicao: {
      create: jest.fn(({ data }: Dados) =>
        ok(gravados.distribuicoes.push(data)),
      ),
    },
  };
  const prisma = {
    withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
  };
  const geo = {
    aoSalvar: jest.fn(() => ok({ consultou: false, coordenadas: null })),
  };
  const service = new LeadsService(prisma as never, geo as never);
  return { service, gravados, lead };
}

const usuario = (id: string, nome: string) =>
  ({
    id,
    nome,
    isAdmin: false,
    permissoes: ['leads.editar'],
  }) as unknown as AuthenticatedUser;

describe('LeadsService — dono do lead', () => {
  afterEach(() => jest.clearAllMocks());

  it('vendedor não pega lead da fila nem troca o dono', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]);
    const { service } = montar(leadBase(), {
      vendedorDoUsuario: RUBENS,
      subordinados: 0,
    });
    await expect(
      service.atualizar(EMPRESA, usuario('u-rubens', 'Rubens'), 'lead-1', {
        vendedorId: RUBENS,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    const dele = montar(leadBase({ vendedorId: RUBENS }), {
      vendedorDoUsuario: RUBENS,
      subordinados: 0,
    });
    await expect(
      dele.service.atualizar(EMPRESA, usuario('u-rubens', 'Rubens'), 'lead-1', {
        vendedorId: null,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('supervisor distribui: grava distribuição e evento, e o lead fica sem "assumido"', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([
      RUBENS,
      ANA,
      'sup',
    ]);
    const { service, gravados, lead } = montar(
      leadBase({
        vendedorId: ANA,
        assumidoEm: new Date(),
        assumidoPor: 'u-ana',
      }),
      { vendedorDoUsuario: 'sup', subordinados: 2 },
    );
    await service.atualizar(EMPRESA, usuario('u-sup', 'Gabriel'), 'lead-1', {
      vendedorId: RUBENS,
    });
    expect(lead.vendedorId).toBe(RUBENS);
    expect(lead.assumidoEm).toBeNull();
    expect(gravados.distribuicoes).toEqual([
      expect.objectContaining({
        deVendedorId: ANA,
        paraVendedorId: RUBENS,
        distribuidoPor: 'u-sup',
      }),
    ]);
    expect(gravados.eventos[0]).toEqual(
      expect.objectContaining({
        tipo: 'distribuido',
        descricao: 'Distribuído para Rubens (antes com Ana) por Gabriel',
      }),
    );
  });

  it('só o dono assume, e assumir grava quando', async () => {
    const outro = montar(leadBase({ vendedorId: RUBENS }), {
      vendedorDoUsuario: 'sup',
      subordinados: 2,
    });
    await expect(
      outro.service.assumir(EMPRESA, usuario('u-sup', 'Gabriel'), 'lead-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const { service, gravados, lead } = montar(
      leadBase({ vendedorId: RUBENS }),
      {
        vendedorDoUsuario: RUBENS,
        subordinados: 0,
      },
    );
    await service.assumir(EMPRESA, usuario('u-rubens', 'Rubens'), 'lead-1');
    expect(lead.assumidoPor).toBe('u-rubens');
    expect(lead.assumidoEm).toBeInstanceOf(Date);
    expect(lead.situacao).toBe('em_atendimento');
    expect(gravados.eventos[0]).toEqual(
      expect.objectContaining({ tipo: 'assumido' }),
    );
  });

  it('o dono completa dados: vira "dados completados" com os campos', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]);
    const { service, gravados } = montar(leadBase({ vendedorId: RUBENS }), {
      vendedorDoUsuario: RUBENS,
      subordinados: 0,
    });
    await service.atualizar(EMPRESA, usuario('u-rubens', 'Rubens'), 'lead-1', {
      cep: '79150000',
      bairro: 'Centro',
    });
    expect(gravados.eventos).toEqual([
      expect.objectContaining({
        tipo: 'dados_completados',
        descricao: 'Rubens completou: bairro, CEP',
      }),
    ]);
  });
});
