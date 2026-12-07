import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Lead } from '@prisma/client';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';
import { registrarEventoLead } from './registrar-evento-lead';
import { LeadsService } from './leads.service';
import { lerPassos, passoDaCadencia, SEM_CADENCIA } from './cadencia-lead';
import type { LeadCadencia, LeadCadenciaSalvar } from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

const TIPO_LABEL: Record<string, string> = {
  ligacao: 'Ligar',
  reuniao: 'Reunião',
  email: 'E-mail',
  visita: 'Visita',
  tarefa: 'Tarefa',
  retorno_whatsapp: 'WhatsApp',
};

/**
 * Cadências de lead (Fase 3 de docs/planos/2026-12-03-trabalhar-o-lead.md).
 * A supervisão monta as cadências e aplica em lote; quem trabalha o lead
 * aplica ou retira no lead. O avanço passo a passo acontece no "Registrar
 * contato" (`LeadsService.registrarContato`).
 */
@Injectable()
export class LeadsCadenciasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leads: LeadsService,
  ) {}

  private async exigirDistribui(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
  ) {
    const escopo = await resolverEscopoVendedores(tx, empresaId, user);
    if (!(await this.leads.distribui(tx, empresaId, user, escopo)))
      throw new ForbiddenException('Só a supervisão monta cadências.');
    return escopo;
  }

  async listar(empresaId: string): Promise<LeadCadencia[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.leadCadencia.findMany({
        where: { empresaId },
        include: {
          _count: {
            select: {
              leads: {
                where: { situacao: { in: ['novo', 'em_atendimento'] } },
              },
            },
          },
        },
        orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
      });
      return linhas.map((c) => ({
        id: c.id,
        nome: c.nome,
        descricao: c.descricao,
        ativo: c.ativo,
        passos: lerPassos(c.passos),
        emAndamento: c._count.leads,
      }));
    });
  }

  async salvar(
    empresaId: string,
    user: AuthenticatedUser,
    id: string | null,
    input: LeadCadenciaSalvar,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      await this.exigirDistribui(tx, empresaId, user);
      const mesmoNome = await tx.leadCadencia.findFirst({
        where: {
          empresaId,
          nome: { equals: input.nome, mode: 'insensitive' },
          ...(id ? { NOT: { id } } : {}),
        },
        select: { id: true },
      });
      if (mesmoNome)
        throw new ConflictException('Já existe uma cadência com esse nome.');
      const dados = {
        nome: input.nome,
        descricao: input.descricao ?? null,
        passos: input.passos.map((p) => ({
          dia: p.dia,
          tipo: p.tipo,
          descricao: p.descricao ?? null,
        })),
        ...(input.ativo !== undefined ? { ativo: input.ativo } : {}),
      };
      if (!id) {
        await tx.leadCadencia.create({ data: { ...dados, empresaId } });
        return;
      }
      const atual = await tx.leadCadencia.findFirst({
        where: { id, empresaId },
      });
      if (!atual) throw new NotFoundException('Cadência não encontrada');
      // Os leads em andamento seguem os passos novos a partir do próximo
      // contato (o índice continua valendo).
      await tx.leadCadencia.update({ where: { id }, data: dados });
    });
    return this.listar(empresaId);
  }

  /** Exclui; os leads em andamento ficam sem cadência (o passo marcado fica). */
  async excluir(empresaId: string, user: AuthenticatedUser, id: string) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      await this.exigirDistribui(tx, empresaId, user);
      const atual = await tx.leadCadencia.findFirst({
        where: { id, empresaId },
      });
      if (!atual) throw new NotFoundException('Cadência não encontrada');
      await tx.lead.updateMany({
        where: { empresaId, cadenciaId: id },
        data: SEM_CADENCIA,
      });
      await tx.leadCadencia.delete({ where: { id } });
    });
    return this.listar(empresaId);
  }

  /** Aplica (do primeiro passo) ou retira a cadência de um lead aberto. */
  private async aplicarNoLead(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    lead: Lead,
    cadencia: { id: string; nome: string; passos: unknown } | null,
  ) {
    if (lead.situacao !== 'novo' && lead.situacao !== 'em_atendimento')
      throw new ConflictException('Lead encerrado não recebe cadência.');
    if (!cadencia) {
      if (!lead.cadenciaId) return false;
      // O passo que a cadência marcou sai com ela; o que a pessoa marcou à mão
      // fica (07/12/2026: o aviso da cadência continuava na ficha).
      const atual = await tx.leadCadencia.findFirst({
        where: { id: lead.cadenciaId, empresaId },
        select: { passos: true },
      });
      const marcado = lerPassos(atual?.passos ?? null)[lead.cadenciaPasso ?? 0];
      const tiraPasso =
        !!lead.proximoPassoEm &&
        !!marcado &&
        marcado.tipo === lead.proximoPassoTipo &&
        (marcado.descricao ?? null) === lead.proximoPassoDescricao;
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          ...SEM_CADENCIA,
          ...(tiraPasso
            ? {
                proximoPassoEm: null,
                proximoPassoTipo: null,
                proximoPassoDescricao: null,
                proximoPassoPor: null,
              }
            : {}),
        },
      });
      await registrarEventoLead(tx, {
        empresaId,
        leadId: lead.id,
        tipo: 'cadencia',
        usuarioId: user.id,
        vendedorId: lead.vendedorId,
        descricao: `${user.nome} retirou a cadência${
          tiraPasso
            ? ' e o próximo passo dela'
            : lead.proximoPassoEm
              ? ' (o próximo passo marcado continua)'
              : ''
        }`,
        detalhe: { acao: 'retirou' },
      });
      return true;
    }
    const agora = new Date();
    const passos = lerPassos(cadencia.passos as never);
    const primeiro = passoDaCadencia(passos, 0, agora, agora);
    if (!primeiro) return false;
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        cadenciaId: cadencia.id,
        cadenciaPasso: 0,
        cadenciaInicio: agora,
        proximoPassoEm: primeiro.em,
        proximoPassoTipo: primeiro.tipo,
        proximoPassoDescricao: primeiro.descricao,
        proximoPassoPor: user.id,
      },
    });
    await registrarEventoLead(tx, {
      empresaId,
      leadId: lead.id,
      tipo: 'cadencia',
      usuarioId: user.id,
      vendedorId: lead.vendedorId,
      descricao:
        `${user.nome} aplicou a cadência "${cadencia.nome}" (${passos.length} passo${passos.length > 1 ? 's' : ''}). ` +
        `Primeiro: ${TIPO_LABEL[primeiro.tipo] ?? primeiro.tipo}${primeiro.descricao ? ` — ${primeiro.descricao}` : ''}`,
      detalhe: { cadenciaId: cadencia.id, acao: 'aplicou' },
    });
    return true;
  }

  private async cadenciaAtiva(tx: TenantTx, empresaId: string, id: string) {
    const c = await tx.leadCadencia.findFirst({
      where: { id, empresaId, ativo: true },
      select: { id: true, nome: true, passos: true },
    });
    if (!c) throw new NotFoundException('Cadência não encontrada ou inativa');
    return c;
  }

  async aplicar(
    empresaId: string,
    user: AuthenticatedUser,
    leadId: string,
    cadenciaId: string | null,
  ) {
    await this.prisma.withTenant(empresaId, async (tx) => {
      const lead = await this.leads.leadVisivel(tx, empresaId, user, leadId);
      const c = cadenciaId
        ? await this.cadenciaAtiva(tx, empresaId, cadenciaId)
        : null;
      await this.aplicarNoLead(tx, empresaId, user, lead, c);
    });
    return this.leads.obter(empresaId, user, leadId);
  }

  /** Em lote (seleção da lista): só a supervisão; pula os encerrados. */
  async aplicarEmLote(
    empresaId: string,
    user: AuthenticatedUser,
    leadIds: string[],
    cadenciaId: string,
  ) {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        await this.exigirDistribui(tx, empresaId, user);
        const c = await this.cadenciaAtiva(tx, empresaId, cadenciaId);
        const leads = await tx.lead.findMany({
          where: {
            empresaId,
            id: { in: leadIds },
            situacao: { in: ['novo', 'em_atendimento'] },
          },
        });
        let aplicados = 0;
        for (const lead of leads)
          if (await this.aplicarNoLead(tx, empresaId, user, lead, c))
            aplicados++;
        return { aplicados, ignorados: leadIds.length - aplicados };
      },
      { timeout: 60_000 },
    );
  }
}
