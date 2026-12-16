import type { FreteNota } from '@plataforma/contracts';
import {
  acharRepetidos,
  montarCtes,
  porCliente,
  porMes,
  porTransportadora,
  type CteDoBanco,
} from './fretes-calculo';

const cte = (p: Partial<CteDoBanco> & { id: string }): CteDoBanco => ({
  chave: `chave-${p.id}`,
  numero: p.id,
  serie: '1',
  dtEmissao: new Date('2026-11-10T00:00:00Z'),
  emitenteDocumento: '11111111000101',
  emitenteNome: 'TRANSP A',
  valorTotal: 100,
  documentosReferenciados: [],
  notaEntradaId: null,
  pesoKg: null,
  volumes: null,
  cubagemM3: null,
  ...p,
});
const nota = (numero: string, valor: number, cliente: string): FreteNota => ({
  id: `n${numero}`,
  numero,
  valor,
  parceiro: {
    id: cliente,
    codigoErp: cliente,
    nome: cliente,
    municipio: null,
    uf: null,
  },
});
const notas = new Map([
  ['k1', nota('1', 3000, 'c1')],
  ['k2', nota('2', 1000, 'c2')],
]);
const montar = (lista: CteDoBanco[]) =>
  montarCtes(lista, notas, (k) => k, acharRepetidos(lista));

describe('Fretes — cálculo', () => {
  it('repetido é da mesma transportadora; redespacho e complemento não são', () => {
    const a = cte({ id: 'a', documentosReferenciados: ['k1', 'k2'] });
    const filial = cte({
      id: 'b',
      emitenteDocumento: '11111111000202',
      documentosReferenciados: ['k1'],
    });
    const outra = cte({
      id: 'c',
      emitenteDocumento: '22222222000101',
      documentosReferenciados: ['k1'],
    });
    const r = acharRepetidos([a, filial, outra]);
    expect(r.get('a')).toEqual(['b']);
    expect(r.get('b')).toEqual(['a']);
    expect(r.has('c')).toBe(false);
    expect(acharRepetidos([a, filial], new Set(['b'])).size).toBe(0);
  });

  it('reparte o frete entre os clientes pelo valor das notas', () => {
    const ctes = montar([
      cte({ id: 'a', documentosReferenciados: ['k1', 'k2'] }),
    ]);
    expect(ctes[0]).toMatchObject({ vlrNotas: 4000, percFrete: 2.5 });
    const r = porCliente(ctes, notas);
    expect(r.map((l) => [l.parceiro?.id, l.vlrFrete, l.percFrete])).toEqual([
      ['c1', 75, 2.5],
      ['c2', 25, 2.5],
    ]);
  });

  it('nota fora da plataforma não distorce o percentual, e o frete não some', () => {
    const lista = montar([
      cte({ id: 'a', documentosReferenciados: ['k2', 'x9'] }),
      cte({ id: 'b', valorTotal: 40 }),
    ]);
    expect(lista[0]).toMatchObject({ vlrNotas: null, percFrete: null });
    expect(lista[0].notas[1]).toMatchObject({ id: null, numero: 'x9' });
    const [t] = porTransportadora(lista, notas);
    // Metade do frete é da nota conhecida: 50 sobre 1.000.
    expect(t).toMatchObject({
      ctes: 2,
      notas: 2,
      vlrFrete: 140,
      vlrNotas: 1000,
      percFrete: 5,
    });
    const clientes = porCliente(lista, notas);
    expect(clientes.find((c) => !c.parceiro)?.vlrFrete).toBe(90);
    expect(clientes.reduce((s, c) => s + c.vlrFrete, 0)).toBe(140);
  });

  it('R$/kg só conta o frete de quem informou o peso', () => {
    const lista = montar([
      cte({
        id: 'a',
        pesoKg: 200,
        volumes: 8,
        documentosReferenciados: ['k1', 'k2'],
      }),
      cte({ id: 'b', valorTotal: 40, documentosReferenciados: ['k1'] }),
    ]);
    expect(lista[0]).toMatchObject({ freteKg: 0.5, cubagemM3: null });
    expect(lista[1]).toMatchObject({ pesoKg: null, freteKg: null });
    expect(porTransportadora(lista, notas)[0]).toMatchObject({
      vlrFrete: 140,
      pesoKg: 200,
      volumes: 8,
      freteKg: 0.5,
    });
    const r = porCliente(lista, notas);
    expect(r[0]).toMatchObject({ vlrFrete: 115, pesoKg: 150, freteKg: 0.5 });
    expect(porMes(lista, notas)[0].pesoKg).toBe(200);
  });

  it('o percentual do mês é sobre as notas transportadas, cada uma uma vez', () => {
    const r = porMes(
      montar([
        cte({
          id: 'a',
          dtEmissao: new Date('2026-10-05T00:00:00Z'),
          documentosReferenciados: ['k2'],
        }),
        cte({ id: 'b', documentosReferenciados: ['k1'] }),
        cte({ id: 'c', valorTotal: 50, documentosReferenciados: ['k1'] }),
      ]),
      notas,
    );
    expect(r.map((m) => [m.mes, m.ctes, m.vlrNotas, m.percFrete])).toEqual([
      ['2026-11', 2, 3000, 5],
      ['2026-10', 1, 1000, 10],
    ]);
  });
});
