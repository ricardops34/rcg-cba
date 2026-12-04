import { ResumoEmailConfigService } from './resumo-email-config.service';
import { sinalDoCliente, type HistoricoCliente } from './resumo-email-carteira';
import { writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  periodoDoResumo,
  ResumoEmailMontagemService,
} from './resumo-email-montagem.service';
import { RESUMO_ITENS } from '@plataforma/contracts';

const util = (d: string) => {
  const s = new Date(`${d}T00:00:00Z`).getUTCDay();
  return s !== 0 && s !== 6 && d !== '2026-12-25';
};

describe('Resumo por e-mail — quando envia', () => {
  const svc = new ResumoEmailConfigService({} as never, {} as never);
  // Quinta-feira, 03/12/2026, 07:30 em Campo Grande (11:30 UTC).
  const quinta730 = new Date('2026-12-03T11:30:00Z');

  it('antes da hora não envia; depois, envia o período do dia', () => {
    const cedo = new Date('2026-12-03T10:30:00Z'); // 06:30 local
    expect(
      svc.periodoDevido(
        { periodicidade: 'diaria', dia: 1 },
        '07:00',
        cedo,
        util,
        true,
      ),
    ).toBeNull();
    expect(
      svc.periodoDevido(
        { periodicidade: 'diaria', dia: 1 },
        '07:00',
        quinta730,
        util,
        true,
      ),
    ).toBe('2026-12-03');
  });

  it('diária só em dia útil, quando pedido', () => {
    const natal = new Date('2026-12-25T12:00:00Z');
    expect(
      svc.periodoDevido(
        { periodicidade: 'diaria', dia: 1 },
        '07:00',
        natal,
        util,
        true,
      ),
    ).toBeNull();
    expect(
      svc.periodoDevido(
        { periodicidade: 'diaria', dia: 1 },
        '07:00',
        natal,
        util,
        false,
      ),
    ).toBe('2026-12-25');
  });

  it('semanal no dia da semana escolhido (4 = quinta); mensal no dia do mês', () => {
    expect(
      svc.periodoDevido(
        { periodicidade: 'semanal', dia: 4 },
        '07:00',
        quinta730,
        util,
        true,
      ),
    ).toBe('S2026-12-03');
    expect(
      svc.periodoDevido(
        { periodicidade: 'semanal', dia: 1 },
        '07:00',
        quinta730,
        util,
        true,
      ),
    ).toBeNull();
    expect(
      svc.periodoDevido(
        { periodicidade: 'mensal', dia: 3 },
        '07:00',
        quinta730,
        util,
        true,
      ),
    ).toBe('M2026-12');
  });

  it('próximo envio semanal de segunda: 07/12 às 7h locais', () => {
    expect(
      svc.proximo(
        { periodicidade: 'semanal', dia: 1 },
        '07:00',
        quinta730,
        util,
        true,
      ),
    ).toBe('2026-12-07T11:00:00.000Z');
  });
});

describe('Resumo por e-mail — o que cobre', () => {
  const quinta = new Date('2026-12-03T11:30:00Z');

  it('diária: ontem; metas do mês até ontem', () => {
    const p = periodoDoResumo('diaria', quinta);
    expect(p.rotulo).toBe('02/12/2026');
    expect(p.de.toISOString()).toBe('2026-12-02T04:00:00.000Z');
    expect(p.ate.toISOString()).toBe('2026-12-03T04:00:00.000Z');
    expect([p.metaMes, p.metaAno, p.dias]).toEqual([12, 2026, 1]);
  });

  it('semanal: os 7 dias anteriores', () => {
    const p = periodoDoResumo('semanal', quinta);
    expect(p.rotulo).toBe('26/11 a 02/12/2026');
    expect(p.dias).toBe(7);
  });

  it('mensal: o mês anterior fechado', () => {
    const p = periodoDoResumo('mensal', quinta);
    expect([p.metaMes, p.metaAno, p.fracaoMes, p.dias]).toEqual([
      11, 2026, 1, 30,
    ]);
    expect(p.rotulo).toBe('novembro de 2026');
  });
});

describe('Resumo por e-mail — quem recebe', () => {
  const ok = <T>(v: T) => Promise.resolve(v);
  const vend = (
    id: string,
    usuarioId: string,
    superiorId: string | null,
    email: string | null = null,
  ) => ({
    id,
    nome: id.toUpperCase(),
    email,
    superiorId,
    usuarioId,
  });
  const montar = (perfis: Record<string, string>) => {
    const vendedores = [
      vend('ger', 'u-ger', null),
      vend('sup', 'u-sup', 'ger'),
      vend('ana', 'u-ana', 'sup', 'ana@vendas.com'),
      vend('bia', 'u-bia', 'sup'),
    ];
    const tx = {
      vendedor: {
        findMany: jest.fn(({ select }: { select: Record<string, boolean> }) =>
          ok(
            select.email
              ? vendedores
              : vendedores.map((v) => ({ id: v.id, superiorId: v.superiorId })),
          ),
        ),
      },
      usuario: {
        findMany: jest.fn(() =>
          ok(
            vendedores.map((v) => ({
              id: v.usuarioId,
              nome: v.nome,
              email: `${v.id}@login.com`,
              perfil: { nome: perfis[v.id] ?? 'Vendedor' },
            })),
          ),
        ),
      },
      usuarioEmpresa: {
        findMany: jest.fn(() =>
          ok([
            {
              usuario: { id: 'u-dir', nome: 'Diretor', email: 'dir@login.com' },
            },
            { usuario: { id: 'u-ger', nome: 'GER', email: 'ger@login.com' } },
          ]),
        ),
      },
    };
    return new ResumoEmailConfigService({} as never, {} as never).destinatarios(
      tx as never,
      'emp',
    );
  };

  it('sem perfis de supervisão: a estrutura decide; e-mail do cadastro de vendedor, senão o do usuário', async () => {
    const d = await montar({});
    const por = Object.fromEntries(
      d.map((x) => [x.usuarioId, [x.publico, x.email]]),
    );
    expect(por).toEqual({
      'u-ger': ['gerente', 'ger@login.com'],
      'u-sup': ['supervisor', 'sup@login.com'],
      'u-ana': ['vendedor', 'ana@vendas.com'],
      'u-bia': ['vendedor', 'bia@login.com'],
      // Quem já é vendedor não entra de novo como diretoria.
      'u-dir': ['diretoria', 'dir@login.com'],
    });
  });

  it('o perfil vence a estrutura', async () => {
    const d = await montar({ ger: 'Supervisor', sup: 'Gerente' });
    const por = Object.fromEntries(d.map((x) => [x.usuarioId, x.publico]));
    expect(por['u-ger']).toBe('supervisor');
    expect(por['u-sup']).toBe('gerente');
  });
});

describe('Resumo por e-mail — sinais da carteira', () => {
  const hoje = new Date('2026-12-03T12:00:00Z');
  const dias = (n: number) => new Date(hoje.getTime() - n * 86_400_000);
  const h = (over: Partial<HistoricoCliente>): HistoricoCliente => ({
    clienteId: 'c1',
    vendedorId: 'v1',
    compras: 6,
    meses: 6,
    valor: 6000,
    primeira: dias(200),
    ultima: dias(50),
    contatado: false,
    ...over,
  });

  it('chance de compra: regular, passou do ciclo (30 dias), sem atendimento', () => {
    expect(sinalDoCliente(h({}), hoje)).toMatchObject({
      oportunidade: true,
      risco: false,
      potencial: 1000,
    });
  });

  it('atendido na janela não é chance (já está sendo trabalhado)', () => {
    expect(sinalDoCliente(h({ contatado: true }), hoje).oportunidade).toBe(
      false,
    );
  });

  it('risco de perda: parado há mais que o dobro do ciclo (e 45+ dias)', () => {
    const s = sinalDoCliente(h({ ultima: dias(70) }), hoje);
    expect(s).toMatchObject({
      risco: true,
      oportunidade: false,
      valorMensal: 500,
    });
  });

  it('cliente de poucas compras não entra em nenhum dos dois', () => {
    expect(sinalDoCliente(h({ compras: 2, meses: 2 }), hoje)).toMatchObject({
      risco: false,
      oportunidade: false,
    });
  });
});

describe('Resumo por e-mail — cartões, gráfico, sem link e sem dado pessoal', () => {
  const ok = <T>(v: T) => Promise.resolve(v);
  const hoje = new Date('2026-12-03T11:30:00Z');
  const dias = (q: number) => new Date(hoje.getTime() - q * 86_400_000);

  function servico() {
    const tx = {
      vendedor: {
        findMany: () => ok([{ id: 'v1' }]),
        findFirst: () => ok({ id: 'v1' }),
      },
      parametroEmpresa: { findFirst: () => ok(null) },
      lead: { count: () => ok(2) },
      atividade: { count: () => ok(4) },
      $queryRaw: (sql: { strings?: string[] } | string[]) => {
        // Chamada como template: o 1º argumento é o array de textos.
        const texto = (Array.isArray(sql) ? sql : (sql.strings ?? [])).join(
          ' ',
        );
        if (texto.includes('WITH RECURSIVE')) return ok([{ id: 'v1' }]);
        if (texto.includes('WITH compras'))
          return ok([
            {
              clienteId: 'c1',
              vendedorId: 'v1',
              compras: 6,
              meses: 6,
              valor: 6000,
              primeira: dias(200),
              ultima: dias(50),
              contatado: false,
            },
            {
              clienteId: 'c2',
              vendedorId: 'v1',
              compras: 6,
              meses: 6,
              valor: 12000,
              primeira: dias(200),
              ultima: dias(70),
              contatado: false,
            },
          ]);
        return ok([
          { vendedorId: 'v1', ano: 2026, mes: 11, valor: 50000 },
          { vendedorId: 'v1', ano: 2026, mes: 12, valor: 6560 },
        ]);
      },
    };
    const prisma = {
      withTenant: (_: string, fn: (t: unknown) => unknown) => fn(tx),
      empresa: {
        findFirst: () =>
          ok({
            nomeFantasia: 'RCG',
            razaoSocial: 'RCG LTDA',
            cnpj: '1',
            alias: null,
            logoUrl: null,
          }),
      },
    };
    const objetivos = {
      dashboard: () =>
        ok({
          objetivoValor: 63525,
          realizadoValor: 6560.32,
          percRealizado: 10.33,
          objetivoClientes: 40,
          clientesPositivados: 11,
          percBase: 8.8,
          baseTotal: 125,
        }),
    };
    const resp = (extra: Record<string, unknown>) => ({
      periodoDias: 30,
      linhas: [{ vendedorId: 'v1', vendedor: 'RUBENS', ...extra }],
      total: extra,
    });
    const acompanhamento = {
      carteira: () =>
        ok(
          resp({
            clientes: 125,
            cobertos: 61,
            contatados: 20,
            pctCobertura: 48.8,
            comprou: 47,
            semMovimento: 64,
          }),
        ),
      orcamentos: () =>
        ok(
          resp({
            total: 19,
            aprovado: 13,
            valorAprovado: 12044.08,
            pctConversao: 68,
          }),
        ),
      atendimento: () =>
        ok(resp({ conversas: 10, mediaMin: 12, semResposta: 1 })),
      comodato: () =>
        ok({
          ...resp({ comComodato: 5, semCompra: 2, semAplicaveis: 1 }),
          detalhe: [{ cliente: 'MARIA DA SILVA', vendedor: 'RUBENS' }],
        }),
    };
    return new ResumoEmailMontagemService(
      prisma as never,
      objetivos as never,
      acompanhamento as never,
      { obterTexto: () => ok('#0b5394') } as never,
    );
  }
  const todos = [...RESUMO_ITENS];

  it('vendedor: um cartão por item, o gráfico de vendas e onde está o detalhe', async () => {
    const r = await servico().montar(
      'emp',
      {
        publico: 'vendedor',
        usuarioId: 'u1',
        nome: 'JOAO GABRIEL NISHIDA',
        email: 'j@x.com',
        vendedorId: 'v1',
      },
      { periodicidade: 'semanal', itens: todos },
      30,
      hoje,
    );
    writeFileSync(join(tmpdir(), 'resumo-previa.html'), r.html);
    expect(r.assunto).toBe('Seu resumo comercial — 26/11 a 02/12/2026');
    expect(r.html).toContain('Olá, Joao!');
    expect(r.html).toContain('Resumo semanal');
    expect(r.html).toContain('#0b5394');
    for (const rotulo of [
      'Meta do mês',
      'Vendas até ontem',
      'Cobertura da carteira',
      'Chance de compra',
      'Risco de perda',
      'Comodato sem venda',
      'Leads com passo atrasado',
      'Orçamentos aprovados',
      'Tempo de resposta',
      'Atividades atrasadas',
    ])
      expect(r.html).toContain(rotulo);
    expect(r.html).toContain('Vendas — últimos 6 meses');
    expect(r.html).toContain('Detalhes em');
    expect(r.html).toContain('Comercial &gt; Dashboard');
    // Dia 3: cedo para projetar.
    expect(r.html).toContain('cedo para projetar');
    expect(r.html).not.toContain('Não foi possível calcular');
  });

  it('não leva link nenhum nem dado pessoal de cliente', async () => {
    const r = await servico().montar(
      'emp',
      {
        publico: 'supervisor',
        usuarioId: 'u2',
        nome: 'GABRIEL',
        email: 'g@x.com',
        vendedorId: 'v9',
      },
      { periodicidade: 'semanal', itens: todos },
      30,
      new Date('2026-12-20T11:30:00Z'),
    );
    writeFileSync(join(tmpdir(), 'resumo-equipe.html'), r.html);
    expect(r.assunto).toBe('Resumo comercial da equipe — 13/12 a 19/12/2026');
    // Sem link nenhum, nem o do rodapé padrão.
    expect(r.html).not.toMatch(/<a\s|href=/i);
    expect(r.html).not.toContain('MARIA DA SILVA');
    expect(r.html).toContain('Projeção do mês');
    expect(r.html).toContain('Gerencial &gt; Dashboard Gerencial');
  });
});
