import type { Prisma, TipoAtividade } from '@prisma/client';
import type { LeadCadenciaPasso } from '@plataforma/contracts';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';

/**
 * Cadência do lead (Fase 3 de docs/planos/2026-12-03-trabalhar-o-lead.md).
 *
 * Funções puras: quem chama grava o resultado e o evento, dentro da própria
 * transação. A regra:
 *
 * - aplicar marca o passo 0 como próximo passo;
 * - cada contato registrado avança um passo e marca o seguinte (se o vendedor
 *   não marcou outro à mão — o dele vence, mas a cadência anda igual);
 * - falar com o responsável encerra (a conversa começou; cadência é para
 *   chegar até ela), e o último passo feito conclui.
 */

/** Hora do dia em que o passo da cadência fica marcado. */
const HORA_DO_PASSO = 9;

function offsetLocal(d: Date) {
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: HORARIO_TIMEZONE,
      timeZoneName: 'longOffset',
    })
      .formatToParts(d)
      .find((p) => p.type === 'timeZoneName')
      ?.value.replace('GMT', '') || 'Z'
  );
}

/**
 * Quando cai o passo: o dia `dia` contado do início, às 9h no fuso da
 * operação. Se isso já passou (passo do dia 0 aplicado à tarde, ou cadência
 * atrasada), é agora — o passo está para ser feito.
 */
export function dataDoPasso(inicio: Date, dia: number, agora = new Date()) {
  const base = new Date(inicio.getTime() + dia * 86_400_000);
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: HORARIO_TIMEZONE,
  }).format(base);
  const hora = String(HORA_DO_PASSO).padStart(2, '0');
  const quando = new Date(`${ymd}T${hora}:00:00${offsetLocal(base)}`);
  return quando < agora ? agora : quando;
}

export function lerPassos(json: Prisma.JsonValue): LeadCadenciaPasso[] {
  return Array.isArray(json) ? (json as unknown as LeadCadenciaPasso[]) : [];
}

export interface PassoMarcado {
  em: Date;
  tipo: TipoAtividade;
  descricao: string | null;
}

/** O próximo passo que o passo `i` da cadência marca. */
export function passoDaCadencia(
  passos: LeadCadenciaPasso[],
  i: number,
  inicio: Date,
  agora = new Date(),
): PassoMarcado | null {
  const p = passos[i];
  if (!p) return null;
  return {
    em: dataDoPasso(inicio, p.dia, agora),
    tipo: p.tipo,
    descricao: p.descricao ?? null,
  };
}

export type ResultadoCadencia =
  | { acao: 'avancou'; indice: number; passo: PassoMarcado; total: number }
  | { acao: 'concluiu'; total: number }
  | { acao: 'encerrou'; total: number };

/** O que um contato registrado faz com a cadência em andamento. */
export function cadenciaAposContato(
  passos: LeadCadenciaPasso[],
  atual: number,
  inicio: Date,
  falouComResponsavel: boolean,
  agora = new Date(),
): ResultadoCadencia {
  const total = passos.length;
  if (falouComResponsavel) return { acao: 'encerrou', total };
  const passo = passoDaCadencia(passos, atual + 1, inicio, agora);
  return passo
    ? { acao: 'avancou', indice: atual + 1, passo, total }
    : { acao: 'concluiu', total };
}

/** Campos do lead que tiram a cadência. */
export const SEM_CADENCIA = {
  cadenciaId: null,
  cadenciaPasso: null,
  cadenciaInicio: null,
} as const;
