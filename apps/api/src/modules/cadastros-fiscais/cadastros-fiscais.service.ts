import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaService } from '../../common/prisma/prisma.service';
import type { DelegateEspelho } from '../integracao/cadastros-fiscais/espelho-cadastro.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import type { CadastroFiscalQuery, TesQuery } from '@plataforma/contracts';

const SORT_FIELDS = new Set([
  'codigoErp',
  'descricao',
  'tipo',
  'cfop',
  'classe',
  'ativo',
]);

type Modelo = 'tes' | 'natureza' | 'centroCusto';

function delegateDe(tx: Prisma.TransactionClient, modelo: Modelo) {
  const delegates: Record<Modelo, unknown> = {
    tes: tx.tes,
    natureza: tx.natureza,
    centroCusto: tx.centroCusto,
  };
  return delegates[modelo] as DelegateEspelho;
}

const NAO_ENCONTRADO: Record<Modelo, string> = {
  tes: 'TES não encontrada',
  natureza: 'Natureza não encontrada',
  centroCusto: 'Centro de custo não encontrado',
};

// Consulta read-only dos cadastros fiscais espelhados do ERP (Central de
// Notas, docs/planos/2026-12-10-central-de-notas.md). Sem escopo hierárquico:
// quem enxerga já é recorte de perfil (Administrador, Diretor, Administrativo).
// O isolamento por empresa é da RLS, via `withTenant`.
@Injectable()
export class CadastrosFiscaisService {
  constructor(private readonly prisma: PrismaService) {}

  private listar(
    modelo: Modelo,
    empresaId: string,
    query: CadastroFiscalQuery,
    filtroExtra: Record<string, unknown> = {},
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const d = delegateDe(tx, modelo);
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...filtroExtra,
        ...(query.search
          ? {
              OR: [
                {
                  descricao: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  codigoErp: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
              ],
            }
          : {}),
      };
      const sortField =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? query.sortBy
          : 'codigoErp';
      const [data, total] = await Promise.all([
        d.findMany({
          where,
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: query.sortOrder },
        }),
        d.count({ where }),
      ]);
      return buildPaginatedResult(data, total, query);
    });
  }

  private detalhar(modelo: Modelo, empresaId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await delegateDe(tx, modelo).findFirst({
        where: { id, empresaId, deletedAt: null },
      });
      if (!row) throw new NotFoundException(NAO_ENCONTRADO[modelo]);
      return row;
    });
  }

  listarTes(empresaId: string, query: TesQuery) {
    return this.listar(
      'tes',
      empresaId,
      query,
      query.tipo ? { tipo: query.tipo } : {},
    );
  }
  detalharTes(empresaId: string, id: string) {
    return this.detalhar('tes', empresaId, id);
  }
  listarNaturezas(empresaId: string, query: CadastroFiscalQuery) {
    return this.listar('natureza', empresaId, query);
  }
  detalharNatureza(empresaId: string, id: string) {
    return this.detalhar('natureza', empresaId, id);
  }
  listarCentrosCusto(empresaId: string, query: CadastroFiscalQuery) {
    return this.listar('centroCusto', empresaId, query);
  }
  detalharCentroCusto(empresaId: string, id: string) {
    return this.detalhar('centroCusto', empresaId, id);
  }
}
