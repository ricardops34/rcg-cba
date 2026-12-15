import { NotFoundException } from '@nestjs/common';
import type {
  Prisma,
  PrismaService,
} from '../../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import type {
  IntegracaoCadastroFiscalQuery,
  IntegracaoLoteResultado,
} from '@plataforma/contracts';
import { autorIntegracao } from '../common/autor-integracao';
import { camposDaDecisao, decidirUpsert } from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';

/**
 * As operações do Prisma que um espelho simples usa. Os três cadastros fiscais
 * (TES, natureza, centro de custo) têm a mesma forma — chave, código, descrição
 * e poucos campos próprios, sem referência a outro cadastro — e o mesmo ciclo
 * do fornecedor: upsert por chave, reativação, soft delete.
 */
/** O que toda linha de espelho tem, além dos campos próprios. */
export type LinhaEspelho = Record<string, unknown> & {
  id: string;
  chave: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
};

/**
 * O pedaço do delegate do Prisma que o espelho chama. Os argumentos ficam
 * abertos porque cada modelo tem o seu `where`/`data`; o que volta é tipado.
 */
export interface DelegateEspelho {
  findMany(args: object): Promise<LinhaEspelho[]>;
  count(args: object): Promise<number>;
  findFirst(args: object): Promise<LinhaEspelho | null>;
  create(args: object): Promise<LinhaEspelho>;
  update(args: object): Promise<LinhaEspelho>;
}

export interface ConfigEspelho<TCreate extends { chave: string }> {
  /** Campo do nome na busca; sem ele, `descricao`. */
  campoNome?: 'nome';
  /** Nome na mensagem de 404 ("TES não encontrada"). */
  naoEncontrado: string;
  delegate: (tx: Prisma.TransactionClient) => DelegateEspelho;
  /** Campos gravados a partir do payload (sem chave, empresa e auditoria). */
  dados: (input: TCreate) => Record<string, unknown>;
  /** Campos devolvidos na leitura (sem id, chave e auditoria). */
  leitura: (row: LinhaEspelho) => Record<string, unknown>;
}

/**
 * Espelho de cadastro do ERP, identificado pela chave. Mesmas regras do
 * `IntegracaoFornecedoresService`: o `POST` é upsert (o ERP é a fonte da
 * verdade), o registro excluído volta pelo upsert, e o `DELETE` é soft delete.
 */
export class EspelhoCadastroService<TCreate extends { chave: string }> {
  constructor(
    protected readonly prisma: PrismaService,
    private readonly cfg: ConfigEspelho<TCreate>,
  ) {}

  private paraLeitura(row: LinhaEspelho) {
    return {
      id: row.id,
      chave: row.chave ?? '',
      ...this.cfg.leitura(row),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  findAll(empresaId: string, query: IntegracaoCadastroFiscalQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  [this.cfg.campoNome ?? 'descricao']: {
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
      const d = this.cfg.delegate(tx);
      const [data, total] = await Promise.all([
        d.findMany({
          where,
          ...paginationToSkipTake(query),
          orderBy: { codigoErp: 'asc' },
        }),
        d.count({ where }),
      ]);
      return buildPaginatedResult(
        data.map((r) => this.paraLeitura(r)),
        total,
        query,
      );
    });
  }

  findOne(empresaId: string, chave: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await this.cfg
        .delegate(tx)
        .findFirst({ where: { empresaId, chave, deletedAt: null } });
      if (!row) throw new NotFoundException(this.cfg.naoEncontrado);
      return this.paraLeitura(row);
    });
  }

  async create(empresaId: string, apiKeyId: string, input: TCreate) {
    return (await this.upsert(empresaId, apiKeyId, input)).registro;
  }

  upsert(empresaId: string, apiKeyId: string, input: TCreate) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const d = this.cfg.delegate(tx);
      // Sem `deletedAt: null` de propósito: é o que permite reativar.
      const existente = await d.findFirst({
        where: { empresaId, chave: input.chave },
      });
      const decisao = decidirUpsert(existente);
      const dados = {
        chave: input.chave,
        ...this.cfg.dados(input),
        updatedBy: autor,
      };
      const row =
        decisao === 'criar'
          ? await d.create({ data: { ...dados, empresaId, createdBy: autor } })
          : await d.update({
              where: { id: existente!.id },
              data: { ...dados, ...camposDaDecisao(decisao) },
            });
      return { registro: this.paraLeitura(row), decisao };
    });
  }

  upsertLote(
    empresaId: string,
    apiKeyId: string,
    registros: Array<Partial<TCreate> & { chave: string; excluido?: boolean }>,
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as TCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const d = this.cfg.delegate(tx);
      const existente = await d.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) return;
      await d.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }
}
