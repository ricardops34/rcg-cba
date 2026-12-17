import { HORARIO_COMERCIAL_PADRAO } from '@plataforma/contracts';
import {
  AgendaEnvio,
  ResumoEmailConfigService,
} from './resumo-email-config.service';
import {
  ResumoEmailCentralService,
  mesAnterior,
  nomeDoPdf,
  periodoDaCentral,
} from './resumo-email-central.service';
import { providenciaNoErp } from '../central-notas/cancelado-no-erp';
import { tipoDoPeriodo } from './resumo-email-envio.service';

jest.mock('./resumo-email-config.service', () => ({
  ...jest.requireActual<object>('./resumo-email-config.service'),
  carregarAgendaEnvio: () => Promise.resolve(agenda),
}));

const agenda = new AgendaEnvio((d) => {
  const s = new Date(`${d}T00:00:00Z`).getUTCDay();
  return s !== 0 && s !== 6 && d !== '2026-12-25';
}, HORARIO_COMERCIAL_PADRAO);

const CHAVE = '50261299888777000166550010000045671000045678';
const NFE = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc versao="4.00"><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><mod>55</mod><serie>1</serie><nNF>4567</nNF><natOp>VENDA</natOp><dhEmi>2026-12-05T09:00:00-04:00</dhEmi><tpNF>1</tpNF><finNFe>1</finNFe></ide>
<emit><CNPJ>99888777000166</CNPJ><xNome>DISTRIBUIDORA TESTE</xNome><enderEmit><UF>SP</UF></enderEmit></emit>
<dest><CNPJ>11222333000181</CNPJ><xNome>EMPRESA</xNome></dest>
<det nItem="1"><prod><cProd>A</cProd><xProd>AGUA</xProd><NCM>48191000</NCM><CFOP>6102</CFOP><uCom>CX</uCom><qCom>10</qCom><vUnCom>12.5</vUnCom><vProd>125.00</vProd></prod></det>
<total><ICMSTot><vProd>125.00</vProd><vNF>130.50</vNF></ICMSTot></total>
</infNFe></NFe><protNFe><infProt><cStat>100</cStat></infProt></protNFe></nfeProc>`;

const doc = (o: object = {}) => ({
  chave: CHAVE,
  modelo: '55',
  numero: '4567',
  serie: '1',
  valorTotal: 130.5,
  emitenteNome: 'DISTRIBUIDORA TESTE',
  emitenteDocumento: '99888777000166',
  fornecedorId: null,
  clienteId: null,
  situacaoSefaz: 'autorizada',
  xml: { conteudo: NFE },
  ...o,
});

const servico = (docs: object[], antigos: object[] = []) => {
  const tx = {
    documentoRecebido: {
      findMany: jest.fn(() => Promise.resolve(docs)),
      count: jest.fn(() => Promise.resolve(docs.length)),
      groupBy: jest.fn(() => Promise.resolve(antigos)),
    },
  };
  const s = new ResumoEmailCentralService(
    {
      withTenant: (_: string, f: (t: unknown) => unknown) => f(tx),
      municipio: { findMany: () => Promise.resolve([]) },
    } as never,
    {
      envelope: (_: string, corpo: string) =>
        Promise.resolve({ html: corpo, anexos: [] }),
    } as never,
  );
  return { s, tx };
};
const terca = new Date('2026-12-15T13:00:00Z');

describe('Resumo por e-mail — Central de Notas', () => {
  it('cobre o dia anterior; na segunda, de sexta a domingo', () => {
    expect(periodoDaCentral(terca, agenda)).toMatchObject({
      desde: new Date('2026-12-14T04:00:00Z'),
      ate: new Date('2026-12-15T04:00:00Z'),
      texto: '14/12/2026',
    });
    expect(
      periodoDaCentral(new Date('2026-12-14T13:00:00Z'), agenda),
    ).toMatchObject({
      desde: new Date('2026-12-11T04:00:00Z'),
      ate: new Date('2026-12-14T04:00:00Z'),
      texto: '11/12/2026 a 13/12/2026',
    });
  });

  it('depois do feriado, desde o último dia útil', () => {
    // 25/12/2026 é feriado numa sexta: segunda, 28, cobre de quinta a domingo.
    expect(
      periodoDaCentral(new Date('2026-12-28T13:00:00Z'), agenda),
    ).toMatchObject({
      desde: new Date('2026-12-24T04:00:00Z'),
      ate: new Date('2026-12-28T04:00:00Z'),
      texto: '24/12/2026 a 27/12/2026',
    });
    expect(agenda.diaDeEnvio('2026-12-25')).toBe(false);
  });

  it('a chave do período diz o tipo', () => {
    expect(tipoDoPeriodo('CXnfe2026-12-15')).toBe('central_nfe');
    expect(tipoDoPeriodo('CXcte2026-12-15')).toBe('central_cte');
    expect(tipoDoPeriodo('CXnfse2026-12-15')).toBe('central_nfse');
    expect(tipoDoPeriodo('teste:central_nfse:2026-12-15T13:00:00Z')).toBe(
      'central_nfse',
    );
    // O e-mail único de antes, no histórico.
    expect(tipoDoPeriodo('CX2026-12-15')).toBe('central');
    expect(tipoDoPeriodo('teste:central:2026-12-15T13:00:00Z')).toBe('central');
    expect(tipoDoPeriodo('2026-12-15')).toBe('resumo');
  });

  it('mensal: sai no primeiro dia útil, uma vez no mês', () => {
    const config = new ResumoEmailConfigService({} as never, {} as never);
    const central = {
      ativo: false,
      mensal: true,
      hora: '08:00',
      porTipo: { nfe: [], cte: [], nfse: [] },
      canceladas: { ativo: false, usuarioIds: [] },
      usuarioIds: [],
    };
    const em = (dia: string) =>
      config.centralMensalDevido(central, new Date(`${dia}T12:00:00Z`), agenda);
    // 01/08/2026 é sábado: vai na segunda, dia 3, e só nela.
    expect(em('2026-08-01')).toBeNull();
    expect(em('2026-08-03')).toBe('CM2026-08');
    expect(em('2026-08-04')).toBeNull();
    expect(em('2026-12-01')).toBe('CM2026-12');
    expect(tipoDoPeriodo('CM2026-12')).toBe('central_mensal');
    expect(tipoDoPeriodo('teste:central_mensal:x')).toBe('central_mensal');
  });

  it('mensal: o mês anterior inteiro, também na virada do ano', () => {
    expect(mesAnterior(new Date('2027-01-04T13:00:00Z'))).toEqual({
      desde: new Date('2026-12-01T00:00:00Z'),
      ate: new Date('2027-01-01T00:00:00Z'),
      texto: 'dezembro de 2026',
    });
  });

  it('mensal: lista só o não lançado, com o fornecedor e sem anexos', async () => {
    const { s, tx } = servico([
      doc({ dtEmissao: new Date('2026-11-05T00:00:00Z'), envioErp: null }),
      doc({ modelo: '57', numero: '88', dtEmissao: null, envioErp: 'gravado' }),
    ]);
    const r = await s.montarMensal('emp', terca);
    for (const t of [
      '4567',
      '88',
      '05/11/2026',
      'NF-e',
      'CT-e',
      CHAVE,
      'DISTRIBUIDORA TESTE',
    ])
      expect(r.html).toContain(t);
    expect(r.assunto).toContain(
      '2 documentos de novembro de 2026 sem lançamento no ERP',
    );
    expect(r.anexos).toEqual([]);
    const { where } = (
      tx.documentoRecebido.findMany.mock.calls as unknown as {
        where: object;
      }[][]
    )[0][0];
    expect(JSON.stringify(where)).toContain('"notaEntradaId":null');
    expect(where).toMatchObject({
      empresaId: 'emp',
      dtEmissao: {
        gte: new Date('2026-11-01T00:00:00Z'),
        lt: new Date('2026-12-01T00:00:00Z'),
      },
    });
  });

  it('mensal: meses anteriores em totais, do mais novo ao mais antigo', async () => {
    const dia = (d: string, n: number, v: number) => ({
      dtEmissao: new Date(`${d}T00:00:00Z`),
      _count: n,
      _sum: { valorTotal: v },
    });
    const { s, tx } = servico(
      [],
      [
        dia('2026-09-30', 1, 10),
        dia('2026-10-01', 2, 20),
        dia('2026-10-31', 3, 30),
      ],
    );
    const r = await s.montarMensal('emp', terca);
    expect(r.assunto).toContain('e 6 de meses anteriores');
    expect(r.html).toContain('Todos os documentos do mês estão lançados');
    const linhas = [
      ...r.html.matchAll(
        /<strong>(\d\d\/\d{4})<\/strong><\/td>\s*<td[^>]*>(\d+)</g,
      ),
    ].map((m) => [m[1], m[2]]);
    expect(linhas).toEqual([
      ['10/2026', '5'],
      ['09/2026', '1'],
    ]);
    expect(tx.documentoRecebido.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          dtEmissao: { lt: new Date('2026-11-01T00:00:00Z') },
        }) as unknown,
      }),
    );
  });

  it('número, série, valor e chave no corpo; DANFE e XML anexados', async () => {
    const { s, tx } = servico([doc()]);
    const r = await s.montar('emp', 'nfe', terca);
    for (const t of ['4567', CHAVE, '130,50', '14/12/2026'])
      expect(r.html).toContain(t);
    expect(r.html).toContain('DISTRIBUIDORA TESTE');
    expect(r.assunto).toContain('1 NF-e recebida — 14/12/2026');
    expect(r.anexos.map((a) => a.nome)).toEqual([
      'danfe_2026-12-14.zip',
      'xml_2026-12-14.zip',
    ]);
    // O nome dos arquivos fica legível no zip.
    expect(r.anexos[0].conteudo.toString('latin1')).toContain(
      'NF - 000004567 - Distribuidora.pdf',
    );
    expect(r.anexos[1].conteudo.subarray(0, 2).toString()).toBe('PK');
    expect(tx.documentoRecebido.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          empresaId: 'emp',
          modelo: { in: ['55'] },
          xml: {
            is: {
              recebidoEm: {
                gte: new Date('2026-12-14T04:00:00Z'),
                lt: new Date('2026-12-15T04:00:00Z'),
              },
            },
          },
        }) as unknown,
      }),
    );
  });

  it('um PDF por nota, sem um apagar o outro no zip', async () => {
    const { s } = servico([doc(), doc({ serie: '2' })]);
    const zip = (
      await s.montar('emp', 'nfe', terca)
    ).anexos[0].conteudo.toString('latin1');
    expect(zip).toContain('NF - 000004567 - Distribuidora.pdf');
    expect(zip).toContain('NF - 000004567 - Distribuidora (2).pdf');
  });

  it.each([
    [{ fornecedor: { nomeFantasia: 'UNILEVER BRASIL' } }, 'NF', 'Unilever'],
    [{ fornecedor: { nomeFantasia: ' ' } }, 'NF', 'Distribuidora'],
    [{ emitenteNome: 'J R ATACADO LTDA' }, 'NF', 'J R Atacado'],
    [{ emitenteNome: 'BRF S.A.' }, 'NF', 'BRF'],
    [{ emitenteNome: 'A/B COMERCIO' }, 'NF', 'A B Comercio'],
    [{ modelo: '57' }, 'CT-e', 'Distribuidora'],
    [{ modelo: 'NFSE' }, 'NFS-e', 'Distribuidora'],
    [{ clienteId: 'c' }, 'NF', 'Devolução de cliente'],
    [{ emitenteDocumento: '12345678901' }, 'NF', 'Pessoa física'],
  ])('nome do PDF: %j', (o, tipo, nome) => {
    const d = { ...doc(), fornecedor: null, ...o } as never;
    expect(nomeDoPdf(d)).toBe(`${tipo} - 000004567 - ${nome}`);
  });

  it('um e-mail por tipo, cada um com os seus modelos', async () => {
    const { s, tx } = servico([doc({ modelo: 'NFSE', xml: null })]);
    const nfse = await s.montar('emp', 'nfse', terca);
    expect(nfse.assunto).toContain('1 NFS-e recebida');
    expect(nfse.html).not.toContain('CT-e');
    expect((await s.montar('emp', 'cte', terca)).assunto).toContain(
      '1 CT-e recebido',
    );
    const modelos = (
      tx.documentoRecebido.findMany.mock.calls as unknown as {
        where: { modelo: { in: string[] } };
      }[][]
    ).map(([c]) => c.where.modelo.in);
    expect(modelos).toEqual([['NFSE'], ['57', '67']]);
  });

  it('nome de cliente e de pessoa física não vai por e-mail', async () => {
    const { s } = servico([
      doc({ emitenteNome: 'CLIENTE X', clienteId: 'c' }),
      doc({ emitenteNome: 'JOSE Y', emitenteDocumento: '12345678901' }),
    ]);
    for (const { html } of [
      await s.montar('emp', 'nfe', terca),
      await s.montarMensal('emp', terca),
    ]) {
      expect(html).not.toMatch(/CLIENTE X|JOSE Y/);
      expect(html).toContain('Devolução de cliente');
      expect(html).toContain('Pessoa física');
    }
  });

  it('XML ilegível não derruba o e-mail: avisa e manda o resto', async () => {
    const { s } = servico([
      doc(),
      doc({ numero: '9', xml: { conteudo: '<x/>' } }),
    ]);
    const r = await s.montar('emp', 'nfe', terca);
    expect(r.html).toContain('1 documento ficou sem o DANFE');
    expect(r.anexos).toHaveLength(2);
  });

  it('XML grande demais para o e-mail fica de fora, com aviso', async () => {
    // Conteúdo que não comprime: o zip passa do limite.
    const { randomBytes } =
      jest.requireActual<typeof import('crypto')>('crypto');
    const { s } = servico([
      doc({
        xml: { conteudo: randomBytes(16 * 1024 * 1024).toString('base64') },
      }),
    ]);
    const r = await s.montar('emp', 'nfe', terca);
    expect(r.html).toContain('Os XML passaram do tamanho de um e-mail');
    expect(r.anexos).toEqual([]);
    // Sorteia e compacta 16 MB: com a máquina ocupada passa dos 5 s.
  }, 30_000);

  it('sem documento: nada a enviar, e a prévia diz isso', async () => {
    const { s } = servico([]);
    expect(await s.temDocumentos('emp', 'nfe', terca)).toBe(false);
    const r = await s.montar('emp', 'nfe', terca);
    expect(r.html).toContain('Não há NF-e no período');
    expect(r.anexos).toEqual([]);
  });

  it('canceladas: a providência depende do ponto em que a nota está no ERP', () => {
    const p = (modelo: string, classificacao?: string | null) =>
      providenciaNoErp({
        modelo,
        notaEntrada: classificacao === undefined ? null : { classificacao },
      });
    expect(p('55', 'classificada')).toContain('estorne a classificação');
    expect(p('55', null)).toContain('estorne a classificação');
    expect(p('57', 'pre_nota')).toContain('estorne a classificação');
    expect(p('55', 'pre_nota')).toContain('exclua a pré-nota');
    expect(p('55')).toContain('não lance a nota');
  });

  it('canceladas: aviso e lembrete, sem nome de cliente', async () => {
    const { s } = servico([
      doc({
        situacaoSefaz: 'cancelada',
        notaEntrada: { classificacao: 'classificada' },
      }),
      doc({
        emitenteNome: 'CLIENTE X',
        clienteId: 'c',
        notaEntrada: null,
      }),
    ]);
    const aviso = await s.montarCanceladas('emp', { ids: ['a', 'b'] });
    expect(aviso.assunto).toContain('2 documentos cancelados já enviados');
    expect(aviso.html).toContain('estorne a classificação');
    expect(aviso.html).not.toContain('CLIENTE X');
    const lembrete = await s.montarCanceladas('emp');
    expect(lembrete.assunto).toContain('seguem classificados no ERP');
    expect(tipoDoPeriodo('CCD2026-12-17')).toBe('central_cancelada');
    expect(tipoDoPeriodo('CCN2026-12-17T13:00:00.000Z')).toBe(
      'central_cancelada',
    );
    expect(tipoDoPeriodo('teste:central_cancelada:x')).toBe(
      'central_cancelada',
    );
  });
});
