import type { EventoEntrega } from '@plataforma/contracts';
import { mesclarEventos } from './eventos';

const ev = (
  em: string,
  descricao: string,
  extra: Partial<EventoEntrega> = {},
): EventoEntrega => ({
  em,
  tipo: 'Informativo',
  descricao,
  cidade: null,
  recebedor: null,
  comprovante: null,
  ...extra,
});

it('reenvio do mesmo aviso não duplica', () => {
  const a = ev('2026-12-17T10:00:00', 'SAIU');
  const uma = mesclarEventos([], [a], 'aviso');
  expect(mesclarEventos(uma, [a], 'aviso')).toHaveLength(1);
});

it('a consulta troca o que trouxe antes e mantém os avisos', () => {
  const gravados = mesclarEventos(
    [ev('2026-12-17T08:00:00', 'antiga')],
    [ev('2026-12-17T12:00:00', 'entregue', { tipo: 'Entrega' })],
    'aviso',
  );
  const r = mesclarEventos(
    gravados,
    [ev('2026-12-17T09:00:00', 'nova')],
    'consulta',
  );
  expect(r.map((e) => e.descricao)).toEqual(['nova', 'entregue']);
});

it('mesmo minuto: fica o da consulta, com o recebedor que só o aviso tinha', () => {
  const avisos = mesclarEventos(
    [],
    [
      ev('2026-12-17T12:00:30', 'ENTREGUE', {
        tipo: 'Entrega',
        recebedor: 'Fulano',
      }),
    ],
    'aviso',
  );
  const r = mesclarEventos(
    avisos,
    [ev('2026-12-17T12:00:00', 'Entregue', { tipo: 'Entrega' })],
    'consulta',
  );
  expect(r).toHaveLength(1);
  expect(r[0]).toMatchObject({ descricao: 'Entregue', recebedor: 'Fulano' });
});

it('entrega avisada não some atrás de um informativo do mesmo minuto', () => {
  const r = mesclarEventos(
    [ev('2026-12-17T12:00:00', 'Chegou')],
    [ev('2026-12-17T12:00:10', 'ENTREGUE', { tipo: 'Entrega' })],
    'aviso',
  );
  expect(r).toHaveLength(2);
});
