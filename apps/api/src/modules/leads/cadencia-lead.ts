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
/** Até quando fazer o passo de hoje, se a hora dele já passou. */
const HORA_LIMITE_HOJE = 18;
const UMA_HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;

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
 * atrasada), fica para hoje até as 18h; com menos de uma hora até lá, ou no fim
 * de semana, para as 9h do próximo dia útil. Marcado para "agora", o passo já
 * nascia atrasado (07/12/2026).
 */
export function dataDoPasso(inicio: Date, dia: number, agora = new Date()) {
  const quando = noDia(
    new Date(inicio.getTime() + dia * DIA_MS),
    HORA_DO_PASSO,
  );
  if (quando >= agora) return quando;
  const limite = noDia(agora, HORA_LIMITE_HOJE);
  if (!fimDeSemana(agora) && limite.getTime() - agora.getTime() >= UMA_HORA_MS)
    return limite;
  let proximo = new Date(agora.getTime() + DIA_MS);
  while (fimDeSemana(proximo)) proximo = new Date(proximo.getTime() + DIA_MS);
  return noDia(proximo, HORA_DO_PASSO);
}

/** A hora cheia `hora` no dia local de `d`. */
function noDia(d: Date, hora: number) {
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: HORARIO_TIMEZONE,
  }).format(d);
  return new Date(
    `${ymd}T${String(hora).padStart(2, '0')}:00:00${offsetLocal(d)}`,
  );
}

function fimDeSemana(d: Date) {
  const dia = new Intl.DateTimeFormat('en-US', {
    timeZone: HORARIO_TIMEZONE,
    weekday: 'short',
  }).format(d);
  return dia === 'Sat' || dia === 'Sun';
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
