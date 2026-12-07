import { Injectable } from '@nestjs/common';
import type { LeadSugestao } from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { SugestaoCompraService } from '../sugestao-compra/sugestao-compra.service';
import { LeadsService } from './leads.service';

/** O que oferecer ao lead: o recorte é o da listagem, o cálculo é o da sugestão de compra. */
@Injectable()
export class LeadsSugestaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leads: LeadsService,
    private readonly sugestao: SugestaoCompraService,
  ) {}

  async obter(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ): Promise<LeadSugestao> {
    return this.prisma.withTenant(
      empresaId,
      async (tx) => {
        const lead = await this.leads.leadVisivel(tx, empresaId, user, id);
        const cnaes = await tx.leadCnae.findMany({
          where: { empresaId, leadId: id },
          select: { codigo: true, descricao: true, principal: true },
          orderBy: [{ principal: 'desc' }, { codigo: 'asc' }],
        });
        return this.sugestao.paraLead(tx, empresaId, {
          id: lead.id,
          clienteId: lead.clienteId,
          municipio: lead.municipio,
          uf: lead.uf,
          cnaes,
        });
      },
      // Mesma varredura de notas da sugestão do cliente.
      { timeout: 30_000 },
    );
  }
}
