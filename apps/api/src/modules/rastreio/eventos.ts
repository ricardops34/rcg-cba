import type { EventoEntrega } from '@plataforma/contracts';

const MAX_EVENTOS = 100;

const minuto = (e: EventoEntrega) => e.em.slice(0, 16);

/**
 * A linha do tempo tem duas fontes: o que a transportadora avisa (`origem:
 * 'aviso'`) e o que a consulta periódica traz. A consulta devolve sempre a
 * lista inteira, então troca o que ela mesma tinha trazido e mantém os avisos.
 * No mesmo minuto é o mesmo acontecimento, com outro texto: fica o da
 * consulta, com o recebedor e o comprovante que só o aviso tinha.
 */
export function mesclarEventos(
  gravados: EventoEntrega[],
  novos: EventoEntrega[],
  fonte: 'consulta' | 'aviso',
): EventoEntrega[] {
  const consulta =
    fonte === 'consulta' ? novos : gravados.filter((e) => e.origem !== 'aviso');
  const avisos = [
    ...gravados.filter((e) => e.origem === 'aviso'),
    ...(fonte === 'aviso'
      ? novos.map((e) => ({ ...e, origem: 'aviso' as const }))
      : []),
  ];
  const lista = consulta.map((e) => ({ ...e }));
  for (const a of avisos) {
    // Reenvio do mesmo aviso, ou o mesmo acontecimento já na lista.
    const igual =
      lista.find(
        (e) =>
          e.origem === 'aviso' && e.em === a.em && e.descricao === a.descricao,
      ) ??
      lista.find(
        (e) =>
          e.origem !== 'aviso' &&
          minuto(e) === minuto(a) &&
          // Entrega avisada não some atrás de um evento informativo.
          (a.tipo !== 'Entrega' || e.tipo === 'Entrega'),
      );
    if (igual) {
      igual.recebedor ??= a.recebedor;
      igual.comprovante ??= a.comprovante;
    } else lista.push({ ...a });
  }
  return lista.sort((x, y) => x.em.localeCompare(y.em)).slice(-MAX_EVENTOS);
}
