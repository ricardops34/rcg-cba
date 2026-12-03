import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  LeadsOrganizacaoService,
  digitosTelefone,
} from './leads-organizacao.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

jest.mock('../../common/escopo/escopo-vendedores', () => ({
  resolverEscopoVendedores: jest.fn(),
}));
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';

const EMP = 'emp';
const usuario = { id: 'u1', nome: 'Gabriel' } as unknown as AuthenticatedUser;
type Reg = Record<string, unknown>;

function lead(id: string, over: Reg = {}): Reg {
  return {
    id,
    empresaId: EMP,
    nome: null,
    empresaInformada: null,
    nomeFantasia: null,
    razaoSocial: null,
    telefone: null,
    telefone2: null,
    email: null,
    cnpj: null,
    conversaId: null,
    situacao: 'novo',
    vendedorId: null,
    mescladoEmId: null,
    observacao: null,
    dadosReceita: null,
    latitude: null,
    longitude: null,
    proximoPassoEm: null,
    tentativas: 0,
    ultimoContatoEm: null,
    primeiroAtendimentoEm: null,
    ...over,
  };
}

function montar(opcoes: {
  leads: Reg[];
  distribui: boolean;
  escopo: string[] | null;
  clientes?: Reg[];
  vendedorDoUsuario?: string | null;
}) {
  const ok = <T>(v: T) => Promise.resolve(v);
  const porId = new Map(opcoes.leads.map((l) => [l.id as string, l]));
  const eventos: Reg[] = [];
  const movidos: string[] = [];
  const mover = (nome: string) => ({
    updateMany: jest.fn(() => {
      movidos.push(nome);
      return ok({ count: 1 });
    }),
  });
  const tx = {
    lead: {
      findMany: jest.fn(({ where }: { where: { id: { not: string } } }) =>
        ok(
          opcoes.leads.filter((l) => !l.mescladoEmId && l.id !== where.id.not),
        ),
      ),
      findFirst: jest.fn(() => ok(null)),
      update: jest.fn(({ where, data }: { where: { id: string }; data: Reg }) =>
        ok(Object.assign(porId.get(where.id)!, data)),
      ),
      create: jest.fn(({ data }: { data: Reg }) => {
        const novo = { id: 'novo', ...data };
        porId.set('novo', novo);
        return ok(novo);
      }),
    },
    cliente: { findMany: jest.fn(() => ok(opcoes.clientes ?? [])) },
    leadEtiqueta: { findFirst: jest.fn(() => ok(null)) },
    leadEvento: {
      create: jest.fn(({ data }: { data: Reg }) => ok(eventos.push(data))),
      ...mover('eventos'),
    },
    leadPessoa: mover('pessoas'),
    leadDistribuicao: mover('distribuicoes'),
    atividade: mover('atividades'),
    orcamento: mover('orcamentos'),
    leadEtiquetaVinculo: {
      findMany: jest.fn(() => ok([])),
    },
    leadCnae: { count: jest.fn(() => ok(1)), ...mover('cnaes') },
    vendedor: {
      findFirst: jest.fn(() =>
        ok(opcoes.vendedorDoUsuario ? { id: opcoes.vendedorDoUsuario } : null),
      ),
    },
  };
  (resolverEscopoVendedores as jest.Mock).mockResolvedValue(opcoes.escopo);
  const leads = {
    distribui: jest.fn(() => ok(opcoes.distribui)),
    leadVisivel: jest.fn((_t: unknown, _e: string, _u: unknown, id: string) => {
      const l = porId.get(id);
      const visivel =
        l &&
        (opcoes.distribui ||
          (!!l.vendedorId &&
            (opcoes.escopo ?? []).includes(l.vendedorId as string)));
      return visivel
        ? ok(l)
        : Promise.reject(new NotFoundException('Lead não encontrado'));
    }),
    nomesVendedores: jest.fn(() => ok(new Map([['v1', 'Ana']]))),
    obter: jest.fn(() => ok({})),
    atualizar: jest.fn(() => ok({})),
  };
  const prisma = {
    withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
  };
  const service = new LeadsOrganizacaoService(prisma as never, leads as never);
  return { service, porId, eventos, movidos, leads, tx };
}

describe('LeadsOrganizacaoService', () => {
  afterEach(() => jest.clearAllMocks());

  it('telefone: DDI 55 e pontuação não atrapalham', () => {
    expect(digitosTelefone('+55 (67) 99988-7766')).toBe('67999887766');
    expect(digitosTelefone('(67) 99988-7766')).toBe('67999887766');
  });

  it('vendedor sem equipe não cria etiqueta', async () => {
    const { service } = montar({ leads: [], distribui: false, escopo: ['v1'] });
    await expect(
      service.salvarEtiqueta(EMP, usuario, null, { nome: 'VIP', cor: 'red' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('duplicados: o de outra carteira entra só na contagem', async () => {
    const { service } = montar({
      distribui: false,
      escopo: ['v1'],
      leads: [
        lead('l1', { vendedorId: 'v1', telefone: '5567999887766' }),
        lead('l2', { vendedorId: 'v1', telefone: '(67) 99988-7766' }),
        lead('l3', { vendedorId: 'v9', telefone: '67999887766' }),
        lead('l4', { vendedorId: 'v1', telefone: '67999880000' }),
      ],
      clientes: [
        {
          id: 'c1',
          razaoSocial: 'Padaria',
          nomeFantasia: null,
          codigoErp: '001',
          cnpjCpf: null,
          vendedorId: 'v9',
          telefone: '6799988-7766',
          telefone2: null,
          celular: null,
        },
      ],
    });
    const r = await service.duplicados(EMP, usuario, 'l1');
    expect(r.leads.map((l) => l.id)).toEqual(['l2']);
    expect(r.clientes).toEqual([]);
    expect(r.outros).toBe(2);
  });

  it('mesclar: o duplicado fica descartado apontando para o que ficou, e o histórico vem junto', async () => {
    const { service, porId, eventos, movidos } = montar({
      distribui: true,
      escopo: null,
      leads: [
        lead('fica', { nome: 'Padaria', tentativas: 1 }),
        lead('sai', {
          telefone: '67999887766',
          cnpj: '11222333000181',
          tentativas: 2,
          conversaId: 'conv-1',
        }),
      ],
    });
    await service.mesclar(EMP, usuario, 'fica', 'sai');
    expect(porId.get('sai')).toMatchObject({
      situacao: 'descartado',
      mescladoEmId: 'fica',
      cnpj: null,
      conversaId: null,
    });
    expect(porId.get('fica')).toMatchObject({
      telefone: '67999887766',
      cnpj: '11222333000181',
      conversaId: 'conv-1',
      tentativas: 3,
    });
    expect(movidos).toEqual(
      expect.arrayContaining([
        'eventos',
        'pessoas',
        'atividades',
        'orcamentos',
      ]) as unknown,
    );
    expect(eventos.map((e) => [e.leadId, e.tipo])).toEqual([
      ['fica', 'mesclado'],
      ['sai', 'descartado'],
    ]);
  });

  it('mesclar: lead que já virou cliente não some num outro', async () => {
    const { service } = montar({
      distribui: true,
      escopo: null,
      leads: [lead('fica'), lead('sai', { situacao: 'convertido' })],
    });
    await expect(
      service.mesclar(EMP, usuario, 'fica', 'sai'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('cadastro à mão pelo vendedor: ele fica como dono e já assumido', async () => {
    const { service, porId, leads } = montar({
      distribui: false,
      escopo: ['v1'],
      leads: [],
      vendedorDoUsuario: 'v1',
    });
    await service.criar(EMP, usuario, {
      empresaInformada: 'Mercado Bom',
      telefone: '(67) 99988-7766',
      vendedorId: 'v9',
    });
    expect(porId.get('novo')).toMatchObject({
      origem: 'manual',
      vendedorId: 'v1',
      situacao: 'em_atendimento',
      telefone: '67999887766',
    });
    expect(leads.atualizar).not.toHaveBeenCalled();
  });

  it('cadastro à mão pela supervisão entrega pelo caminho de sempre', async () => {
    const { service, porId, leads } = montar({
      distribui: true,
      escopo: null,
      leads: [],
    });
    await service.criar(EMP, usuario, { nome: 'Carlos', vendedorId: 'v1' });
    expect(porId.get('novo')).toMatchObject({ vendedorId: null });
    expect(leads.atualizar).toHaveBeenCalledWith(EMP, usuario, 'novo', {
      vendedorId: 'v1',
    });
  });
});
