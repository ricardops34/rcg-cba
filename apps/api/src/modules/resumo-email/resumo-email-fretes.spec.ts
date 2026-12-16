import type { EntregaLinha } from '@plataforma/contracts';
import { tipoDoPeriodo } from './resumo-email-envio.service';
import {
  ResumoEmailFretesService,
  nomeDoCliente,
} from './resumo-email-fretes.service';

const agora = new Date('2026-12-15T13:00:00Z');

const linha = (o: Partial<EntregaLinha>): EntregaLinha => ({
  notaId: 'n1',
  numero: '100',
  serie: '1',
  dtEmissao: '2026-12-01',
  cliente: { id: 'c1', codigoErp: '000123', razaoSocial: 'PADARIA SOL LTDA' },
  municipio: 'CAMPO GRANDE',
  uf: 'MS',
  vendedorNome: null,
  transportadoraChave: 't1',
  transportadoraNome: 'TRANSP RAPIDA',
  ctes: ['55'],
  situacao: 'em_transito',
  fase: 'em_transito',
  coletaEm: '2026-12-02',
  entregueEm: null,
  andamento: null,
  diasColeta: 1,
  dias: 14,
  prazoDias: 5,
  atrasada: true,
  vlrNota: 100,
  vlrFrete: null,
  ...o,
});

const servico = (
  linhas: EntregaLinha[],
  { documento = '11222333000181', rastreioAtivo = true } = {},
) => {
  const tx = {
    notaSaida: {
      findMany: ({ where }: { where: { id: { in: string[] } } }) =>
        Promise.resolve(
          where.id.in.map((id) => ({
            id,
            chaveNfe: `CHAVE-NFE-${id}`,
            entregaEventos: [
              {
                em: '2026-12-04T10:00:00',
                tipo: 'Pendência',
                descricao: 'DESTINATARIO <FECHADO>',
                cidade: 'DOURADOS',
                recebedor: 'FULANO DE TAL',
              },
            ],
            cliente: { cnpjCpf: documento },
          })),
        ),
    },
    documentoRecebido: {
      findMany: () =>
        Promise.resolve([
          {
            chave: 'CHAVE-CTE',
            numero: '55',
            serie: '3',
            dtEmissao: new Date('2026-12-02T00:00:00Z'),
            documentosReferenciados: ['CHAVE-NFE-n1', 'CHAVE-NFE-n2'],
          },
        ]),
    },
  };
  const consultarEmpresa = jest.fn(() =>
    Promise.resolve({
      linhas,
      transportadoras: [
        { chave: 't1', documento: '99888777000166', prazoDias: 5 },
      ],
      rastreioAtivo,
      mostraFrete: false,
    }),
  );
  const s = new ResumoEmailFretesService(
    {
      withTenant: (_: string, f: (t: unknown) => unknown) => f(tx),
    } as never,
    { consultarEmpresa } as never,
    {
      envelope: (_: string, corpo: string) =>
        Promise.resolve({ html: corpo, anexos: [] }),
    } as never,
    { obterNumero: () => Promise.resolve(30) } as never,
  );
  return { s, consultarEmpresa };
};

describe('Resumo por e-mail — Fretes', () => {
  it('a chave do período diz o tipo', () => {
    expect(tipoDoPeriodo('FR2026-12-15')).toBe('fretes');
    expect(tipoDoPeriodo('teste:fretes:x')).toBe('fretes');
  });

  it('transportadora, cliente, coleta, CT-e, NF-e e ocorrência no corpo', async () => {
    const { s, consultarEmpresa } = servico([
      linha({}),
      linha({ notaId: 'n2', numero: '101', fase: 'ocorrencia' }),
      linha({ notaId: 'n3', numero: '102', fase: 'entregue' }),
    ]);
    const r = await s.montar('emp', agora);
    expect(consultarEmpresa).toHaveBeenCalledWith(
      'emp',
      { de: '2026-09-16', ate: '2026-12-15' },
      agora,
    );
    expect(r.pendentes).toBe(2);
    expect(r.assunto).toContain('2 em atraso e 1 com ocorrência');
    for (const t of [
      'TRANSP RAPIDA',
      'PADARIA SOL LTDA',
      'CAMPO GRANDE / MS',
      '02/12/2026 (1 dia depois da nota)',
      'CHAVE-CTE',
      'CHAVE-NFE-n1',
      'CHAVE-NFE-n2',
      'Atraso de 9 dias',
      'DESTINATARIO &lt;FECHADO&gt;',
      'No mesmo CT-e, sem pendência: NF-e 102',
    ])
      expect(r.html).toContain(t);
    // As duas notas do mesmo CT-e saem numa carga só.
    expect(r.html.match(/CHAVE-CTE/g)).toHaveLength(1);
    expect(r.html).not.toContain('FULANO DE TAL');
  });

  it('entregue com atraso não é pendência; sem pendência, nada a enviar', async () => {
    const { s } = servico([linha({ fase: 'entregue' })]);
    const r = await s.montar('emp', agora);
    expect(r.pendentes).toBe(0);
    expect(r.html).toContain('Nenhum frete em atraso ou com ocorrência');
  });

  it('rastreio desligado: a prévia diz por que está vazia', async () => {
    const { s } = servico([], { rastreioAtivo: false });
    expect((await s.montar('emp', agora)).html).toContain(
      'rastreio de entregas está desligado',
    );
  });

  it('nome de pessoa física e de MEI não vai por e-mail', async () => {
    const jose = (razaoSocial: string) => ({
      id: 'c',
      codigoErp: '000777',
      razaoSocial,
    });
    const pf = 'Pessoa física · código 000777';
    expect(nomeDoCliente(jose('JOSE Y'), '123.456.789-01')).toBe(pf);
    expect(nomeDoCliente(jose('JOSE Y'), null)).toBe(pf);
    for (const r of ['JOSE Y 12345678901', '11.222.333 JOSE Y'])
      expect(nomeDoCliente(jose(r), '11222333000181')).toBe(pf);
    expect(nomeDoCliente(jose('SOL 2000 LTDA'), '11222333000181')).toBe(
      'SOL 2000 LTDA · código 000777',
    );

    const { s } = servico([linha({ cliente: jose('JOSE Y') })], {
      documento: '12345678901',
    });
    expect((await s.montar('emp', agora)).html).not.toContain('JOSE Y');
  });
});
