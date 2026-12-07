import { ForbiddenException } from '@nestjs/common';
import { cadenciaAposContato, dataDoPasso } from './cadencia-lead';
import { LeadsCadenciasService } from './leads-cadencias.service';
import { segundaDaSemana } from './leads-avisos.service';
import { LeadsRelatoriosService } from './leads-relatorios.service';
import { LeadsService } from './leads.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

jest.mock('../../common/escopo/escopo-vendedores', () => ({
  resolverEscopoVendedores: jest.fn(),
}));
jest.mock('../notificacoes/registrar-notificacao', () => ({
  registrarNotificacao: jest.fn(),
}));
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import { registrarNotificacao } from '../notificacoes/registrar-notificacao';

const usuario = { id: 'u1', nome: 'Gabriel' } as unknown as AuthenticatedUser;
const passos = [
  { dia: 0, tipo: 'retorno_whatsapp' as const, descricao: 'Apresentação' },
  { dia: 2, tipo: 'ligacao' as const, descricao: null },
  { dia: 5, tipo: 'visita' as const, descricao: null },
];

describe('Cadência do lead', () => {
  // 01/12/2026 10:00 em Campo Grande (UTC-4).
  const inicio = new Date('2026-12-01T14:00:00Z');

  it('o passo cai no dia contado do início, às 9h locais', () => {
    const agora = new Date('2026-12-01T15:00:00Z');
    expect(dataDoPasso(inicio, 2, agora).toISOString()).toBe(
      '2026-12-03T13:00:00.000Z',
    );
  });

  it.each([
    // [agora, marcado] — Campo Grande é UTC-4.
    ['terça 11h → hoje 18h', '2026-12-01T15:00:00Z', '2026-12-01T22:00:00Z'],
    ['terça 17h38 → quarta 9h', '2026-12-01T21:38:00Z', '2026-12-02T13:00:00Z'],
    ['sexta 20h → segunda 9h', '2026-12-05T00:00:00Z', '2026-12-07T13:00:00Z'],
    ['sábado 10h → segunda 9h', '2026-12-05T14:00:00Z', '2026-12-07T13:00:00Z'],
  ])('passo cuja hora já passou não nasce atrasado: %s', (_, agora, quando) => {
    const d = new Date(agora);
    expect(dataDoPasso(d, 0, d)).toEqual(new Date(quando));
  });

  it.each([
    ['sai o passo que a cadência marcou', 'Apresentação', null],
    ['fica o passo marcado à mão', 'Falar com a Maria', undefined],
  ])('retirar a cadência: %s', async (_, descricao, esperado) => {
    const update = jest.fn().mockResolvedValue({});
    const lead = {
      id: 'l',
      situacao: 'novo',
      cadenciaId: 'c',
      cadenciaPasso: 0,
      proximoPassoEm: inicio,
      proximoPassoTipo: 'retorno_whatsapp',
      proximoPassoDescricao: descricao,
    };
    const tx = {
      lead: { update },
      leadCadencia: { findFirst: jest.fn().mockResolvedValue({ passos }) },
      leadEvento: { create: jest.fn().mockResolvedValue({}) },
    };
    const service = new LeadsCadenciasService(
      {
        withTenant: (_e: string, fn: (t: unknown) => unknown) => fn(tx),
      } as never,
      {
        leadVisivel: () => Promise.resolve(lead),
        obter: () => Promise.resolve(lead),
      } as never,
    );
    await service.aplicar('emp', usuario, 'l', null);
    const [[{ data }]] = update.mock.calls as [
      [{ data: { cadenciaId: null; proximoPassoEm?: null } }],
    ];
    expect(data.cadenciaId).toBeNull();
    expect(data.proximoPassoEm).toBe(esperado);
  });

  it('contato avança, o último conclui, e falar com o responsável encerra', () => {
    const agora = new Date('2026-12-01T15:00:00Z');
    expect(cadenciaAposContato(passos, 0, inicio, false, agora)).toMatchObject({
      acao: 'avancou',
      indice: 1,
      passo: { tipo: 'ligacao' },
    });
    expect(cadenciaAposContato(passos, 2, inicio, false, agora)).toEqual({
      acao: 'concluiu',
      total: 3,
    });
    expect(cadenciaAposContato(passos, 0, inicio, true, agora)).toEqual({
      acao: 'encerrou',
      total: 3,
    });
  });
});

describe('Avisos de leads', () => {
  it('a semana começa na segunda (fuso da operação)', () => {
    // Quinta, 03/12/2026 às 22h locais (04/12 02:00 UTC).
    expect(segundaDaSemana(new Date('2026-12-04T02:00:00Z'))).toBe(
      '2026-11-30',
    );
  });
});

describe('Rodízio na distribuição', () => {
  afterEach(() => jest.clearAllMocks());

  it('cada lead vai para quem tem menos abertos, e cada vendedor recebe um aviso', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue(null);
    const ok = <T>(v: T) => Promise.resolve(v);
    const leads = ['a', 'b', 'c', 'd'].map((id) => ({
      id,
      empresaId: 'emp',
      vendedorId: null,
      situacao: 'novo',
      etapa: 'novo',
      etapaEm: new Date(),
    }));
    const para: Record<string, string> = {};
    const tx = {
      lead: {
        findMany: jest.fn(() => ok(leads)),
        // Ana já tem 2 abertos; Bia, nenhum.
        groupBy: jest.fn(() =>
          ok([{ vendedorId: 'ana', _count: { _all: 2 } }]),
        ),
        update: jest.fn(
          ({
            where,
            data,
          }: {
            where: { id: string };
            data: { vendedorId: string };
          }) => {
            para[where.id] = data.vendedorId;
            return ok({ ...leads.find((l) => l.id === where.id), ...data });
          },
        ),
      },
      vendedor: {
        findFirst: jest.fn(({ where }: { where: { id?: string } }) =>
          ok(where.id ? { usuarioId: `u-${where.id}` } : null),
        ),
        findMany: jest.fn(() => ok([])),
      },
      leadDistribuicao: { create: jest.fn(() => ok({})) },
      leadEvento: { create: jest.fn(() => ok({})) },
    };
    const prisma = {
      withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
    };
    const service = new LeadsService(prisma as never, {} as never, {} as never);
    const r = await service.distribuirEmLote('emp', usuario, {
      leadIds: ['a', 'b', 'c', 'd'],
      rodizio: ['ana', 'bia'],
    });
    expect(r.distribuidos).toBe(4);
    // Bia recebe até igualar a Ana, depois alternam.
    expect(Object.values(para).filter((v) => v === 'bia')).toHaveLength(3);
    expect(Object.values(para).filter((v) => v === 'ana')).toHaveLength(1);
    const avisos = (registrarNotificacao as jest.Mock).mock.calls.map(
      ([, n]: [unknown, { usuarioId: string; titulo: string }]) => [
        n.usuarioId,
        n.titulo,
      ],
    );
    expect(avisos).toEqual(
      expect.arrayContaining([
        ['u-bia', '3 leads para você'],
        ['u-ana', '1 lead para você'],
      ]) as unknown,
    );
  });
});

describe('Relatórios de leads', () => {
  it('vendedor sem equipe não acessa, mesmo com a permissão', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue(['v1']);
    const prisma = {
      withTenant: (_: string, fn: (t: unknown) => unknown) => fn({}),
    };
    const leads = { distribui: jest.fn(() => Promise.resolve(false)) };
    const service = new LeadsRelatoriosService(prisma as never, leads as never);
    await expect(
      service.relatorio('emp', usuario, {
        de: '2026-11-01',
        ate: '2026-11-30',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
