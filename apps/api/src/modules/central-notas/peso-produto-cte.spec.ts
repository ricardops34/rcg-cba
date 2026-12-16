import { pesoRealDoCte } from './documento-xml';
import {
  PesoProdutoCteService,
  pesoUnitario,
} from './peso-produto-cte.service';

const xml = (...q: [string, string, string][]) =>
  `<cteProc><CTe><infCte><infCTeNorm><infCarga>${q
    .map(
      ([u, t, n]) =>
        `<infQ><cUnid>${u}</cUnid><tpMed>${t}</tpMed><qCarga>${n}</qCarga></infQ>`,
    )
    .join('')}</infCarga></infCTeNorm></infCte></CTe></cteProc>`;

describe('Peso do produto pelo CT-e', () => {
  it('só vale o peso da balança, nunca o cubado nem a base de cálculo', () => {
    expect(
      pesoRealDoCte(
        xml(['01', 'PESO CUBADO', '900'], ['01', 'PESO REAL', '250']),
      ),
    ).toBe(250);
    expect(pesoRealDoCte(xml(['02', 'PESO BRUTO', '1.5']))).toBe(1500);
    expect(pesoRealDoCte(xml(['01', 'PESO CUBADO', '900']))).toBeNull();
    expect(
      pesoRealDoCte(xml(['01', 'PESO BASE DE CALCULO', '900'])),
    ).toBeNull();
    expect(pesoRealDoCte(xml(['03', 'VOLUMES', '9']))).toBeNull();
  });

  it('divide pela quantidade e recusa carga leve', () => {
    expect(pesoUnitario(250, 48)).toBe(5.2083);
    expect(pesoUnitario(5, 10)).toBeNull();
    expect(pesoUnitario(null, 10)).toBeNull();
  });

  it('grava só no produto vazio e passa ao próximo CT-e quando o peso não serve', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      $queryRaw: () =>
        Promise.resolve([
          {
            documentoId: 'd1',
            numero: '1',
            produtoId: 'p',
            noErp: true,
            quantidade: 100,
          },
          {
            documentoId: 'd2',
            numero: '2',
            produtoId: 'p',
            noErp: true,
            quantidade: 50,
          },
          {
            documentoId: 'd3',
            numero: '3',
            produtoId: 'p',
            noErp: true,
            quantidade: 10,
          },
        ]),
      documentoRecebidoXml: {
        findMany: () =>
          Promise.resolve([
            { documentoId: 'd1', conteudo: xml(['01', 'PESO CUBADO', '900']) },
            { documentoId: 'd2', conteudo: xml(['01', 'PESO BRUTO', '200']) },
            { documentoId: 'd3', conteudo: xml(['01', 'PESO BRUTO', '90']) },
          ]),
      },
      produto: { updateMany },
    };
    const s = new PesoProdutoCteService({
      withTenant: (_: string, f: (t: typeof tx) => unknown) => f(tx),
    } as never);
    expect(await s.preencherEmpresa('e')).toBe(1);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 'p',
        empresaId: 'e',
        OR: [{ pesoBruto: null }, { pesoBruto: 0 }],
      },
      data: expect.objectContaining({
        pesoBruto: 4,
        pesoBrutoOrigem: 'CT-e 2',
        pesoBrutoErp: 'pendente',
      }) as unknown,
    });
  });
});
