import {
  AgendaEnvio,
  ResumoEmailConfigService,
  diasDasMetas,
  diasUteisRestantes,
  ehAniversario,
  referenciaDoPeriodo,
  mudouDepoisDaHora,
} from './resumo-email-config.service';
import {
  proximosAniversarios,
  tipoDoPeriodo,
} from './resumo-email-envio.service';
import { sinalDoCliente, type HistoricoCliente } from './resumo-email-carteira';
import { writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  periodoDoResumo,
  ResumoEmailMontagemService,
} from './resumo-email-montagem.service';
import { HORARIO_COMERCIAL_PADRAO, RESUMO_ITENS } from '@plataforma/contracts';

const util = (d: string) => {
  const s = new Date(`${d}T00:00:00Z`).getUTCDay();
  return s !== 0 && s !== 6 && d !== '2026-12-25';
};

const agenda = new AgendaEnvio(util, HORARIO_COMERCIAL_PADRAO);

describe('Resumo por e-mail — quando envia', () => {
  const svc = new ResumoEmailConfigService({} as never, {} as never);
  // Horas locais de Campo Grande (UTC-4).
  const local = (dia: string, hora: string) =>
    new Date(`${dia}T${hora}:00-04:00`);
  const devido = (
    periodicidade: 'diaria' | 'semanal' | 'mensal',
    dia: number,
    agora: Date,
    hora = '08:00',
    ag = agenda,
  ) => svc.periodoDevido({ periodicidade, dia }, hora, agora, ag);

  it('só na hora configurada: depois dela, nada retroativo', () => {
    expect(
      devido('diaria', 1, local('2026-12-03', '08:30'), '09:00'),
    ).toBeNull();
    expect(devido('diaria', 1, local('2026-12-03', '09:00'), '09:00')).toBe(
      '2026-12-03',
    );
    expect(devido('diaria', 1, local('2026-12-03', '08:29'))).toBe(
      '2026-12-03',
    );
    // Ligado ou religado mais tarde: espera o próximo dia.
    for (const hora of ['08:30', '16:00', '17:59', '18:00'])
      expect(devido('diaria', 1, local('2026-12-03', hora))).toBeNull();
    // Nem com uma hora antiga gravada antes das 8h.
    expect(
      devido('diaria', 1, local('2026-12-03', '07:30'), '07:00'),
    ).toBeNull();
  });

  it('ligado depois da hora de hoje, mesmo poucos minutos: só no próximo', () => {
    const agora = local('2026-12-03', '08:10');
    const depois = (mudou: Date) => mudouDepoisDaHora(agora, '08:00', [mudou]);
    expect(depois(local('2026-12-03', '08:05'))).toBe(true);
    expect(depois(local('2026-12-03', '07:50'))).toBe(false);
    // No dia seguinte a mudança de ontem já vale.
    expect(
      mudouDepoisDaHora(local('2026-12-04', '08:01'), '08:00', [
        local('2026-12-03', '08:05'),
      ]),
    ).toBe(false);
  });

  it('nunca em fim de semana ou feriado, em nenhuma periodicidade', () => {
    for (const dia of ['2026-12-25', '2026-12-26', '2026-12-27']) {
      const agora = local(dia, '10:00');
      expect(devido('diaria', 1, agora)).toBeNull();
      expect(devido('semanal', 5, agora)).toBeNull();
      expect(devido('mensal', Number(dia.slice(8)), agora)).toBeNull();
    }
  });

  it('semanal no dia da semana escolhido (4 = quinta); mensal no dia do mês', () => {
    const quinta = local('2026-12-03', '08:10');
    expect(devido('semanal', 4, quinta)).toBe('S2026-12-03');
    expect(devido('semanal', 1, quinta)).toBeNull();
    expect(devido('mensal', 3, quinta)).toBe('M2026-12');
    expect(devido('mensal', 2, quinta)).toBeNull();
  });

  it('semanal e mensal em dia não útil vão no útil seguinte, uma vez só', () => {
    // Natal na sexta: vai na segunda, 28/12, com a chave do dia original.
    const segunda = local('2026-12-28', '08:10');
    expect(devido('semanal', 5, segunda)).toBe('S2026-12-25');
    expect(devido('mensal', 26, segunda)).toBe('M2026-12');
    expect(devido('semanal', 5, local('2026-12-29', '08:10'))).toBeNull();
    expect(devido('mensal', 26, local('2026-12-29', '08:10'))).toBeNull();
  });

  it('mensal adiado para o mês seguinte continua cobrindo o período dele', () => {
    // 28/02/2027 é domingo.
    const agora = local('2027-03-01', '08:10');
    const chave = devido('mensal', 28, agora)!;
    expect(chave).toBe('M2027-02');
    expect(
      periodoDoResumo('mensal', referenciaDoPeriodo(chave, agora)).rotulo,
    ).toBe('janeiro de 2027');
    expect(
      periodoDoResumo('semanal', referenciaDoPeriodo('S2026-12-25', agora))
        .rotulo,
    ).toBe('18/12 a 24/12/2026');
  });

  it('próximo envio semanal de segunda: 07/12 às 8h locais', () => {
    expect(
      svc.proximo(
        { periodicidade: 'semanal', dia: 1 },
        '08:00',
        local('2026-12-03', '07:30'),
        agenda,
      ),
    ).toBe('2026-12-07T12:00:00.000Z');
  });

  it('segue o horário da empresa: abertura, intervalo, sexta mais curta', () => {
    const faixa = (diaSemana: number, horaInicio: string, horaFim: string) => ({
      diaSemana,
      horaInicio,
      horaFim,
    });
    // Fecha na segunda; quinta com intervalo; sexta até 16h; abre no sábado.
    const ag = new AgendaEnvio(util, [
      faixa(2, '07:00', '17:00'),
      faixa(4, '13:00', '17:00'),
      faixa(4, '07:00', '11:00'),
      faixa(5, '07:00', '16:00'),
      faixa(6, '07:00', '11:00'),
    ]);
    const em = (dia: string, agora: string, hora: string) =>
      devido('diaria', 1, local(dia, agora), hora, ag);
    expect(em('2026-12-03', '07:00', '06:00')).toBe('2026-12-03');
    expect(em('2026-12-03', '06:45', '06:00')).toBeNull();
    // No intervalo não sai; marcado para ele, vai na volta.
    expect(em('2026-12-03', '12:00', '07:00')).toBeNull();
    expect(em('2026-12-03', '13:00', '11:30')).toBe('2026-12-03');
    // Marcado para depois de fechar: uma hora antes do fechamento.
    expect(em('2026-12-04', '14:45', '17:30')).toBeNull();
    expect(em('2026-12-04', '15:00', '17:30')).toBe('2026-12-04');
    // Sábado não é dia útil, mesmo com a empresa aberta.
    expect(em('2026-12-05', '08:00', '08:00')).toBeNull();
    // Semanal de segunda, com a empresa fechada: vai na terça.
    expect(
      devido('semanal', 1, local('2026-12-08', '08:00'), '08:00', ag),
    ).toBe('S2026-12-07');
    expect(
      svc.proximo(
        { periodicidade: 'diaria', dia: 1 },
        '17:30',
        local('2026-12-04', '08:00'),
        ag,
      ),
    ).toBe(local('2026-12-04', '15:00').toISOString());
  });

  it('domingo gravado antes vira segunda', async () => {
    const cfg = await new ResumoEmailConfigService(
      {} as never,
      {
        obterBoolean: (_: string, __: string, d: boolean) => Promise.resolve(d),
        obterTexto: () => Promise.resolve(null),
        obterNumero: (_: string, p: string, d: number) =>
          Promise.resolve(p === 'RESUMO_VENDEDOR_DIA' ? 7 : d),
      } as never,
    ).ler('emp');
    expect(cfg.vendedor.dia).toBe(1);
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

  it('diária de segunda: do último dia útil (sexta) até domingo', () => {
    expect(agenda.anterior('2026-12-07')).toBe('2026-12-04');
    // Natal na sexta: a segunda cobre desde a quinta.
    expect(agenda.anterior('2026-12-28')).toBe('2026-12-24');
    const p = periodoDoResumo(
      'diaria',
      new Date('2026-12-07T12:00:00Z'),
      '2026-12-04',
    );
    expect(p.rotulo).toBe('04/12 a 06/12/2026');
    expect([p.dias, p.metaMes, p.mes?.dias]).toEqual([3, 12, 6]);
  });

  it('diária: mês que fecha no fim de semana aparece fechado na segunda', () => {
    // 02/08/2027 é segunda; a sexta foi 30/07.
    const p = periodoDoResumo(
      'diaria',
      new Date('2027-08-02T12:00:00Z'),
      '2027-07-30',
    );
    expect([p.metaMes, p.metaAno, p.fracaoMes]).toEqual([7, 2027, 1]);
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
              perfil: { tipo: perfis[v.id] ?? 'outro' },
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
    const d = await montar({ ger: 'supervisor', sup: 'gerente' });
    const por = Object.fromEntries(d.map((x) => [x.usuarioId, x.publico]));
    expect(por['u-ger']).toBe('supervisor');
    expect(por['u-sup']).toBe('gerente');
  });

  it('perfil do tipo Vendedor recebe como vendedor, mesmo com gente abaixo', async () => {
    const d = await montar({ ger: 'vendedor', sup: 'vendedor' });
    const por = Object.fromEntries(d.map((x) => [x.usuarioId, x.publico]));
    expect(por['u-ger']).toBe('vendedor');
    expect(por['u-sup']).toBe('vendedor');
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
        // Ativos e não desligados (linhas das metas): v3 está inativo.
        findMany: ({ where }: { where?: { desligado?: boolean } } = {}) =>
          ok(
            where?.desligado === false
              ? [{ id: 'v1' }, { id: 'v2' }]
              : [{ id: 'v1' }],
          ),
        findFirst: () => ok({ id: 'v1' }),
      },
      parametroEmpresa: { findFirst: () => ok(null) },
      feriado: {
        findMany: () => ok([{ data: new Date('2026-12-25T00:00:00Z') }]),
      },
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
              aniversario: null,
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
              aniversario: null,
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
      dashboardGerencial: () =>
        ok({
          resumo: { realizado: 50000, objetivo: 100000, percRealizado: 50 },
          linhas: [
            {
              vendedorId: 'v1',
              nome: 'RUBENS',
              objetivo: 60000,
              realizado: 20000,
              percRealizado: 33.3,
            },
            {
              vendedorId: 'v2',
              nome: 'ANA',
              objetivo: 40000,
              realizado: 30000,
              percRealizado: 75,
            },
            { nome: 'PARADO', objetivo: 0, realizado: 0, percRealizado: 0 },
            {
              vendedorId: 'v3',
              nome: 'INATIVO',
              objetivo: 0,
              realizado: 5000,
              percRealizado: 0,
            },
          ],
        }),
      vendasPorDia: () =>
        ok([
          { vendedorId: 'v1', dia: '2026-12-03', valor: 8000 },
          { vendedorId: 'v1', dia: '2026-12-10', valor: 12000 },
          { vendedorId: 'v2', dia: '2026-12-08', valor: 18000 },
          { vendedorId: 'v2', dia: '2026-12-22', valor: 12000 },
        ]),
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
        aniversario: null,
      },
      { periodicidade: 'semanal', itens: todos },
      30,
      hoje,
    );
    writeFileSync(join(tmpdir(), 'resumo-previa.html'), r.html);
    expect(r.assunto).toBe(
      '[RESUMO] Seu resumo comercial — 26/11 a 02/12/2026',
    );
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

  it('vendedor: só os números dele, mesmo que a hierarquia alcance mais gente', async () => {
    const s = servico();
    const { objetivos, acompanhamento } = s as unknown as {
      objetivos: { dashboard: jest.Mock };
      acompanhamento: { orcamentos: () => Promise<unknown> };
    };
    const dashboard = jest.spyOn(objetivos, 'dashboard');
    acompanhamento.orcamentos = () =>
      ok({
        linhas: [
          { vendedorId: 'v0', valorAprovado: 999000 },
          { vendedorId: 'v1', valorAprovado: 12000 },
        ],
        total: { valorAprovado: 1011000 },
      });
    const r = await s.montar(
      'emp',
      {
        publico: 'vendedor',
        usuarioId: 'u1',
        nome: 'JOAO',
        email: 'j@x.com',
        vendedorId: 'v1',
        aniversario: null,
      },
      { periodicidade: 'semanal', itens: ['metas', 'orcamentos'] },
      30,
      hoje,
    );
    expect(dashboard.mock.calls[0][2]).toMatchObject({ vendedorId: 'v1' });
    expect(r.html).toContain('12 mil');
    expect(r.html).not.toContain('999');
    expect(r.html).not.toContain('1.011');
  });

  it('aniversário: felicita pelo primeiro nome, com a mensagem da empresa', async () => {
    const dest = {
      publico: 'gerente' as const,
      usuarioId: 'u3',
      nome: 'MARIA SOUZA',
      email: 'm@x.com',
      vendedorId: 'v3',
      aniversario: '12-04',
    };
    const padrao = await servico().montarAniversario('emp', dest, '');
    expect(padrao.assunto).toBe('Feliz aniversário, Maria!');
    expect(padrao.html).toContain('equipe da RCG');
    const propria = await servico().montarAniversario(
      'emp',
      dest,
      'Parabéns, {nome}!\n\nUm abraço <da diretoria>.',
    );
    expect(propria.html).toContain('Parabéns, Maria!');
    expect(propria.html).toContain('&lt;da diretoria&gt;');
    expect(propria.html).not.toMatch(/<a\b/i);
  });

  it('metas da equipe: total, quanto falta por dia útil e a linha de cada vendedor', async () => {
    const r = await servico().montarMetas(
      'emp',
      {
        publico: 'supervisor',
        usuarioId: 'u2',
        nome: 'GABRIEL',
        email: 'g@x.com',
        vendedorId: 'v9',
        aniversario: null,
      },
      // 28/12/2026, 08:10 local: restam 28, 29, 30 e 31 (4 dias úteis).
      new Date('2026-12-28T12:10:00Z'),
    );
    expect(r.assunto).toBe('[METAS] Metas da equipe — 50% em dezembro de 2026');
    expect(r.html).toContain('R$ 50 mil de R$ 100 mil');
    // Faltam R$ 50 mil em 4 dias úteis.
    expect(r.html).toContain('R$ 12,5 mil por dia útil');
    expect(r.html).toContain('RUBENS');
    expect(r.html).toContain('ANA');
    writeFileSync(join(tmpdir(), 'resumo-metas.html'), r.html);
    // O mês em semanas, com a projeção.
    expect(r.html).toContain('Semana a semana');
    expect(r.html).toContain('5ª semana, 28 a 31/12');
    expect(r.html).toContain('Projeção do mês');
    // Sem meta e sem venda no mês: fora da tabela.
    expect(r.html).not.toContain('PARADO');
    // Vendedor inativo ou desligado não aparece (17/12/2026).
    expect(r.html).not.toContain('INATIVO');
    expect(r.html).not.toMatch(/<a\b/i);
  });

  it('metas: só as partes escolhidas para o perfil', async () => {
    const r = await servico().montarMetas(
      'emp',
      {
        publico: 'supervisor',
        usuarioId: 'u2',
        nome: 'GABRIEL',
        email: 'g@x.com',
        vendedorId: 'v9',
        aniversario: null,
      },
      new Date('2026-12-28T12:10:00Z'),
      ['meta', 'projecao'],
    );
    expect(r.html).toContain('R$ 50 mil de R$ 100 mil');
    expect(r.html).toContain('Projeção do mês');
    expect(r.html).not.toContain('por dia útil ·');
    expect(r.html).not.toContain('Semana a semana');
    expect(r.html).not.toContain('Por vendedor');
    expect(r.html).not.toContain('RUBENS');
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
        aniversario: null,
      },
      { periodicidade: 'semanal', itens: todos },
      30,
      new Date('2026-12-20T11:30:00Z'),
    );
    writeFileSync(join(tmpdir(), 'resumo-equipe.html'), r.html);
    expect(r.assunto).toBe(
      '[RESUMO] Resumo comercial da equipe — 13/12 a 19/12/2026',
    );
    // Sem link nenhum, nem o do rodapé padrão.
    expect(r.html).not.toMatch(/<a\s|href=/i);
    expect(r.html).not.toContain('MARIA DA SILVA');
    expect(r.html).toContain('Projeção do mês');
    expect(r.html).toContain('Gerencial &gt; Dashboard Gerencial');
  });
});

describe('Aniversário e metas — quando envia', () => {
  const svc = new ResumoEmailConfigService({} as never, {} as never);
  const perfil = { ativo: true, itens: [] };
  const metas = {
    ativo: true,
    hora: '08:00',
    diaMeio: 15,
    diasFinais: 5,
    perfis: {
      vendedor: perfil,
      supervisor: perfil,
      gerente: perfil,
      diretoria: perfil,
    },
  };

  it('metas em dezembro/2026: toda semana menos a primeira, dia 15 e os 5 últimos dias úteis', () => {
    expect([...diasDasMetas('2026-12-01', 15, 5, util)].sort()).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-15',
      '2026-12-21',
      '2026-12-24',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ]);
  });

  it('segunda-feira de feriado: a semana sai no dia útil seguinte', () => {
    const feriado = (d: string) => d !== '2026-12-07' && util(d);
    const dias = diasDasMetas('2026-12-01', 15, 5, feriado);
    expect(dias.has('2026-12-07')).toBe(false);
    expect(dias.has('2026-12-08')).toBe(true);
  });

  it('dia do meio em fim de semana vai para o dia útil seguinte', () => {
    // 15/11/2026 é domingo.
    expect(diasDasMetas('2026-11-01', 15, 5, util).has('2026-11-16')).toBe(
      true,
    );
    expect(diasDasMetas('2026-11-01', 15, 5, util).has('2026-11-15')).toBe(
      false,
    );
  });

  it('metas só a partir da hora, com a chave do dia', () => {
    // 15/12/2026 07:30 e 08:10 em Campo Grande (UTC-4).
    expect(
      svc.metasDevido(metas, new Date('2026-12-15T11:30:00Z'), agenda),
    ).toBeNull();
    expect(
      svc.metasDevido(metas, new Date('2026-12-15T12:10:00Z'), agenda),
    ).toBe('MT2026-12-15');
    // 18:00 local: fora do horário comercial.
    expect(
      svc.metasDevido(metas, new Date('2026-12-15T22:00:00Z'), agenda),
    ).toBeNull();
    expect(
      svc.metasDevido(metas, new Date('2026-12-16T12:10:00Z'), agenda),
    ).toBeNull();
    expect(
      svc.proximoMetas(metas, new Date('2026-12-16T12:10:00Z'), agenda),
    ).toBe('2026-12-21T12:00:00.000Z');
  });

  it('dias úteis que restam contam o dia de hoje', () => {
    expect(diasUteisRestantes('2026-12-28', util)).toBe(4);
    expect(diasUteisRestantes('2026-12-31', util)).toBe(1);
  });

  it('aniversário no dia; 29/02 lembrado em 28/02 fora do ano bissexto', () => {
    expect(ehAniversario('12-04', '2026-12-04')).toBe(true);
    expect(ehAniversario('12-05', '2026-12-04')).toBe(false);
    expect(ehAniversario(null, '2026-12-04')).toBe(false);
    expect(ehAniversario('02-29', '2027-02-28')).toBe(true);
    expect(ehAniversario('02-29', '2028-02-28')).toBe(false);
    expect(ehAniversario('02-29', '2028-02-29')).toBe(true);
  });

  it('histórico: o tipo sai da chave do período', () => {
    expect(tipoDoPeriodo('A2026')).toBe('aniversario');
    expect(tipoDoPeriodo('teste:aniversario:2026-12-04T10:00:00Z')).toBe(
      'aniversario',
    );
    expect(tipoDoPeriodo('MT2026-12-15')).toBe('metas');
    expect(tipoDoPeriodo('M2026-12')).toBe('resumo');
    expect(tipoDoPeriodo('S2026-12-03')).toBe('resumo');
    expect(tipoDoPeriodo('teste:2026-12-04T10:00:00Z')).toBe('resumo');
  });

  it('próximos aniversários a partir de hoje, de todos (06/12/2026)', () => {
    const d = (
      usuarioId: string,
      aniversario: string | null,
      publico: 'vendedor' | 'diretoria' = 'vendedor',
    ) => ({
      publico,
      usuarioId,
      nome: usuarioId,
      email: null,
      vendedorId: null,
      aniversario,
    });
    const r = proximosAniversarios(
      [
        d('jan', '01-10'),
        d('dez', '12-20'),
        d('hoje', '12-04'),
        d('dir', '12-05', 'diretoria'),
        d('sem', null),
      ],
      new Date('2026-12-04T15:00:00Z'),
    );
    expect(r.map((x) => x.usuarioId)).toEqual(['hoje', 'dir', 'dez', 'jan']);
    expect(r[0].dia).toBe('04/12');
  });

  it('aniversariantes: usuário ativo com data entra uma vez, com o público do resumo se tiver', async () => {
    const tx = {
      usuarioEmpresa: {
        findMany: jest.fn(() =>
          Promise.resolve([
            // Já está no resumo como vendedor: não repete.
            {
              usuario: {
                id: 'u-ana',
                nome: 'Ana',
                email: 'a@x.com',
                aniversariante: { dia: 2, mes: 3, ano: 1990 },
              },
            },
            {
              usuario: {
                id: 'u-caio',
                nome: 'Caio',
                email: ' c@x.com ',
                aniversariante: { dia: 15, mes: 7, ano: null },
              },
            },
          ]),
        ),
      },
    };
    const lista = await new ResumoEmailConfigService(
      {} as never,
      {} as never,
    ).aniversariantes(tx as never, 'emp', [
      {
        publico: 'vendedor',
        usuarioId: 'u-ana',
        nome: 'Ana',
        email: 'ana@vendas.com',
        vendedorId: 'v1',
        aniversario: '03-01',
      },
      {
        publico: 'diretoria',
        usuarioId: 'u-dir',
        nome: 'Dir',
        email: null,
        vendedorId: null,
        aniversario: null,
      },
    ]);
    expect(
      lista.map((d) => [d.usuarioId, d.publico, d.aniversario, d.email]),
    ).toEqual([
      ['u-ana', 'vendedor', '03-01', 'ana@vendas.com'],
      ['u-caio', 'usuario', '07-15', 'c@x.com'],
    ]);
    const where = (
      tx.usuarioEmpresa.findMany.mock.calls[0] as unknown[]
    )[0] as {
      where: { usuario: { perfil: unknown; aniversariante: unknown } };
    };
    expect(where.where.usuario.perfil).toEqual({ administraPlataforma: false });
    expect(where.where.usuario.aniversariante).toEqual({ isNot: null });
  });
});
