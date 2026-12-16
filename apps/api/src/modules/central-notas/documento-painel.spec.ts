import {
  montarPainel,
  tipoDaNota,
  type DocumentoCentral,
  type NotaLancada,
} from './documento-painel';

const RAIZ = '11222333';
const chave = (modelo: string, raiz = '99888777') =>
  `5026${'12'}${raiz}000166${modelo}${'0'.repeat(22)}`;
const dia = (d: string) => new Date(`${d}T00:00:00Z`);
const FORN = {
  codigoErp: '000001',
  razaoSocial: 'FORNECEDOR A',
  cnpjCpf: '99888777000166',
};

const nota = (o: Partial<NotaLancada> = {}): NotaLancada => ({
  chaveNfe: chave('55'),
  especieFiscal: 'SPED',
  dtEmissao: dia('2026-12-01'),
  dtEntrada: dia('2026-12-05'),
  vlrBruto: 100,
  classificacao: null,
  fornecedor: FORN,
  cliente: null,
  ...o,
});
const doc = (o: Partial<DocumentoCentral> = {}): DocumentoCentral => ({
  modelo: '55',
  dtEmissao: dia('2026-12-10'),
  valorTotal: 50,
  situacaoSefaz: 'autorizada',
  situacao: 'recebido',
  emitenteDocumento: '99888777000166',
  emitenteNome: 'FORN A',
  notaEntrada: null,
  fornecedor: FORN,
  cliente: null,
  ...o,
});
const painel = (n: NotaLancada[], d: DocumentoCentral[] = []) =>
  montarPainel(n, d, RAIZ, '2026-12-15');

describe('Dashboard de documentos', () => {
  it('a chave diz o tipo; sem ela, a espécie', () => {
    const t = (chaveNfe: string | null, especieFiscal: string | null) =>
      tipoDaNota({ chaveNfe, especieFiscal });
    expect(chave('55')).toHaveLength(44);
    expect(t(chave('55'), 'SPED')).toBe('nfe');
    expect(t(chave('57'), 'SPED')).toBe('cte');
    expect(t(chave('66'), 'NF3E')).toBeNull();
    expect(t(null, 'NFS ')).toBe('nfse');
    expect(t('', 'NFS-e')).toBe('nfse');
    expect(t(null, 'CTE')).toBe('cte');
    expect(t(null, 'NFCE')).toBeNull();
    expect(t(null, null)).toBeNull();
  });

  it('lançado vem da nota de entrada e a lançar, da Central, sem repetir', () => {
    const r = painel(
      [nota(), nota({ chaveNfe: null, especieFiscal: 'NFS', vlrBruto: 30 })],
      [
        doc(),
        // Já lançado: está nas notas de entrada, não conta de novo.
        doc({ notaEntrada: { classificacao: 'classificada' } }),
      ],
    );
    expect(r.meses).toEqual([
      {
        tipo: 'nfe',
        mes: '2026-12',
        lancados: { quantidade: 1, valor: 100 },
        aLancar: { quantidade: 1, valor: 50 },
        diasAteLancar: 4,
        comDias: 1,
      },
      expect.objectContaining({
        tipo: 'nfse',
        lancados: { quantidade: 1, valor: 30 },
      }),
    ]);
    expect(r.participantes.find((p) => p.tipo === 'nfe')).toMatchObject({
      chave: FORN.cnpjCpf,
      lancados: { quantidade: 1 },
      aLancar: { quantidade: 1 },
    });
  });

  it('pré-nota está a lançar, e conta uma vez', () => {
    const r = painel(
      [nota({ classificacao: 'pre_nota' })],
      [doc({ notaEntrada: { classificacao: 'pre_nota' } })],
    );
    expect(r.meses).toHaveLength(1);
    expect(r.meses[0]).toMatchObject({
      lancados: { quantidade: 0 },
      aLancar: { quantidade: 1 },
    });
    expect(r.idades[0].preNota.quantidade).toBe(1);
  });

  it('nota da própria empresa fora; outra espécie à parte', () => {
    const r = painel([
      nota({ chaveNfe: chave('55', RAIZ) }),
      nota({ chaveNfe: null, especieFiscal: 'NF3E', vlrBruto: 7 }),
    ]);
    expect(r.meses).toEqual([]);
    expect(r.outros).toEqual({ quantidade: 1, valor: 7 });
  });

  it('idade do que falta; cancelado e ignorado fora', () => {
    const r = painel(
      [],
      [
        doc({ dtEmissao: dia('2026-12-08') }),
        doc({ dtEmissao: dia('2026-12-07') }),
        doc({ dtEmissao: dia('2026-11-15') }),
        doc({ dtEmissao: dia('2026-11-14') }),
        doc({ situacaoSefaz: 'cancelada' }),
        doc({ modelo: '57', situacao: 'ignorado' }),
      ],
    );
    const [nfe] = r.idades;
    expect(
      [nfe.ate7, nfe.de8a30, nfe.acima30].map((x) => x.quantidade),
    ).toEqual([1, 2, 1]);
    expect(r.cancelados.nfe).toBe(1);
    expect(r.ignorados.cte).toBe(1);
  });

  it('entrada antes da emissão não puxa a média de dias', () => {
    const r = painel([nota({ dtEntrada: dia('2026-11-30') })]);
    expect(r.meses[0]).toMatchObject({ diasAteLancar: 0, comDias: 0 });
  });
});
