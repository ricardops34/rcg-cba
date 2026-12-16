import { Injectable } from '@nestjs/common';
import type {
  DocumentoPainel,
  DocumentoPainelQuery,
} from '@plataforma/contracts';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import { PrismaService } from '../../common/prisma/prisma.service';
import { montarPainel } from './documento-painel';

const PARTICIPANTE = {
  select: { codigoErp: true, razaoSocial: true, cnpjCpf: true },
} as const;

/**
 * Dashboard de documentos recebidos e lançados
 * (docs/planos/2026-12-15-dashboards-administrativo.md).
 */
@Injectable()
export class DocumentoPainelService {
  constructor(private readonly prisma: PrismaService) {}

  consultar(
    empresaId: string,
    query: DocumentoPainelQuery,
    agora = new Date(),
  ): Promise<DocumentoPainel> {
    const hoje = new Intl.DateTimeFormat('en-CA', {
      timeZone: HORARIO_TIMEZONE,
    }).format(agora);
    const dtEmissao = {
      gte: new Date(`${query.de}T00:00:00Z`),
      lte: new Date(`${query.ate}T00:00:00Z`),
    };
    return this.prisma.withTenant(empresaId, async (tx) => {
      const { cnpj } = await tx.empresa.findUniqueOrThrow({
        where: { id: empresaId },
        select: { cnpj: true },
      });
      const notas = await tx.notaEntrada.findMany({
        where: { empresaId, deletedAt: null, ativo: true, dtEmissao },
        select: {
          chaveNfe: true,
          especieFiscal: true,
          dtEmissao: true,
          dtEntrada: true,
          vlrBruto: true,
          classificacao: true,
          fornecedor: PARTICIPANTE,
          cliente: PARTICIPANTE,
        },
      });
      const documentos = await tx.documentoRecebido.findMany({
        where: { empresaId, deletedAt: null, dtEmissao },
        select: {
          modelo: true,
          dtEmissao: true,
          valorTotal: true,
          situacaoSefaz: true,
          situacao: true,
          emitenteDocumento: true,
          emitenteNome: true,
          notaEntrada: { select: { classificacao: true } },
          fornecedor: PARTICIPANTE,
          cliente: PARTICIPANTE,
        },
      });
      return montarPainel(
        notas,
        documentos,
        (cnpj ?? '').replace(/\D/g, '').slice(0, 8),
        hoje,
      );
    });
  }
}
