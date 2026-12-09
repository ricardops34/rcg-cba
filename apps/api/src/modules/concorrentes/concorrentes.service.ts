import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import type {
  ConcorrenteCreate,
  ConcorrenteQuery,
  ConcorrenteUpdate,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

const SORT_FIELDS = new Set(['nome', 'ativo', 'createdAt']);

/** Nome comparado sem caixa, acento e espaços repetidos. */
export function nomeConcorrenteCanonico(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Concorrente que atende clientes da empresa (Gerencial > Concorrentes,
 * docs/planos/2026-12-09-concorrentes-contatos-vendedor.md).
 *
 * Cadastro pequeno, da empresa, sem escopo de vendedor; o corte por tenant é
 * o RLS. O vendedor não tem a tela: cadastra na hora, de dentro do cliente,
 * pelo `criarRapido` (só o nome).
 */
@Injectable()
export class ConcorrentesService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(empresaId: string, query: ConcorrenteQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  nome: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                { cnpj: { contains: query.search } },
              ],
            }
          : {}),
      };
      const sortField =
        query.sortBy && SORT_FIELDS.has(query.sortBy) ? query.sortBy : 'nome';
      const [linhas, total] = await Promise.all([
        tx.concorrente.findMany({
          where,
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: query.sortOrder },
          include: {
            _count: {
              select: { clientes: { where: { deletedAt: null } } },
            },
          },
        }),
        tx.concorrente.count({ where }),
      ]);
      const data = linhas.map(({ _count, ...c }) => ({
        ...c,
        totalClientes: _count.clientes,
      }));
      return buildPaginatedResult(data, total, query);
    });
  }

  /** Ativos, para o seletor do cliente. */
  opcoes(empresaId: string) {
    return this.prisma.withTenant(empresaId, (tx) =>
      tx.concorrente.findMany({
        where: { empresaId, deletedAt: null, ativo: true },
        select: { id: true, nome: true },
        orderBy: { nome: 'asc' },
      }),
    );
  }

  async findOne(empresaId: string, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const c = await tx.concorrente.findFirst({
        where: { id, empresaId, deletedAt: null },
      });
      if (!c) throw new NotFoundException('Concorrente não encontrado');
      return c;
    });
  }

  create(empresaId: string, user: AuthenticatedUser, input: ConcorrenteCreate) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const igual = await this.mesmoNome(tx, empresaId, input.nome);
      if (igual) {
        throw new ConflictException(
          `Já existe um concorrente com esse nome${igual.ativo ? '' : ' (inativo)'}.`,
        );
      }
      return tx.concorrente.create({
        data: {
          ...this.limpar(input),
          nome: input.nome.trim(),
          empresaId,
          createdBy: user.id,
          updatedBy: user.id,
        },
      });
    });
  }

  /**
   * "Cadastrar concorrente" de dentro do cliente. Nome que já existe devolve o
   * existente em vez de erro: quem está no cliente quer o concorrente
   * escolhido, não um aviso. Se ele estiver inativo, a decisão de reativar é
   * de quem cuida do cadastro.
   */
  criarRapido(empresaId: string, user: AuthenticatedUser, nome: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const igual = await this.mesmoNome(tx, empresaId, nome);
      if (igual) {
        if (!igual.ativo) {
          throw new ConflictException(
            'Esse concorrente existe, mas está inativo. Peça para reativá-lo em Gerencial > Concorrentes.',
          );
        }
        return { id: igual.id, nome: igual.nome };
      }
      const criado = await tx.concorrente.create({
        data: {
          empresaId,
          nome: nome.trim(),
          createdBy: user.id,
          updatedBy: user.id,
        },
      });
      return { id: criado.id, nome: criado.nome };
    });
  }

  update(
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
    input: ConcorrenteUpdate,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existe = await tx.concorrente.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { id: true },
      });
      if (!existe) throw new NotFoundException('Concorrente não encontrado');
      if (input.nome !== undefined) {
        const igual = await this.mesmoNome(tx, empresaId, input.nome, id);
        if (igual) {
          throw new ConflictException(
            'Já existe um concorrente com esse nome.',
          );
        }
      }
      return tx.concorrente.update({
        where: { id },
        data: {
          ...this.limpar(input),
          ...(input.nome !== undefined ? { nome: input.nome.trim() } : {}),
          updatedBy: user.id,
        },
      });
    });
  }

  /**
   * Exclusão lógica, só sem cliente marcado: com cliente, o caminho é
   * desativar — some do seletor e o cliente continua dizendo quem o atende.
   */
  remove(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existe = await tx.concorrente.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { id: true },
      });
      if (!existe) throw new NotFoundException('Concorrente não encontrado');
      const clientes = await tx.cliente.count({
        where: { empresaId, concorrenteId: id, deletedAt: null },
      });
      if (clientes > 0) {
        throw new ConflictException(
          `${clientes} cliente(s) estão marcados com este concorrente. Desative-o em vez de excluir.`,
        );
      }
      return tx.concorrente.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: user.id, ativo: false },
      });
    });
  }

  private async mesmoNome(
    tx: TenantTx,
    empresaId: string,
    nome: string,
    exceto?: string,
  ) {
    const alvo = nomeConcorrenteCanonico(nome);
    const todos = await tx.concorrente.findMany({
      where: {
        empresaId,
        deletedAt: null,
        ...(exceto ? { id: { not: exceto } } : {}),
      },
      select: { id: true, nome: true, ativo: true },
    });
    return todos.find((c) => nomeConcorrenteCanonico(c.nome) === alvo) ?? null;
  }

  /** "" vira null nos opcionais. */
  private limpar(input: ConcorrenteUpdate) {
    const { cnpj, observacao, ativo } = input;
    return {
      ...(cnpj !== undefined ? { cnpj: cnpj?.trim() || null } : {}),
      ...(observacao !== undefined
        ? { observacao: observacao?.trim() || null }
        : {}),
      ...(ativo !== undefined ? { ativo } : {}),
    };
  }
}
