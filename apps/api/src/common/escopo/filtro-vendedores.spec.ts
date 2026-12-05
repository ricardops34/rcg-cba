import {
  combinarFiltroVendedor,
  escopoDeLeituraDoDocumento,
  vendedoresDoFiltro,
} from './escopo-vendedores';
import { filtrosLead } from '../../modules/leads/leads.service';

// Filtro de vendedor de seleção múltipla (docs/padrao-telas.md, 05/12/2026).
describe('Filtro de vários vendedores', () => {
  it('junta vendedorIds e o vendedorId antigo, sem repetir', () => {
    expect(vendedoresDoFiltro({})).toBeUndefined();
    expect(vendedoresDoFiltro({ vendedorId: 'a' })).toEqual(['a']);
    expect(
      vendedoresDoFiltro({ vendedorIds: ['a', 'b'], vendedorId: 'a' }),
    ).toEqual(['a', 'b']);
  });

  it('sem pedido: o escopo; com pedido: só o que está no escopo', () => {
    expect(combinarFiltroVendedor(null)).toEqual({});
    expect(combinarFiltroVendedor(['a', 'b'])).toEqual({
      vendedorId: { in: ['a', 'b'] },
    });
    expect(combinarFiltroVendedor(['a', 'b'], ['a', 'c'])).toEqual({
      vendedorId: { in: ['a'] },
    });
    expect(combinarFiltroVendedor(null, ['a', 'c'])).toEqual({
      vendedorId: { in: ['a', 'c'] },
    });
  });

  it('um só continua igual ao que era (igualdade, e vazio fora do escopo)', () => {
    expect(combinarFiltroVendedor(['a'], 'a')).toEqual({ vendedorId: 'a' });
    expect(combinarFiltroVendedor(['a'], 'x')).toEqual({
      vendedorId: { in: [] },
    });
  });

  it('documento: o pedido restringe dentro do alcance, nunca o alarga', () => {
    const c = escopoDeLeituraDoDocumento(['a'], ['a', 'b']);
    expect(c).toHaveLength(2);
    expect(c[1]).toEqual({ vendedorId: { in: ['a', 'b'] } });
  });

  it('leads: "fila" com vendedores é um ou outro', () => {
    expect(filtrosLead({ vendedorIds: ['fila'] }).AND).toEqual([
      { vendedorId: null },
    ]);
    expect(filtrosLead({ vendedorIds: ['fila', 'v1'] }).AND).toEqual([
      { OR: [{ vendedorId: null }, { vendedorId: { in: ['v1'] } }] },
    ]);
    expect(filtrosLead({ vendedorId: 'v1' }).AND).toEqual([
      { vendedorId: { in: ['v1'] } },
    ]);
    expect(filtrosLead({}).AND).toBeUndefined();
  });
});
