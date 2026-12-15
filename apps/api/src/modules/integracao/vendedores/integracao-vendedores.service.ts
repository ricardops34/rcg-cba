import { gravarWhatsappDoUsuario } from '../../../common/usuarios/whatsapp-do-usuario';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PrismaService,
  Prisma,
  type TenantTx,
} from '../../../common/prisma/prisma.service';
import {
  SELECT_ANIVERSARIO_VENDEDOR,
  aniversarioDoVendedor,
  gravarNascimentoDoErp,
  nascimentoDe,
} from '../../../common/usuarios/aniversario';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import type {
  IntegracaoVendedor,
  IntegracaoVendedorCreate,
  IntegracaoVendedorQuery,
  IntegracaoVendedorUpdate,
  IntegracaoVendedorLoteItem,
  IntegracaoLoteResultado,
} from '@plataforma/contracts';
import { autorIntegracao } from '../common/autor-integracao';
import {
  camposDaDecisao,
  decidirUpsert,
  type DecisaoUpsert,
} from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';

// O ERP fala em "código do supervisor"; internamente a hierarquia é um
// ponteiro só (`superiorId`), que aponta para quem responde — supervisor,
// gerente ou o que a empresa tiver acima. Para o contrato de integração, o
// superior imediato **é** o supervisor.
const INCLUDE = {
  superior: { select: { chave: true } },
  ...SELECT_ANIVERSARIO_VENDEDOR,
} satisfies Prisma.VendedorInclude;
type VendedorComSuperior = Prisma.VendedorGetPayload<{
  include: typeof INCLUDE;
}>;

@Injectable()
export class IntegracaoVendedoresService {
  constructor(private readonly prisma: PrismaService) {}

  private paraLeitura(row: VendedorComSuperior): IntegracaoVendedor {
    return {
      id: row.id,
      chave: row.chave ?? '',
      codigoErp: row.codigoErp,
      nome: row.nome,
      nomeReduzido: row.nomeReduzido,
      telefone: row.telefone,
      email: row.email,
      dataNascimento: nascimentoDe(aniversarioDoVendedor(row)),
      // O contrato com o ERP continua falando em dois booleanos; internamente
      // o papel virou um campo só (Vendedor.tipo). A conversão fica aqui para
      // não quebrar quem já integra.
      vendedor: row.tipo === 'vendedor',
      supervisorChave: row.superior?.chave ?? null,
      supervisor: row.tipo === 'superior',
      percComissao: row.percComissao,
      ativo: row.ativo,
      desligado: row.desligado,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  /** A data de nascimento não mora no vendedor (ver common/usuarios/aniversario.ts). */
  private async comNascimentoDoErp(
    tx: TenantTx,
    empresaId: string,
    vendedor: VendedorComSuperior,
    data: Date | null | undefined,
    autor: string,
  ): Promise<IntegracaoVendedor> {
    if (!data) return this.paraLeitura(vendedor);
    await gravarNascimentoDoErp(tx, empresaId, vendedor, data, autor);
    return this.paraLeitura(
      await tx.vendedor.findUniqueOrThrow({
        where: { id: vendedor.id },
        include: INCLUDE,
      }),
    );
  }

  findAll(empresaId: string, query: IntegracaoVendedorQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? { nome: { contains: query.search, mode: 'insensitive' as const } }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.vendedor.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { nome: 'asc' },
        }),
        tx.vendedor.count({ where }),
      ]);
      return buildPaginatedResult(
        data.map((r) => this.paraLeitura(r)),
        total,
        query,
      );
    });
  }

  async findOne(empresaId: string, chave: string): Promise<IntegracaoVendedor> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.vendedor.findFirst({
        where: { empresaId, chave, deletedAt: null },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException('Vendedor não encontrado');
      return this.paraLeitura(row);
    });
  }

  async create(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoVendedorCreate,
  ): Promise<IntegracaoVendedor> {
    const { registro } = await this.upsert(empresaId, apiKeyId, input);
    return registro;
  }

  /**
   * O mesmo upsert do `create`, devolvendo também **o que aconteceu**.
   *
   * Só o lote precisa dessa informação — é o que separa `criados` de
   * `atualizados` no relatório. O `create` continua devolvendo apenas o
   * registro, porque o REST individual responde a entidade e a decisão não
   * cabe no corpo dela.
   */
  async upsert(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoVendedorCreate,
  ): Promise<{ registro: IntegracaoVendedor; decisao: DecisaoUpsert }> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.vendedor.findFirst({
        where: { empresaId, chave: input.chave },
      });
      const decisao = decidirUpsert(existente);

      let supervisorId: string | null = null;
      if (input.supervisorChave) {
        const supervisor = await tx.vendedor.findFirst({
          where: {
            empresaId,
            chave: input.supervisorChave,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!supervisor) {
          throw new NotFoundException(
            `supervisorChave '${input.supervisorChave}' não encontrado`,
          );
        }
        supervisorId = supervisor.id;
      }

      // usuarioId nunca é tocado pelo ERP — vínculo
      // mantidos manualmente na tela (mesmo critério dos imports). Isso vale
      // também na reativação: um vendedor que volta mantém o vínculo com o
      // usuário que tinha.
      const dados = {
        chave: input.chave,
        codigoErp: input.codigoErp ?? null,
        nome: input.nome,
        nomeReduzido: input.nomeReduzido ?? null,
        telefone: input.telefone ?? null,
        email: input.email ?? null,
        tipo: input.supervisor ? ('superior' as const) : ('vendedor' as const),
        superiorId: supervisorId,
        percComissao: input.percComissao ?? null,
        // Desligado manda no ativo, como na tela.
        ativo: input.desligado ? false : input.ativo,
        desligado: input.desligado,
        updatedBy: autor,
      };

      if (decisao !== 'criar') {
        const atualizadoUpsert = await tx.vendedor.update({
          where: { id: existente!.id },
          data: { ...dados, ...camposDaDecisao(decisao) },
          include: INCLUDE,
        });
        if (atualizadoUpsert.usuarioId) {
          await gravarWhatsappDoUsuario(tx, atualizadoUpsert.usuarioId, empresaId, atualizadoUpsert.telefone, autor);
        }
        const registro = await this.comNascimentoDoErp(tx, empresaId, atualizadoUpsert, input.dataNascimento, autor);
        return { registro, decisao };
      }

      const criado = await tx.vendedor.create({
        data: { ...dados, empresaId, createdBy: autor },
        include: INCLUDE,
      });
      const registro = await this.comNascimentoDoErp(tx, empresaId, criado, input.dataNascimento, autor);
      return { registro, decisao };
    });
  }

  /**
   * Aplica um lote. Ver `processarLote` para a ordem e o tratamento de erro;
   * aqui fica só o que é da entidade.
   *
   * A reativação conta como `atualizado`: a linha já existia e mantém o mesmo
   * uuid — quem lê o relatório está conferindo quantos registros novos
   * entraram, e um código que volta do soft delete não é um deles.
   */
  upsertLote(
    empresaId: string,
    apiKeyId: string,
    registros: IntegracaoVendedorLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as IntegracaoVendedorCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async update(
    empresaId: string,
    apiKeyId: string,
    chave: string,
    input: IntegracaoVendedorUpdate,
  ): Promise<IntegracaoVendedor> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.vendedor.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) throw new NotFoundException('Vendedor não encontrado');

      let supervisorId: string | null | undefined = undefined;
      if (input.supervisorChave !== undefined) {
        if (input.supervisorChave === null) {
          supervisorId = null;
        } else {
          const supervisor = await tx.vendedor.findFirst({
            where: {
              empresaId,
              chave: input.supervisorChave,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (!supervisor) {
            throw new NotFoundException(
              `supervisorChave '${input.supervisorChave}' não encontrado`,
            );
          }
          supervisorId = supervisor.id;
        }
      }

      // Os dois booleanos do contrato do ERP definem o tipo; sem nenhum deles,
      // o papel gravado aqui é preservado. O ERP só conhece "vendedor" e
      // "supervisor" — internamente qualquer degrau acima do vendedor é
      // `superior`, e a posição real vem da cadeia `superiorId`.
      const tipo =
        input.supervisor === undefined && input.vendedor === undefined
          ? undefined
          : (input.supervisor ?? existente.tipo === 'superior')
            ? ('superior' as const)
            : ('vendedor' as const);

      const atualizado = await tx.vendedor.update({
        where: { id: existente.id },
        data: {
          ...(tipo !== undefined ? { tipo } : {}),
          ...(input.codigoErp !== undefined
            ? { codigoErp: input.codigoErp ?? null }
            : {}),
          ...(input.nome !== undefined ? { nome: input.nome } : {}),
          ...(input.nomeReduzido !== undefined
            ? { nomeReduzido: input.nomeReduzido }
            : {}),
          ...(input.telefone !== undefined ? { telefone: input.telefone } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(supervisorId !== undefined ? { superiorId: supervisorId } : {}),
          ...(input.percComissao !== undefined
            ? { percComissao: input.percComissao }
            : {}),
          ...(input.ativo !== undefined ? { ativo: input.ativo } : {}),
          ...(input.desligado !== undefined
            ? { desligado: input.desligado, ativo: !input.desligado }
            : {}),
          updatedBy: autor,
        },
        include: INCLUDE,
      });
      if (atualizado.usuarioId && input.telefone !== undefined) {
        await gravarWhatsappDoUsuario(tx, atualizado.usuarioId, empresaId, atualizado.telefone, autor);
      }
      return this.comNascimentoDoErp(tx, empresaId, atualizado, input.dataNascimento, autor);
    });
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.vendedor.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) return;
      await tx.vendedor.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }
}
