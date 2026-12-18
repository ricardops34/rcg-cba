import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService, type Prisma } from '../../common/prisma/prisma.service';
import { carregarLogo } from '../../common/pdf/carregar-logo';
import { extrairNfe, NfeXmlInvalidoError } from '../notas-saida/nfe-xml';
import { montarDanfePdf } from '../notas-saida/danfe-pdf';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import type { NotaEntradaQuery } from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { resolverEscopoVendedores } from '../../common/escopo/escopo-vendedores';

const SORT_FIELDS = new Set([
  'numero',
  'dtEmissao',
  'dtEntrada',
  'vlrItens',
  'vlrBruto',
  'ativo',
  'createdAt',
]);

const FORNECEDOR_SELECT = {
  select: { id: true, codigoErp: true, razaoSocial: true, nomeFantasia: true },
};
const CLIENTE_SELECT = {
  select: { id: true, codigoErp: true, razaoSocial: true, nomeFantasia: true },
};
const CONDICAO_SELECT = {
  select: { id: true, codigoErp: true, descricao: true },
};

// Consulta read-only das notas de compra, espelho do ERP. Sem escopo
// hierárquico de vendedor — compra não tem carteira; quem enxerga a tela já é
// recorte de perfil (Administrador e Diretor, pela migration `perm_compras`),
// justamente porque a nota carrega o custo. O corte por empresa é da RLS, via
// `withTenant`.
@Injectable()
export class NotasEntradaService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(empresaId: string, query: NotaEntradaQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.fornecedorId ? { fornecedorId: query.fornecedorId } : {}),
        ...(query.clienteId ? { clienteId: query.clienteId } : {}),
        ...(query.tipo ? { tipo: query.tipo } : {}),
        ...(query.ano !== undefined ? { ano: query.ano } : {}),
        ...(query.mes !== undefined ? { mes: query.mes } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  numero: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  chaveNfe: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  fornecedor: {
                    razaoSocial: {
                      contains: query.search,
                      mode: 'insensitive' as const,
                    },
                  },
                },
                {
                  cliente: {
                    razaoSocial: {
                      contains: query.search,
                      mode: 'insensitive' as const,
                    },
                  },
                },
              ],
            }
          : {}),
      };
      const sortField =
        query.sortBy && SORT_FIELDS.has(query.sortBy)
          ? query.sortBy
          : 'dtEmissao';
      const sortOrder = query.sortBy ? query.sortOrder : 'desc';
      const [data, total] = await Promise.all([
        tx.notaEntrada.findMany({
          where,
          include: { fornecedor: FORNECEDOR_SELECT, cliente: CLIENTE_SELECT },
          ...paginationToSkipTake(query),
          orderBy: { [sortField]: sortOrder },
        }),
        tx.notaEntrada.count({ where }),
      ]);
      return buildPaginatedResult(data, total, query);
    });
  }

  /**
   * Quem tem `notas-entrada.visualizar` vê qualquer nota, como na tela de
   * compras. Quem chega só pela Posição de Cliente (`posicao-cliente`) vê só
   * o que a aba Devoluções lista: devolução (tipo 'D') de cliente da carteira
   * dele. A nota de compra carrega custo, e o id não pode ser a chave que abre
   * isso para o vendedor.
   */
  findOne(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const nota = await tx.notaEntrada.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(await this.acesso(tx, empresaId, user)),
        },
        include: {
          fornecedor: FORNECEDOR_SELECT,
          cliente: CLIENTE_SELECT,
          condicaoPagamento: CONDICAO_SELECT,
          itens: {
            where: { deletedAt: null },
            orderBy: { item: 'asc' },
            include: {
              produto: {
                select: {
                  id: true,
                  codigoErp: true,
                  descricao: true,
                  unidade: true,
                },
              },
              armazem: {
                select: { id: true, codigoErp: true, descricao: true },
              },
            },
          },
        },
      });
      if (!nota) throw new NotFoundException('Nota de entrada não encontrada');
      return nota;
    });
  }

  /**
   * Quem alcança qual nota. `notas-entrada.visualizar` vê todas; a Central de
   * Notas (`central-notas.visualizar`) também, porque já lista todo documento
   * recebido, com o custo. Pela Posição de Cliente, só a devolução (tipo D) de
   * cliente da carteira.
   */
  private async acesso(
    tx: Prisma.TransactionClient,
    empresaId: string,
    user: AuthenticatedUser,
  ): Promise<Prisma.NotaEntradaWhereInput> {
    const veTodas =
      user.isAdmin ||
      user.permissoes.includes('notas-entrada.visualizar') ||
      user.permissoes.includes('central-notas.visualizar');
    if (veTodas) return {};
    const escopo = await resolverEscopoVendedores(tx, empresaId, user);
    return {
      tipo: 'D',
      cliente: escopo ? { vendedorId: { in: escopo } } : { isNot: null },
    };
  }

  /** XML guardado da nota de formulário próprio que o usuário alcança. */
  private lerXml(empresaId: string, user: AuthenticatedUser, id: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const nota = await tx.notaEntrada.findFirst({
        where: {
          id,
          empresaId,
          deletedAt: null,
          ...(await this.acesso(tx, empresaId, user)),
        },
        select: {
          id: true,
          numero: true,
          chaveNfe: true,
          xml: { select: { conteudo: true } },
        },
      });
      if (!nota) throw new NotFoundException('Nota de entrada não encontrada');
      if (!nota.xml) {
        throw new ConflictException(
          `A NF ${nota.numero} não tem o XML autorizado na plataforma — só a nota de ` +
            'formulário próprio recebe, e o ERP precisa enviá-lo.',
        );
      }
      return { nota, conteudo: nota.xml.conteudo };
    });
  }

  /** DANFE da nota de entrada de formulário próprio, a partir do XML. */
  async gerarDanfe(empresaId: string, user: AuthenticatedUser, id: string) {
    const { nota, conteudo } = await this.lerXml(empresaId, user, id);
    let dados: ReturnType<typeof extrairNfe>;
    try {
      dados = extrairNfe(conteudo);
    } catch (erro) {
      if (erro instanceof NfeXmlInvalidoError) {
        throw new ConflictException(
          `O XML guardado para a NF ${nota.numero} não pôde ser lido: ${erro.message}`,
        );
      }
      throw erro;
    }
    // Logo como na saída: o do DANFE, ou o da empresa (fora da transação).
    const empresa = await this.prisma.empresa.findFirst({
      where: { id: empresaId, deletedAt: null },
      select: { logoDanfeUrl: true, logoUrl: true },
    });
    const logo =
      (await carregarLogo(empresa?.logoDanfeUrl)) ??
      (await carregarLogo(empresa?.logoUrl));
    return {
      conteudo: montarDanfePdf(dados, { logo }),
      nomeArquivo: `danfe-${dados.numero ?? nota.numero}.pdf`,
    };
  }

  async obterXml(empresaId: string, user: AuthenticatedUser, id: string) {
    const { nota, conteudo } = await this.lerXml(empresaId, user, id);
    return {
      conteudo: Buffer.from(conteudo, 'utf8'),
      nomeArquivo: `nfe-${nota.chaveNfe ?? nota.numero}.xml`,
    };
  }

  /**
   * Lote da Central (emitidas): os XML das marcadas que têm. Ids que não são
   * de nota de entrada (os da saída vêm no mesmo lote) ficam de fora.
   */
  async xmlsLote(empresaId: string, user: AuthenticatedUser, ids: string[]) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const rows = await tx.notaEntrada.findMany({
        where: {
          id: { in: ids },
          empresaId,
          deletedAt: null,
          ...(await this.acesso(tx, empresaId, user)),
          xml: { isNot: null },
        },
        select: {
          numero: true,
          chaveNfe: true,
          situacaoNfe: true,
          xml: { select: { conteudo: true } },
        },
      });
      return rows.map((r) => ({
        nome: `nfe-${r.chaveNfe ?? r.numero}.xml`,
        conteudo: r.xml!.conteudo,
        cancelada: r.situacaoNfe === 'cancelada',
      }));
    });
  }
}
