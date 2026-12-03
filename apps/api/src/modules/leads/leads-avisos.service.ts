import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { NotificacaoTipo } from '@prisma/client';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import {
  HORARIO_TIMEZONE,
  momentoLocal,
} from '../../common/horario/horario-trabalho';
import { ParametrosService } from '../parametros/parametros.service';
import { registrarNotificacao } from '../notificacoes/registrar-notificacao';

/** Meia hora, como a varredura de atividades: prazo de hoje aparece de manhã. */
const INTERVALO_MS = 30 * 60_000;

const ABERTOS = { in: ['novo' as const, 'em_atendimento' as const] };

export const PARAM_LEAD_AVISOS = {
  ligados: 'LEAD_AVISOS_LIGADOS',
  naoAssumidoHoras: 'LEAD_AVISO_NAO_ASSUMIDO_HORAS',
  paradoDias: 'LEAD_AVISO_PARADO_DIAS',
} as const;

const diaLocal = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: HORARIO_TIMEZONE }).format(d);

/** "2026-12-01": a segunda-feira da semana de `d` (fuso da operação). */
export function segundaDaSemana(d: Date) {
  const { diaSemana } = momentoLocal(d);
  const volta = (diaSemana + 6) % 7;
  return diaLocal(new Date(d.getTime() - volta * 86_400_000));
}

const fimDeHoje = (agora: Date) => {
  const offset =
    new Intl.DateTimeFormat('en-US', {
      timeZone: HORARIO_TIMEZONE,
      timeZoneName: 'longOffset',
    })
      .formatToParts(agora)
      .find((p) => p.type === 'timeZoneName')
      ?.value.replace('GMT', '') || 'Z';
  return new Date(`${diaLocal(agora)}T23:59:59.999${offset}`);
};

const nomeLead = (l: {
  empresaInformada: string | null;
  nomeFantasia: string | null;
  razaoSocial: string | null;
  nome: string | null;
}) =>
  l.empresaInformada || l.nomeFantasia || l.razaoSocial || l.nome || 'Sem nome';

const lista = (nomes: string[], max = 3) =>
  nomes.slice(0, max).join(', ') +
  (nomes.length > max ? ` e mais ${nomes.length - max}` : '');

/**
 * Avisos de leads no sino (Fase 3 de docs/planos/2026-12-03-trabalhar-o-lead.md).
 *
 * Como o vencimento de atividade, são fatos da passagem do tempo — ninguém os
 * provoca —, então precisam de varredura. **Um aviso por pessoa e período**, e
 * não um por lead: a supervisão aplica cadência ou distribui centenas de leads
 * de uma vez, e um aviso por lead enterraria o resto do sino.
 *
 * - próximo passo vencido ou de hoje: por dia, ao dono do lead (ou a quem
 *   marcou, no lead da fila); some quando não sobra nenhum;
 * - entregue e não assumido há X horas: por dia, ao vendedor e ao superior;
 * - sem contato há X dias: por semana, ao vendedor;
 * - resumo da semana: segunda-feira, ao vendedor e à supervisão.
 */
@Injectable()
export class LeadsAvisosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LeadsAvisosService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  onModuleInit() {
    void this.varrer();
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer(agora = new Date()) {
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        if (
          !(await this.parametros.obterBoolean(
            id,
            PARAM_LEAD_AVISOS.ligados,
            true,
          ))
        )
          continue;
        const horas = await this.parametros.obterNumero(
          id,
          PARAM_LEAD_AVISOS.naoAssumidoHoras,
          24,
        );
        const dias = await this.parametros.obterNumero(
          id,
          PARAM_LEAD_AVISOS.paradoDias,
          7,
        );
        await this.prisma.withTenant(
          id,
          async (tx) => {
            const equipe = await this.equipe(tx, id);
            await this.passosVencidos(tx, id, equipe, agora);
            if (horas > 0)
              await this.naoAssumidos(tx, id, equipe, horas, agora);
            if (dias > 0) await this.parados(tx, id, equipe, dias, agora);
            await this.resumoSemanal(tx, id, equipe, agora);
          },
          { timeout: 120_000 },
        );
      }
    } catch (erro) {
      this.logger.error(`Falha na varredura de avisos de leads: ${erro}`);
    }
  }

  /** Vendedores da empresa: usuário, superior e quem está abaixo de cada um. */
  private async equipe(tx: TenantTx, empresaId: string) {
    const vendedores = await tx.vendedor.findMany({
      where: { empresaId, deletedAt: null },
      select: { id: true, usuarioId: true, superiorId: true },
    });
    const porId = new Map(vendedores.map((v) => [v.id, v]));
    const filhos = new Map<string, string[]>();
    for (const v of vendedores)
      if (v.superiorId)
        filhos.set(v.superiorId, [...(filhos.get(v.superiorId) ?? []), v.id]);
    const abaixo = (id: string) => {
      const out: string[] = [];
      const fila = [...(filhos.get(id) ?? [])];
      while (fila.length) {
        const x = fila.shift()!;
        if (out.includes(x)) continue;
        out.push(x);
        fila.push(...(filhos.get(x) ?? []));
      }
      return out;
    };
    return {
      usuarioDe: (vendedorId: string | null) =>
        (vendedorId && porId.get(vendedorId)?.usuarioId) || null,
      superiorDe: (vendedorId: string | null) => {
        const s = vendedorId ? porId.get(vendedorId)?.superiorId : null;
        return (s && porId.get(s)?.usuarioId) || null;
      },
      supervisores: vendedores
        .filter((v) => v.usuarioId && filhos.has(v.id))
        .map((v) => ({ usuarioId: v.usuarioId!, time: abaixo(v.id) })),
      comUsuario: vendedores.filter((v) => v.usuarioId),
    };
  }

  /**
   * Grava (ou atualiza, se ainda pendente) o aviso consolidado de um período.
   * Já lido naquele período não volta: insistir é trabalho do relatório.
   */
  private async avisar(
    tx: TenantTx,
    empresaId: string,
    usuarioId: string,
    tipo: NotificacaoTipo,
    referenciaId: string,
    titulo: string,
    descricao: string,
    rota = '/comercial/leads',
  ) {
    const existente = await tx.notificacao.findFirst({
      where: { empresaId, usuarioId, tipo, referenciaId },
      select: { id: true, lidaEm: true, titulo: true, descricao: true },
    });
    if (existente) {
      if (
        !existente.lidaEm &&
        (existente.titulo !== titulo || existente.descricao !== descricao)
      )
        await tx.notificacao.update({
          where: { id: existente.id },
          data: { titulo, descricao },
        });
      return;
    }
    await registrarNotificacao(tx, {
      empresaId,
      usuarioId,
      tipo,
      titulo,
      descricao,
      rota,
      referenciaId,
    });
  }

  /** Pendentes deste tipo que não valem mais (nada a avisar hoje). */
  private async limparPendentes(
    tx: TenantTx,
    empresaId: string,
    tipo: NotificacaoTipo,
    manterRefs: string[],
  ) {
    await tx.notificacao.updateMany({
      where: {
        empresaId,
        tipo,
        lidaEm: null,
        referenciaId: { notIn: manterRefs },
      },
      data: { lidaEm: new Date() },
    });
  }

  private async passosVencidos(
    tx: TenantTx,
    empresaId: string,
    equipe: Awaited<ReturnType<LeadsAvisosService['equipe']>>,
    agora: Date,
  ) {
    const leads = await tx.lead.findMany({
      where: {
        empresaId,
        situacao: ABERTOS,
        proximoPassoEm: { not: null, lte: fimDeHoje(agora) },
      },
      select: {
        id: true,
        nome: true,
        empresaInformada: true,
        nomeFantasia: true,
        razaoSocial: true,
        vendedorId: true,
        proximoPassoEm: true,
        proximoPassoPor: true,
      },
      orderBy: { proximoPassoEm: 'asc' },
      take: 5000,
    });
    const porUsuario = new Map<
      string,
      { atrasados: string[]; hoje: string[] }
    >();
    for (const l of leads) {
      const u = equipe.usuarioDe(l.vendedorId) ?? l.proximoPassoPor;
      if (!u) continue;
      const g = porUsuario.get(u) ?? { atrasados: [], hoje: [] };
      (l.proximoPassoEm! < agora ? g.atrasados : g.hoje).push(nomeLead(l));
      porUsuario.set(u, g);
    }
    const dia = diaLocal(agora);
    const refs: string[] = [];
    for (const [usuarioId, g] of porUsuario) {
      const ref = `lead-passos:${usuarioId}:${dia}`;
      refs.push(ref);
      const total = g.atrasados.length + g.hoje.length;
      await this.avisar(
        tx,
        empresaId,
        usuarioId,
        'lead_passo_vencido',
        ref,
        total === 1
          ? '1 lead com próximo passo para hoje ou atrasado'
          : `${total} leads com próximo passo para hoje ou atrasado`,
        [
          g.atrasados.length ? `Atrasados: ${lista(g.atrasados)}` : null,
          g.hoje.length ? `Hoje: ${lista(g.hoje)}` : null,
        ]
          .filter(Boolean)
          .join('. '),
      );
    }
    await this.limparPendentes(tx, empresaId, 'lead_passo_vencido', refs);
  }

  private async naoAssumidos(
    tx: TenantTx,
    empresaId: string,
    equipe: Awaited<ReturnType<LeadsAvisosService['equipe']>>,
    horas: number,
    agora: Date,
  ) {
    const limite = new Date(agora.getTime() - horas * 3_600_000);
    const leads = await tx.lead.findMany({
      where: {
        empresaId,
        situacao: ABERTOS,
        vendedorId: { not: null },
        assumidoEm: null,
      },
      select: {
        id: true,
        nome: true,
        empresaInformada: true,
        nomeFantasia: true,
        razaoSocial: true,
        vendedorId: true,
        distribuicoes: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
      },
      take: 5000,
    });
    const atrasados = leads.filter(
      (l) => (l.distribuicoes[0]?.createdAt ?? agora) <= limite,
    );
    // Vendedor: os dele. Superior: os da equipe direta, com quem está devendo.
    const porUsuario = new Map<
      string,
      { leads: string[]; vendedores: Set<string> }
    >();
    const somar = (u: string | null, lead: string, vendedor: string) => {
      if (!u) return;
      const g = porUsuario.get(u) ?? { leads: [], vendedores: new Set() };
      g.leads.push(lead);
      g.vendedores.add(vendedor);
      porUsuario.set(u, g);
    };
    for (const l of atrasados) {
      const dono = equipe.usuarioDe(l.vendedorId);
      somar(dono, nomeLead(l), '');
      const sup = equipe.superiorDe(l.vendedorId);
      if (sup && sup !== dono) somar(sup, nomeLead(l), l.vendedorId!);
    }
    const dia = diaLocal(agora);
    const refs: string[] = [];
    for (const [usuarioId, g] of porUsuario) {
      const ref = `lead-nao-assumidos:${usuarioId}:${dia}`;
      refs.push(ref);
      const daEquipe = [...g.vendedores].some(Boolean);
      const n = g.leads.length;
      await this.avisar(
        tx,
        empresaId,
        usuarioId,
        'lead_nao_assumido',
        ref,
        daEquipe
          ? `${n} lead${n > 1 ? 's' : ''} da equipe sem ser assumido${n > 1 ? 's' : ''} há mais de ${horas} h`
          : `${n} lead${n > 1 ? 's' : ''} entregue${n > 1 ? 's' : ''} a você esperando "Assumir"`,
        lista(g.leads),
      );
    }
    await this.limparPendentes(tx, empresaId, 'lead_nao_assumido', refs);
  }

  private async parados(
    tx: TenantTx,
    empresaId: string,
    equipe: Awaited<ReturnType<LeadsAvisosService['equipe']>>,
    dias: number,
    agora: Date,
  ) {
    const limite = new Date(agora.getTime() - dias * 86_400_000);
    const leads = await tx.lead.findMany({
      where: {
        empresaId,
        situacao: ABERTOS,
        vendedorId: { not: null },
        OR: [
          { ultimoContatoEm: { lt: limite } },
          { ultimoContatoEm: null, assumidoEm: { lt: limite } },
          {
            ultimoContatoEm: null,
            assumidoEm: null,
            createdAt: { lt: limite },
          },
        ],
      },
      select: {
        nome: true,
        empresaInformada: true,
        nomeFantasia: true,
        razaoSocial: true,
        vendedorId: true,
      },
      take: 5000,
    });
    const porUsuario = new Map<string, string[]>();
    for (const l of leads) {
      const u = equipe.usuarioDe(l.vendedorId);
      if (u) porUsuario.set(u, [...(porUsuario.get(u) ?? []), nomeLead(l)]);
    }
    const semana = segundaDaSemana(agora);
    for (const [usuarioId, nomes] of porUsuario)
      await this.avisar(
        tx,
        empresaId,
        usuarioId,
        'lead_parado',
        `lead-parados:${usuarioId}:${semana}`,
        `${nomes.length} lead${nomes.length > 1 ? 's' : ''} sem contato há mais de ${dias} dias`,
        lista(nomes),
      );
  }

  /** Segunda-feira, a partir das 7h: um resumo por pessoa. */
  private async resumoSemanal(
    tx: TenantTx,
    empresaId: string,
    equipe: Awaited<ReturnType<LeadsAvisosService['equipe']>>,
    agora: Date,
  ) {
    const { diaSemana, hora } = momentoLocal(agora);
    if (diaSemana !== 1 || hora < '07:00') return;
    const semana = segundaDaSemana(agora);
    const semanaPassada = new Date(agora.getTime() - 7 * 86_400_000);

    const contar = async (vendedorIds: string[] | null) => {
      const base = {
        empresaId,
        ...(vendedorIds ? { vendedorId: { in: vendedorIds } } : {}),
      };
      const [abertos, atrasados, semPasso, convertidos, descartados] =
        await Promise.all([
          tx.lead.count({ where: { ...base, situacao: ABERTOS } }),
          tx.lead.count({
            where: {
              ...base,
              situacao: ABERTOS,
              proximoPassoEm: { lt: agora },
            },
          }),
          tx.lead.count({
            where: { ...base, situacao: ABERTOS, proximoPassoEm: null },
          }),
          tx.lead.count({
            where: { ...base, convertidoEm: { gte: semanaPassada } },
          }),
          tx.leadEvento.count({
            where: {
              ...base,
              tipo: 'descartado',
              createdAt: { gte: semanaPassada },
            },
          }),
        ]);
      return { abertos, atrasados, semPasso, convertidos, descartados };
    };
    const texto = (c: Awaited<ReturnType<typeof contar>>) =>
      `${c.abertos} abertos · ${c.atrasados} com passo atrasado · ${c.semPasso} sem próximo passo · ` +
      `na semana passada: ${c.convertidos} viraram cliente, ${c.descartados} descartados`;

    for (const v of equipe.comUsuario) {
      const c = await contar([v.id]);
      if (!c.abertos && !c.convertidos) continue;
      await this.avisar(
        tx,
        empresaId,
        v.usuarioId!,
        'lead_resumo_semanal',
        `lead-resumo:${v.usuarioId}:${semana}`,
        'Seus leads na semana',
        texto(c),
      );
    }
    const fila = await tx.lead.count({
      where: { empresaId, situacao: ABERTOS, vendedorId: null },
    });
    for (const s of equipe.supervisores) {
      const c = await contar(s.time);
      await this.avisar(
        tx,
        empresaId,
        s.usuarioId,
        'lead_resumo_semanal',
        `lead-resumo-equipe:${s.usuarioId}:${semana}`,
        'Leads da equipe na semana',
        `${fila} na fila sem vendedor · ` + texto(c),
        '/comercial/leads/relatorios',
      );
    }
  }
}
