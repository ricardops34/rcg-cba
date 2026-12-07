import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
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
  opcoes: {
    vendedorDoUsuario: string | null;
    subordinados: number;
    outroLead?: boolean;
    cliente?: { id: string; razaoSocial: string };
    receita?: unknown;
  },
) {
  type Dados = { data: Record<string, unknown> };
  const gravados = {
    eventos: [] as Record<string, unknown>[],
    distribuicoes: [] as Record<string, unknown>[],
  };
  const ok = <T>(v: T) => Promise.resolve(v);
  const tx = {
    lead: {
      findFirst: jest.fn(({ where }: { where: { id?: unknown } }) =>
        ok(
          typeof where.id === 'object'
            ? opcoes.outroLead
              ? { id: 'outro' }
              : null
            : { ...lead },
        ),
      ),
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
    cliente: {
      findFirst: jest.fn(() => ok(opcoes.cliente ?? null)),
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
  const prospeccao = {
    empresaDoCnpj: jest.fn(() =>
      opcoes.receita instanceof Error
        ? Promise.reject(opcoes.receita)
        : ok(opcoes.receita ?? null),
    ),
    gravarEmpresaNoLead: jest.fn(() => ok(null)),
  };
  const service = new LeadsService(
    prisma as never,
    geo as never,
    prospeccao as never,
  );
  return { service, gravados, lead, prospeccao };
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

  it('ajustar os dados: separa o que completou do que alterou', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]);
    const { service, gravados, lead } = montar(
      leadBase({ vendedorId: RUBENS, nome: 'Jose', email: null }),
      { vendedorDoUsuario: RUBENS, subordinados: 0 },
    );
    await service.atualizar(EMPRESA, usuario('u-rubens', 'Rubens'), 'lead-1', {
      nome: 'José Silva',
      email: 'jose@x.com',
    });
    expect(lead).toMatchObject({ nome: 'José Silva' });
    expect(gravados.eventos).toEqual([
      expect.objectContaining({
        descricao: 'Rubens completou: e-mail; alterou: nome',
      }),
    ]);
  });

  describe('CNPJ informado', () => {
    beforeEach(() =>
      (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]),
    );
    const dono = { vendedorDoUsuario: RUBENS, subordinados: 0 };

    it('acha na base da Receita: preenche os dados e registra', async () => {
      const { service, gravados, prospeccao, lead } = montar(
        leadBase({ vendedorId: RUBENS }),
        {
          ...dono,
          receita: { cnpj: '11222333000181', razao_social: 'PADARIA X' },
        },
      );
      await service.atualizar(
        EMPRESA,
        usuario('u-rubens', 'Rubens'),
        'lead-1',
        {
          cnpj: '11222333000181',
        },
      );
      expect(lead.cnpj).toBe('11222333000181');
      expect(prospeccao.gravarEmpresaNoLead).toHaveBeenCalled();
      expect(gravados.eventos).toEqual([
        expect.objectContaining({
          tipo: 'cnpj_vinculado',
          descricao:
            'Rubens informou o CNPJ 11.222.333/0001-81: PADARIA X — dados da Receita preenchidos',
        }),
      ]);
    });

    it('CNPJ de outro lead é recusado', async () => {
      const { service } = montar(leadBase({ vendedorId: RUBENS }), {
        ...dono,
        outroLead: true,
      });
      await expect(
        service.atualizar(EMPRESA, usuario('u-rubens', 'Rubens'), 'lead-1', {
          cnpj: '11222333000181',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('CNPJ que já é cliente: o lead é ligado a ele', async () => {
      const { service, gravados, lead } = montar(
        leadBase({ vendedorId: RUBENS }),
        { ...dono, cliente: { id: 'cli-1', razaoSocial: 'PADARIA X LTDA' } },
      );
      await service.atualizar(
        EMPRESA,
        usuario('u-rubens', 'Rubens'),
        'lead-1',
        {
          cnpj: '11222333000181',
        },
      );
      expect(lead).toEqual(
        expect.objectContaining({ clienteId: 'cli-1', situacao: 'convertido' }),
      );
      expect(gravados.eventos.map((e) => e.tipo)).toEqual(
        expect.arrayContaining(['cnpj_vinculado', 'convertido']),
      );
    });

    it('base fora do ar não impede gravar o CNPJ', async () => {
      const { service, gravados, lead } = montar(
        leadBase({ vendedorId: RUBENS }),
        { ...dono, receita: new Error('timeout') },
      );
      await service.atualizar(
        EMPRESA,
        usuario('u-rubens', 'Rubens'),
        'lead-1',
        {
          cnpj: '11222333000181',
        },
      );
      expect(lead.cnpj).toBe('11222333000181');
      expect(gravados.eventos[0].descricao).toContain(
        'base da Receita indisponível',
      );
    });
  });
});

describe('LeadsService — distribuição em lote', () => {
  it('vendedor sem equipe não distribui', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]);
    const { service } = montar(leadBase(), {
      vendedorDoUsuario: RUBENS,
      subordinados: 0,
    });
    await expect(
      service.distribuirEmLote(EMPRESA, usuario('u-rubens', 'Rubens'), {
        leadIds: ['lead-1'],
        vendedorId: RUBENS,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('supervisor não entrega a vendedor fora da equipe', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS, 'sup']);
    const { service } = montar(leadBase(), {
      vendedorDoUsuario: 'sup',
      subordinados: 1,
    });
    await expect(
      service.distribuirEmLote(EMPRESA, usuario('u-sup', 'Gabriel'), {
        leadIds: ['lead-1'],
        vendedorId: 'vend-de-outra-equipe',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('LeadsService — trabalhar o lead (03/12/2026)', () => {
  afterEach(() => jest.clearAllMocks());
  const trabalho = (over: Record<string, unknown> = {}) =>
    leadBase({
      etapa: 'novo',
      etapaEm: new Date(Date.now() - 3 * 86400000),
      tentativas: 0,
      ultimoContatoEm: null,
      primeiroAtendimentoEm: null,
      proximoPassoEm: null,
      proximoPassoTipo: null,
      ...over,
    });

  it('supervisão registra contato no lead da fila: tentativa, etapa e evidência, sem "primeiro atendimento"', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue(null);
    const { service, gravados, lead } = montar(trabalho(), {
      vendedorDoUsuario: null,
      subordinados: 0,
    });
    jest.spyOn(service, 'obter').mockResolvedValue({} as never);
    await service.registrarContato(
      EMPRESA,
      usuario('u-adm', 'Admin'),
      'lead-1',
      { canal: 'ligacao', resultado: 'nao_atendeu' },
    );
    expect(lead).toEqual(
      expect.objectContaining({
        etapa: 'tentando_contato',
        primeiroAtendimentoEm: null,
        situacao: 'novo',
      }),
    );
    expect(gravados.eventos.map((e) => e.tipo)).toEqual(['contato', 'etapa']);
    expect(String(gravados.eventos[1].descricao)).toContain('(3 dias em Novo)');
    expect(gravados.eventos[1].detalhe).toMatchObject({
      de: 'novo',
      para: 'tentando_contato',
      automatica: true,
    });
  });

  it('vendedor não registra contato em lead de outro', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]);
    const { service } = montar(trabalho({ vendedorId: ANA }), {
      vendedorDoUsuario: RUBENS,
      subordinados: 0,
    });
    await expect(
      service.registrarContato(
        EMPRESA,
        usuario('u-rubens', 'Rubens'),
        'lead-1',
        {
          canal: 'ligacao',
          resultado: 'nao_atendeu',
        },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('dono fala com o responsável: primeiro atendimento, em conversa, passo antigo encerrado e novo marcado', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue([RUBENS]);
    const { service, gravados, lead } = montar(
      trabalho({
        vendedorId: RUBENS,
        etapa: 'tentando_contato',
        tentativas: 2,
        proximoPassoEm: new Date(Date.now() - 3600000),
        proximoPassoTipo: 'ligacao',
      }),
      { vendedorDoUsuario: RUBENS, subordinados: 0 },
    );
    jest.spyOn(service, 'obter').mockResolvedValue({} as never);
    const em = new Date(Date.now() + 86400000);
    await service.registrarContato(
      EMPRESA,
      usuario('u-rubens', 'Rubens'),
      'lead-1',
      {
        canal: 'whatsapp',
        resultado: 'falou_responsavel',
        proximoPasso: { em, tipo: 'visita' },
      },
    );
    expect(lead).toEqual(
      expect.objectContaining({
        etapa: 'em_conversa',
        situacao: 'em_atendimento',
        proximoPassoEm: em,
        proximoPassoTipo: 'visita',
      }),
    );
    expect(
      (lead as Record<string, unknown>).primeiroAtendimentoEm,
    ).toBeInstanceOf(Date);
    expect(gravados.eventos.map((e) => e.tipo)).toEqual([
      'contato',
      'primeiro_atendimento',
      'proximo_passo',
      'etapa',
    ]);
    expect(gravados.eventos[0].detalhe).toMatchObject({
      tentativa: 3,
      passoEncerrado: { atrasado: true },
    });
  });

  it('etapa à mão no Kanban grava quem trocou e o tempo na anterior; lead encerrado não troca', async () => {
    (resolverEscopoVendedores as jest.Mock).mockResolvedValue(null);
    const { service, gravados } = montar(trabalho({ etapa: 'em_conversa' }), {
      vendedorDoUsuario: null,
      subordinados: 0,
    });
    await service.atualizar(EMPRESA, usuario('u-sup', 'Gabriel'), 'lead-1', {
      etapa: 'qualificado',
    });
    expect(gravados.eventos[0]).toMatchObject({
      tipo: 'etapa',
      descricao:
        'Em conversa → Qualificado (3 dias em Em conversa) — por Gabriel',
      detalhe: { automatica: false },
    });

    const fechado = montar(trabalho({ situacao: 'descartado' }), {
      vendedorDoUsuario: null,
      subordinados: 0,
    });
    await expect(
      fechado.service.atualizar(
        EMPRESA,
        usuario('u-sup', 'Gabriel'),
        'lead-1',
        {
          etapa: 'qualificado',
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
