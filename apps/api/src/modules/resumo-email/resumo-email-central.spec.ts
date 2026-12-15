import { HORARIO_COMERCIAL_PADRAO } from '@plataforma/contracts';
import { AgendaEnvio } from './resumo-email-config.service';
import {
  ResumoEmailCentralService,
  periodoDaCentral,
} from './resumo-email-central.service';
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
  situacaoSefaz: 'autorizada',
  xml: { conteudo: NFE },
  ...o,
});

const servico = (docs: object[]) => {
  const tx = {
    documentoRecebido: {
      findMany: jest.fn(() => Promise.resolve(docs)),
      count: jest.fn(() => Promise.resolve(docs.length)),
    },
  };
  const s = new ResumoEmailCentralService(
    {
      withTenant: (_: string, f: (t: unknown) => unknown) => f(tx),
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

  it('a chave do período diz o tipo', () => {
    expect(tipoDoPeriodo('CX2026-12-15')).toBe('central');
    expect(tipoDoPeriodo('teste:central:2026-12-15T13:00:00Z')).toBe('central');
    expect(tipoDoPeriodo('2026-12-15')).toBe('resumo');
  });

  it('número, série, valor e chave no corpo; DANFE e XML anexados', async () => {
    const { s, tx } = servico([doc()]);
    const r = await s.montar('emp', terca);
    for (const t of ['4567', CHAVE, '130,50', '14/12/2026'])
      expect(r.html).toContain(t);
    expect(r.html).not.toContain('DISTRIBUIDORA');
    expect(r.assunto).toContain('1 documento enviado ao ERP');
    expect(r.anexos.map((a) => a.nome)).toEqual([
      'danfe_dacte_2026-12-14.pdf',
      'xml_2026-12-14.zip',
    ]);
    expect(r.anexos[0].conteudo.subarray(0, 4).toString()).toBe('%PDF');
    expect(r.anexos[1].conteudo.subarray(0, 2).toString()).toBe('PK');
    expect(tx.documentoRecebido.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          empresaId: 'emp',
          envioErp: 'gravado',
          modelo: { in: ['55', '57'] },
        }) as unknown,
      }),
    );
  });

  it('XML ilegível não derruba o e-mail: avisa e manda o resto', async () => {
    const { s } = servico([
      doc(),
      doc({ numero: '9', xml: { conteudo: '<x/>' } }),
    ]);
    const r = await s.montar('emp', terca);
    expect(r.html).toContain('1 documento ficou sem o DANFE ou DACTE');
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
    const r = await s.montar('emp', terca);
    expect(r.html).toContain('Os XML passaram do tamanho de um e-mail');
    expect(r.anexos).toEqual([]);
  });

  it('sem documento: nada a enviar, e a prévia diz isso', async () => {
    const { s } = servico([]);
    expect(await s.temDocumentos('emp', terca)).toBe(false);
    const r = await s.montar('emp', terca);
    expect(r.html).toContain('Nenhum documento enviado ao ERP no período');
    expect(r.anexos).toEqual([]);
  });
});
