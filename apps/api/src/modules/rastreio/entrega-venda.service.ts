import { Injectable } from '@nestjs/common';
import type {
  EntregasOrcamento,
  EventoEntrega,
  SituacaoEntrega,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ctesPorChave } from '../notas-saida/ctes-da-nota';
import {
  acompanhaEntrega,
  foraDoRastreio,
  horasDeEmissao,
} from '../orcamentos/entrega-orcamento';
import { ParametrosService } from '../parametros/parametros.service';
import type { Transporte } from './entrega';
import { regrasDeEntrega } from './regras-entrega';

/**
 * Entrega de notas de venda, com a régua do orçamento: a mesma resposta no
 * orçamento, na Nota de Saída e no CT-e (usuário, 17/12/2026). Quem chama já
 * conferiu se o usuário enxerga as notas.
 */
@Injectable()
export class EntregaVendaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /** `pedido`: a transportadora do pedido, que vale enquanto a nota não diz. */
  async dasNotas(
    empresaId: string,
    notaIds: string[],
    pedido: Transporte = { nome: null, documento: null },
  ): Promise<EntregasOrcamento> {
    const rastreioDias = Math.max(
      1,
      await this.parametros.obterNumero(empresaId, 'RASTREIO_ENTREGA_DIAS', 30),
    );
    const notas = await this.prisma.withTenant(empresaId, async (tx) => {
      if (notaIds.length === 0) return [];
      const horas = await horasDeEmissao(tx, empresaId, notaIds);
      const encontradas = await tx.notaSaida.findMany({
        where: { empresaId, id: { in: notaIds } },
        select: {
          id: true,
          numero: true,
          serie: true,
          chaveNfe: true,
          dtEmissao: true,
          transportadoraNome: true,
          transportadoraDocumento: true,
          entregaSituacao: true,
          entregueEm: true,
          rastreioEm: true,
          rastreioErro: true,
          entregaEventos: true,
          entregaCanhoto: true,
          entregaAgendadaEm: true,
        },
        orderBy: [{ dtEmissao: 'asc' }, { numero: 'asc' }],
      });
      const ctes = await ctesPorChave(
        tx,
        empresaId,
        encontradas.map((n) => n.chaveNfe),
      );
      return encontradas.map(({ chaveNfe, ...n }) => ({
        ...n,
        dtEmissao: n.dtEmissao?.toISOString() ?? null,
        entregueEm: n.entregueEm?.toISOString() ?? null,
        rastreioEm: n.rastreioEm?.toISOString() ?? null,
        entregaAgendadaEm: n.entregaAgendadaEm?.toISOString() ?? null,
        entregaSituacao: n.entregaSituacao as SituacaoEntrega | null,
        entregaEventos: n.entregaEventos as EventoEntrega[] | null,
        emitidaEm: horas.get(n.id) ?? null,
        foraDoRastreio: foraDoRastreio(n, rastreioDias),
        ctes: ctes.get(chaveNfe ?? '') ?? [],
      }));
    });
    const empresa = await this.prisma.empresa.findUniqueOrThrow({
      where: { id: empresaId },
      select: { id: true, grupoEconomicoId: true, cnpj: true },
    });
    return {
      acompanhar: acompanhaEntrega(
        await this.parametros.obterBoolean(
          empresaId,
          'RASTREIO_ENTREGA_ATIVO',
          false,
        ),
        notas,
        pedido,
        await regrasDeEntrega(this.prisma, this.parametros, empresa),
      ),
      rastreioDias,
      notas,
    };
  }
}
