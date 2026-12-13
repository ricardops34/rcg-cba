import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  IntegracaoAmarracaoQuery,
  IntegracaoLoteResultado,
  IntegracaoProdutoClienteCreate,
  IntegracaoProdutoFornecedorCreate,
  PaginationQuery,
} from '@plataforma/contracts';
import {
  type Prisma,
  PrismaService,
} from '../../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import { autorIntegracao } from '../common/autor-integracao';
import { camposDaDecisao, decidirUpsert } from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';
import { resolverCliente } from '../common/resolver-cliente';
import { resolverProduto } from '../common/resolver-produto';

type Tx = Prisma.TransactionClient;
export type TipoAmarracao = 'fornecedor' | 'cliente';

/** O payload das duas rotas, já no formato comum. */
interface AmarracaoEntrada {
  chave: string;
  parceiroChave: string;
  produtoChave: string;
  codigo: string;
  descricao?: string | null;
  unidadeNfe?: '1' | '2' | null;
  ativo?: boolean;
}

const INCLUDE = {
  fornecedor: { select: { chave: true, codigoErp: true } },
  cliente: { select: { chave: true, codigoErp: true } },
  produto: { select: { chave: true, codigoErp: true } },
} as const;

type LinhaAmarracao = Prisma.AmarracaoProdutoGetPayload<{
  include: typeof INCLUDE;
}>;

/**
 * Código e loja do parceiro a partir da chave `FILIAL-COD-LOJA` (SA1/SA2), e
 * código do produto a partir de `FILIAL-COD` (SB1). O ERP grava a SA5/SA7 com
 * os campos separados; mandar já separado poupa o parse do lado de lá.
 */
export function partesChave(chave: string | null | undefined): string[] {
  if (!chave) return [];
  return chave.split('-').slice(1);
}

/**
 * Amarração produto × parceiro (SA5 e SA7) — Central de Notas, fase 1b.
 *
 * Duas mãos:
 * - **ERP → plataforma**: varredura por chave, como os demais espelhos
 *   (`POST` = upsert, `PUT` = lote, `DELETE` = soft delete).
 * - **plataforma → ERP**: o que a tela cria ou altera fica `pendente`; o ERP
 *   lê em `GET .../pendentes`, grava na SA5/SA7 e confirma com a chave
 *   (`PATCH .../pendentes/:id`) ou devolve o erro (`.../erro`).
 *
 * Enquanto a amarração está pendente, a varredura não sobrescreve o que o
 * usuário fez — só registra a chave. Quando o ERP confirma, a próxima
 * varredura traz o registro como ficou lá, e esse passa a valer.
 */
@Injectable()
export class IntegracaoAmarracoesService {
  constructor(private readonly prisma: PrismaService) {}

  private paraLeitura(tipo: TipoAmarracao, row: LinhaAmarracao) {
    const comum = {
      id: row.id,
      chave: row.chave ?? '',
      produtoChave: row.produto.chave,
      descricao: row.descricaoParceiro,
      ativo: row.ativo,
      situacaoErp: row.situacaoErp,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
    return tipo === 'fornecedor'
      ? {
          ...comum,
          fornecedorChave: row.fornecedor?.chave ?? null,
          codigoFornecedor: row.codigoParceiro,
          unidadeNfe: row.unidadeNfe,
        }
      : {
          ...comum,
          clienteChave: row.cliente?.chave ?? null,
          codigoCliente: row.codigoParceiro,
        };
  }

  private async resolverParceiro(
    tx: Tx,
    tipo: TipoAmarracao,
    empresaId: string,
    chave: string,
  ): Promise<string> {
    if (tipo === 'cliente') {
      return (await resolverCliente(tx, empresaId, chave))!;
    }
    const valores = [...new Set([chave, chave.trim()])];
    const fornecedor = await tx.fornecedor.findFirst({
      where: { empresaId, deletedAt: null, chave: { in: valores } },
      select: { id: true },
    });
    if (!fornecedor) {
      throw new NotFoundException(`fornecedorChave '${chave}' não encontrado`);
    }
    return fornecedor.id;
  }

  findAll(
    tipo: TipoAmarracao,
    empresaId: string,
    query: IntegracaoAmarracaoQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const parceiro = tipo === 'fornecedor' ? 'fornecedor' : 'cliente';
      const where: Prisma.AmarracaoProdutoWhereInput = {
        empresaId,
        tipo,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.parceiroChave
          ? { [parceiro]: { chave: query.parceiroChave } }
          : {}),
        ...(query.search
          ? {
              OR: [
                {
                  codigoParceiro: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
                {
                  descricaoParceiro: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.amarracaoProduto.findMany({
          where,
          include: INCLUDE,
          orderBy: [{ codigoParceiro: 'asc' }, { id: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.amarracaoProduto.count({ where }),
      ]);
      return buildPaginatedResult(
        rows.map((r) => this.paraLeitura(tipo, r)),
        total,
        query,
      );
    });
  }

  findOne(tipo: TipoAmarracao, empresaId: string, chave: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.amarracaoProduto.findFirst({
        where: { empresaId, tipo, chave, deletedAt: null },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException('Amarração não encontrada');
      return this.paraLeitura(tipo, row);
    });
  }

  static readonly deFornecedor = (
    i: IntegracaoProdutoFornecedorCreate,
  ): AmarracaoEntrada => ({
    chave: i.chave,
    parceiroChave: i.fornecedorChave,
    produtoChave: i.produtoChave,
    codigo: i.codigoFornecedor,
    descricao: i.descricao,
    unidadeNfe: i.unidadeNfe,
    ativo: i.ativo,
  });

  static readonly deCliente = (
    i: IntegracaoProdutoClienteCreate,
  ): AmarracaoEntrada => ({
    chave: i.chave,
    parceiroChave: i.clienteChave,
    produtoChave: i.produtoChave,
    codigo: i.codigoCliente,
    descricao: i.descricao,
    ativo: i.ativo,
  });

  async create(
    tipo: TipoAmarracao,
    empresaId: string,
    apiKeyId: string,
    input: AmarracaoEntrada,
  ) {
    return (await this.upsert(tipo, empresaId, apiKeyId, input)).registro;
  }

  upsert(
    tipo: TipoAmarracao,
    empresaId: string,
    apiKeyId: string,
    input: AmarracaoEntrada,
  ) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const parceiroId = await this.resolverParceiro(
        tx,
        tipo,
        empresaId,
        input.parceiroChave,
      );
      const produto = await resolverProduto(tx, empresaId, input.produtoChave);
      const campoParceiro =
        tipo === 'fornecedor' ? 'fornecedorId' : 'clienteId';

      // Sem `deletedAt: null` de propósito: é o que permite reativar.
      const existente = await tx.amarracaoProduto.findFirst({
        where: { empresaId, tipo, chave: input.chave },
      });
      // A amarração feita na tela ainda não tem chave: a varredura que traz o
      // mesmo parceiro + produto é ela voltando do ERP — adota, não duplica.
      // Na SA5 o código do fornecedor faz parte da chave (um produto pode ter
      // vários códigos no mesmo fornecedor), então ele entra na comparação.
      const alvo =
        existente ??
        (await tx.amarracaoProduto.findFirst({
          where: {
            empresaId,
            tipo,
            chave: null,
            deletedAt: null,
            [campoParceiro]: parceiroId,
            produtoId: produto.id,
            ...(tipo === 'fornecedor' ? { codigoParceiro: input.codigo } : {}),
          },
        }));

      if (alvo && !alvo.deletedAt && alvo.situacaoErp === 'pendente') {
        const row = await tx.amarracaoProduto.update({
          where: { id: alvo.id },
          data: { chave: input.chave, updatedBy: autor },
          include: INCLUDE,
        });
        return {
          registro: this.paraLeitura(tipo, row),
          decisao: 'atualizar' as const,
        };
      }

      const decisao = decidirUpsert(alvo);
      const dados = {
        chave: input.chave,
        fornecedorId: tipo === 'fornecedor' ? parceiroId : null,
        clienteId: tipo === 'cliente' ? parceiroId : null,
        produtoId: produto.id,
        codigoParceiro: input.codigo,
        descricaoParceiro: input.descricao ?? null,
        unidadeNfe: tipo === 'fornecedor' ? (input.unidadeNfe ?? null) : null,
        ativo: input.ativo ?? true,
        situacaoErp: 'sincronizada',
        erroErp: null,
        updatedBy: autor,
      };
      const row =
        decisao === 'criar'
          ? await tx.amarracaoProduto.create({
              data: {
                ...dados,
                empresaId,
                tipo,
                origem: 'erp',
                createdBy: autor,
              },
              include: INCLUDE,
            })
          : await tx.amarracaoProduto.update({
              where: { id: alvo!.id },
              data: { ...dados, ...camposDaDecisao(decisao) },
              include: INCLUDE,
            });
      return { registro: this.paraLeitura(tipo, row), decisao };
    });
  }

  upsertLote(
    tipo: TipoAmarracao,
    empresaId: string,
    apiKeyId: string,
    registros: Array<{ chave: string; excluido?: boolean }>,
    converter: (item: never) => AmarracaoEntrada,
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(tipo, empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        tipo,
        empresaId,
        apiKeyId,
        converter(item as never),
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async remove(
    tipo: TipoAmarracao,
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.amarracaoProduto.findFirst({
        where: { empresaId, tipo, chave, deletedAt: null },
        select: { id: true },
      });
      if (!existente) return;
      await tx.amarracaoProduto.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }

  /**
   * Fila de envio ao ERP: amarrações criadas ou alteradas na tela. Mais
   * antiga primeiro. Código e loja do parceiro e código do produto vão
   * separados, prontos para a SA5/SA7.
   */
  listarPendentes(
    tipo: TipoAmarracao,
    empresaId: string,
    query: PaginationQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      // Amarração de fornecedor cadastrado pela Central que o ERP ainda não
      // incluiu (sem chave) espera: sem código e loja, a SA5 recusaria.
      const where = {
        empresaId,
        tipo,
        situacaoErp: 'pendente',
        deletedAt: null,
        ...(tipo === 'fornecedor'
          ? { fornecedor: { chave: { not: null } } }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.amarracaoProduto.findMany({
          where,
          include: INCLUDE,
          orderBy: [{ alteradoEm: 'asc' }, { id: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.amarracaoProduto.count({ where }),
      ]);
      const data = rows.map((r) => {
        const parceiro = tipo === 'fornecedor' ? r.fornecedor : r.cliente;
        const [parceiroCodigo, parceiroLoja] = partesChave(parceiro?.chave);
        const [produtoCodigo] = partesChave(r.produto.chave);
        return {
          id: r.id,
          // A versão: devolva-a no PATCH .../pendentes/:id.
          alteradoEm: r.alteradoEm.toISOString(),
          // Sem chave = nunca foi ao ERP (inclusão); com chave = alteração.
          operacao: r.chave ? ('alterar' as const) : ('incluir' as const),
          chave: r.chave,
          parceiroChave: parceiro?.chave ?? null,
          parceiroCodigo: parceiroCodigo ?? null,
          parceiroLoja: parceiroLoja ?? null,
          produtoChave: r.produto.chave,
          produtoCodigo: produtoCodigo ?? r.produto.codigoErp,
          codigoParceiro: r.codigoParceiro,
          descricao: r.descricaoParceiro,
          unidadeNfe: tipo === 'fornecedor' ? r.unidadeNfe : null,
        };
      });
      return buildPaginatedResult(data, total, query);
    });
  }

  private async conferirPendente(
    tx: Tx,
    tipo: TipoAmarracao,
    empresaId: string,
    id: string,
  ) {
    const item = await tx.amarracaoProduto.findFirst({
      where: { id, empresaId, tipo, deletedAt: null },
      select: { situacaoErp: true },
    });
    if (!item) throw new NotFoundException('Amarração não encontrada na fila');
    if (item.situacaoErp !== 'pendente') {
      throw new ConflictException('Amarração já confirmada pelo ERP');
    }
  }

  /**
   * O ERP gravou: a amarração sai da fila e passa a usar a chave do ERP —
   * desde que não tenha mudado depois da leitura (a condição vai no próprio
   * UPDATE). Se a varredura já tinha trazido o mesmo registro como outra
   * linha, essa linha é absorvida: a chave é uma só.
   */
  confirmar(
    tipo: TipoAmarracao,
    empresaId: string,
    apiKeyId: string,
    id: string,
    dto: { alteradoEm: string; chave: string },
  ) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conferirPendente(tx, tipo, empresaId, id);
      const agora = new Date();
      await tx.amarracaoProduto.updateMany({
        where: { empresaId, tipo, chave: dto.chave, id: { not: id } },
        data: {
          chave: null,
          ativo: false,
          deletedAt: agora,
          deletedBy: autor,
        },
      });
      const { count } = await tx.amarracaoProduto.updateMany({
        where: {
          id,
          empresaId,
          situacaoErp: 'pendente',
          alteradoEm: new Date(dto.alteradoEm),
        },
        data: {
          chave: dto.chave,
          situacaoErp: 'sincronizada',
          erroErp: null,
          enviadoEm: agora,
          updatedBy: autor,
        },
      });
      if (count === 0) {
        throw new ConflictException(
          'A amarração mudou depois da leitura — leia a fila de novo e reenvie.',
        );
      }
      return { id, chave: dto.chave, situacaoErp: 'sincronizada' as const };
    });
  }

  /** O ERP recusou: sai da fila com o motivo, até o usuário corrigir na tela. */
  registrarErro(
    tipo: TipoAmarracao,
    empresaId: string,
    apiKeyId: string,
    id: string,
    dto: { alteradoEm: string; mensagem: string },
  ) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.conferirPendente(tx, tipo, empresaId, id);
      const { count } = await tx.amarracaoProduto.updateMany({
        where: {
          id,
          empresaId,
          situacaoErp: 'pendente',
          alteradoEm: new Date(dto.alteradoEm),
        },
        data: {
          situacaoErp: 'erro',
          erroErp: dto.mensagem,
          updatedBy: autor,
        },
      });
      if (count === 0) {
        throw new ConflictException(
          'A amarração mudou depois da leitura — leia a fila de novo.',
        );
      }
      return { id, situacaoErp: 'erro' as const };
    });
  }
}
