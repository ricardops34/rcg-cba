import type { SituacaoEntrega } from '@plataforma/contracts';
import { quemEntrega, type Transporte } from '../rastreio/entrega';
import {
  acompanhaEntrega,
  foraDoRastreio,
  resumirEntrega,
} from './entrega-orcamento';

const nota = (situacao: SituacaoEntrega | null, transportadora = 'T') => ({
  situacao,
  transportadora,
});

describe('resumirEntrega', () => {
  it('com várias notas, só é Entregue quando todas foram', () => {
    expect(
      resumirEntrega([nota('entregue'), nota('em_transito')], null)?.situacao,
    ).toBe('em_transito');
    expect(
      resumirEntrega([nota('entregue'), nota('entregue')], null)?.situacao,
    ).toBe('entregue');
  });

  it('antes de faturar mostra a transportadora do pedido', () => {
    expect(resumirEntrega([], 'EXPRESSO TAL')).toEqual({
      situacao: null,
      transportadora: 'EXPRESSO TAL',
    });
    expect(resumirEntrega([], null)).toBeNull();
  });
});

describe('foraDoRastreio', () => {
  const agora = new Date('2026-12-15T12:00:00Z');
  const n = (entregaSituacao: string | null, dia: string) => ({
    entregaSituacao,
    dtEmissao: new Date(`${dia}T00:00:00Z`),
  });

  it('só a nota em aberto e mais antiga que a janela', () => {
    expect(foraDoRastreio(n('aguardando', '2025-10-28'), 30, agora)).toBe(true);
    expect(foraDoRastreio(n('em_transito', '2026-11-01'), 30, agora)).toBe(
      true,
    );
    expect(foraDoRastreio(n('aguardando', '2026-12-14'), 30, agora)).toBe(
      false,
    );
    expect(foraDoRastreio(n('aguardando', '2026-11-01'), 120, agora)).toBe(
      false,
    );
    expect(foraDoRastreio(n('entregue', '2025-10-28'), 30, agora)).toBe(false);
    expect(foraDoRastreio(n('propria', '2025-10-28'), 30, agora)).toBe(false);
  });
});

describe('acompanhaEntrega', () => {
  const quemLeva = (t: Transporte) =>
    quemEntrega(t, new Set(['11111111']), ['NOSSO CARRO']);
  const pedido = (nome: string | null) => ({ nome, documento: null });
  const daNota = (nome: string | null, situacao: string | null = null) => ({
    entregaSituacao: situacao,
    transportadoraNome: nome,
    transportadoraDocumento: null,
  });

  it('com o rastreio desligado nunca mostra', () => {
    expect(
      acompanhaEntrega(false, [daNota('KM')], pedido('KM'), quemLeva),
    ).toBe(false);
  });

  it('entrega própria não mostra, antes nem depois de faturar', () => {
    const proprio = pedido('Nosso Carro');
    expect(acompanhaEntrega(true, [], proprio, quemLeva)).toBe(false);
    expect(
      acompanhaEntrega(true, [daNota('NOSSO CARRO')], pedido(null), quemLeva),
    ).toBe(false);
    expect(acompanhaEntrega(true, [daNota(null)], proprio, quemLeva)).toBe(
      false,
    );
  });

  it('sem transportadora informada não mostra', () => {
    expect(acompanhaEntrega(true, [], pedido(null), quemLeva)).toBe(false);
    expect(acompanhaEntrega(true, [daNota(null)], pedido(null), quemLeva)).toBe(
      false,
    );
  });

  it('mostra quando alguma nota vai por transportadora', () => {
    expect(acompanhaEntrega(true, [], pedido('KM'), quemLeva)).toBe(true);
    expect(
      acompanhaEntrega(
        true,
        [daNota('NOSSO CARRO', 'propria'), daNota('KM', 'aguardando')],
        pedido('NOSSO CARRO'),
        quemLeva,
      ),
    ).toBe(true);
  });
});
