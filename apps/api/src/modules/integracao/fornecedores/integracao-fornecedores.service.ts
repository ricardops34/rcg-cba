import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService, Prisma } from '../../../common/prisma/prisma.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import type {
  IntegracaoFornecedor,
  IntegracaoFornecedorCreate,
  IntegracaoFornecedorQuery,
  IntegracaoFornecedorUpdate,
  IntegracaoFornecedorLoteItem,
  IntegracaoLoteResultado,
  PaginationQuery,
} from '@plataforma/contracts';
import { autorIntegracao } from '../common/autor-integracao';
import {
  camposDaDecisao,
  decidirUpsert,
  type DecisaoUpsert,
} from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';

type FornecedorRow = Prisma.FornecedorGetPayload<object>;

@Injectable()
export class IntegracaoFornecedoresService {
  constructor(private readonly prisma: PrismaService) {}

  private paraLeitura(row: FornecedorRow): IntegracaoFornecedor {
    return {
      id: row.id,
      chave: row.chave ?? '',
      codigoErp: row.codigoErp,
      tipoPessoa: row.tipoPessoa,
      razaoSocial: row.razaoSocial,
      nomeFantasia: row.nomeFantasia,
      cnpjCpf: row.cnpjCpf,
      inscricaoEstadual: row.inscricaoEstadual,
      inscricaoMunicipal: row.inscricaoMunicipal,
      contato: row.contato,
      email: row.email,
      telefone: row.telefone,
      celular: row.celular,
      endereco: row.endereco,
      complemento: row.complemento,
      bairro: row.bairro,
      municipio: row.municipio,
      uf: row.uf,
      cep: row.cep,
      observacao: row.observacao,
      ativo: row.ativo,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  findAll(empresaId: string, query: IntegracaoFornecedorQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.search
          ? {
              OR: [
                {
                  razaoSocial: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  cnpjCpf: {
                    contains: query.search,
                    mode: 'insensitive' as const,
                  },
                },
              ],
            }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.fornecedor.findMany({
          where,
          ...paginationToSkipTake(query),
          orderBy: { razaoSocial: 'asc' },
        }),
        tx.fornecedor.count({ where }),
      ]);
      return buildPaginatedResult(
        data.map((r) => this.paraLeitura(r)),
        total,
        query,
      );
    });
  }

  async findOne(
    empresaId: string,
    chave: string,
  ): Promise<IntegracaoFornecedor> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.fornecedor.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!row) throw new NotFoundException('Fornecedor não encontrado');
      return this.paraLeitura(row);
    });
  }

  async create(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoFornecedorCreate,
  ): Promise<IntegracaoFornecedor> {
    const { registro } = await this.upsert(empresaId, apiKeyId, input);
    return registro;
  }

  /**
   * O mesmo upsert do `create`, devolvendo também **o que aconteceu** — só o
   * lote precisa disso, para separar `criados` de `atualizados`.
   */
  async upsert(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoFornecedorCreate,
  ): Promise<{ registro: IntegracaoFornecedor; decisao: DecisaoUpsert }> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      // Sem `deletedAt: null` de propósito: é o que permite reativar um
      // fornecedor que o ERP mandar de volta.
      let existente = await tx.fornecedor.findFirst({
        where: { empresaId, chave: input.chave },
      });
      // Cadastrado pela Central e ainda sem chave: a varredura da SA2 pode
      // chegar antes da confirmação do ERP — o registro é o mesmo, adota-se
      // (sem isso nasceria um segundo fornecedor com o mesmo CNPJ).
      if (!existente && input.cnpjCpf) {
        existente = await tx.fornecedor.findFirst({
          where: {
            empresaId,
            chave: null,
            origem: 'plataforma',
            cnpjCpf: input.cnpjCpf,
            deletedAt: null,
          },
          orderBy: { createdAt: 'asc' },
        });
      }
      const adotado =
        !!existente &&
        existente.origem === 'plataforma' &&
        existente.situacaoErp !== 'sincronizada';
      const decisao = decidirUpsert(existente);

      const dados = {
        chave: input.chave,
        codigoErp: input.codigoErp ?? null,
        tipoPessoa: input.tipoPessoa,
        razaoSocial: input.razaoSocial,
        nomeFantasia: input.nomeFantasia ?? null,
        cnpjCpf: input.cnpjCpf ?? null,
        inscricaoEstadual: input.inscricaoEstadual ?? null,
        inscricaoMunicipal: input.inscricaoMunicipal ?? null,
        contato: input.contato ?? null,
        email: input.email ?? null,
        telefone: input.telefone ?? null,
        celular: input.celular ?? null,
        endereco: input.endereco ?? null,
        complemento: input.complemento ?? null,
        bairro: input.bairro ?? null,
        municipio: input.municipio ?? null,
        uf: input.uf ?? null,
        cep: input.cep ?? null,
        observacao: input.observacao ?? null,
        ativo: input.ativo,
        updatedBy: autor,
      };

      if (decisao !== 'criar') {
        const atualizado = await tx.fornecedor.update({
          where: { id: existente!.id },
          data: {
            ...dados,
            ...camposDaDecisao(decisao),
            ...(adotado
              ? {
                  situacaoErp: 'sincronizada',
                  erroErp: null,
                  enviadoEm: new Date(),
                }
              : {}),
          },
        });
        return { registro: this.paraLeitura(atualizado), decisao };
      }

      const criado = await tx.fornecedor.create({
        data: { ...dados, empresaId, createdBy: autor },
      });
      return { registro: this.paraLeitura(criado), decisao };
    });
  }

  /**
   * Fila de envio (Central de Notas, 12/12/2026): fornecedores cadastrados
   * pela plataforma a partir do XML, aguardando o ERP incluir na SA2. O ERP
   * gera o código e a loja. Guarde o `alteradoEm`: ele volta no PATCH.
   */
  listarPendentes(empresaId: string, query: PaginationQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        origem: 'plataforma',
        situacaoErp: 'pendente',
        deletedAt: null,
      };
      const [rows, total] = await Promise.all([
        tx.fornecedor.findMany({
          where,
          orderBy: [{ alteradoEm: 'asc' }, { id: 'asc' }],
          ...paginationToSkipTake(query),
        }),
        tx.fornecedor.count({ where }),
      ]);
      const data = rows.map((r) => ({
        id: r.id,
        alteradoEm: r.alteradoEm.toISOString(),
        tipoPessoa: r.tipoPessoa,
        razaoSocial: r.razaoSocial,
        nomeFantasia: r.nomeFantasia,
        cnpjCpf: r.cnpjCpf,
        inscricaoEstadual: r.inscricaoEstadual,
        endereco: r.endereco,
        complemento: r.complemento,
        bairro: r.bairro,
        // IBGE com 7 dígitos; o ERP grava os 5 últimos em A2_COD_MUN.
        codigoMunicipio: r.codigoMunicipio,
        municipio: r.municipio,
        uf: r.uf,
        cep: r.cep,
        telefone: r.telefone,
        email: r.email,
      }));
      return buildPaginatedResult(data, total, query);
    });
  }

  /**
   * O ERP incluiu na SA2: o fornecedor passa a usar a chave do ERP — desde
   * que não tenha mudado depois da leitura. Confirmação repetida com a mesma
   * chave (a varredura já adotou, ou a resposta anterior se perdeu) é
   * sucesso. Se outra linha já tem a chave, os documentos e amarrações
   * passam para ela e a linha da Central sai.
   */
  confirmar(
    empresaId: string,
    apiKeyId: string,
    id: string,
    dto: { alteradoEm: string; chave: string; codigoErp: string },
  ) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.fornecedor.findFirst({
        where: { id, empresaId, origem: 'plataforma' },
        select: { situacaoErp: true, chave: true, deletedAt: true },
      });
      if (!row)
        throw new NotFoundException('Fornecedor não encontrado na fila');
      if (row.situacaoErp === 'sincronizada' && row.chave === dto.chave) {
        return { id, chave: dto.chave, situacaoErp: 'sincronizada' as const };
      }
      if (row.situacaoErp !== 'pendente' || row.deletedAt) {
        throw new ConflictException('Fornecedor já confirmado pelo ERP');
      }
      const agora = new Date();
      const outro = await tx.fornecedor.findFirst({
        where: { empresaId, chave: dto.chave, id: { not: id } },
        select: { id: true },
      });
      if (outro) {
        await tx.documentoRecebido.updateMany({
          where: { empresaId, fornecedorId: id },
          data: { fornecedorId: outro.id, updatedBy: autor },
        });
        await tx.amarracaoProduto.updateMany({
          where: { empresaId, fornecedorId: id },
          data: { fornecedorId: outro.id, updatedBy: autor },
        });
        await tx.fornecedor.update({
          where: { id },
          data: {
            situacaoErp: 'sincronizada',
            enviadoEm: agora,
            deletedAt: agora,
            deletedBy: autor,
          },
        });
        return {
          id: outro.id,
          chave: dto.chave,
          situacaoErp: 'sincronizada' as const,
        };
      }
      const { count } = await tx.fornecedor.updateMany({
        where: {
          id,
          empresaId,
          situacaoErp: 'pendente',
          alteradoEm: new Date(dto.alteradoEm),
        },
        data: {
          chave: dto.chave,
          codigoErp: dto.codigoErp,
          situacaoErp: 'sincronizada',
          erroErp: null,
          enviadoEm: agora,
          updatedBy: autor,
        },
      });
      if (count === 0) {
        throw new ConflictException(
          'O fornecedor mudou depois da leitura — leia a fila de novo.',
        );
      }
      return { id, chave: dto.chave, situacaoErp: 'sincronizada' as const };
    });
  }

  /** O ERP recusou: sai da fila com o motivo, visível na Central, até reenviar. */
  registrarErro(
    empresaId: string,
    apiKeyId: string,
    id: string,
    dto: { alteradoEm: string; mensagem: string },
  ) {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.fornecedor.findFirst({
        where: { id, empresaId, origem: 'plataforma', deletedAt: null },
        select: { situacaoErp: true },
      });
      if (!row)
        throw new NotFoundException('Fornecedor não encontrado na fila');
      if (row.situacaoErp !== 'pendente') {
        throw new ConflictException('Fornecedor não está aguardando o ERP');
      }
      const { count } = await tx.fornecedor.updateMany({
        where: {
          id,
          empresaId,
          situacaoErp: 'pendente',
          alteradoEm: new Date(dto.alteradoEm),
        },
        data: { situacaoErp: 'erro', erroErp: dto.mensagem, updatedBy: autor },
      });
      if (count === 0) {
        throw new ConflictException(
          'O fornecedor mudou depois da leitura — leia a fila de novo.',
        );
      }
      return { id, situacaoErp: 'erro' as const };
    });
  }

  upsertLote(
    empresaId: string,
    apiKeyId: string,
    registros: IntegracaoFornecedorLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as IntegracaoFornecedorCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async update(
    empresaId: string,
    apiKeyId: string,
    chave: string,
    input: IntegracaoFornecedorUpdate,
  ): Promise<IntegracaoFornecedor> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.fornecedor.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) throw new NotFoundException('Fornecedor não encontrado');

      const atualizado = await tx.fornecedor.update({
        where: { id: existente.id },
        data: {
          ...(input.tipoPessoa !== undefined
            ? { tipoPessoa: input.tipoPessoa }
            : {}),
          ...(input.codigoErp !== undefined
            ? { codigoErp: input.codigoErp ?? null }
            : {}),
          ...(input.razaoSocial !== undefined
            ? { razaoSocial: input.razaoSocial }
            : {}),
          ...(input.nomeFantasia !== undefined
            ? { nomeFantasia: input.nomeFantasia }
            : {}),
          ...(input.cnpjCpf !== undefined ? { cnpjCpf: input.cnpjCpf } : {}),
          ...(input.inscricaoEstadual !== undefined
            ? { inscricaoEstadual: input.inscricaoEstadual }
            : {}),
          ...(input.inscricaoMunicipal !== undefined
            ? { inscricaoMunicipal: input.inscricaoMunicipal }
            : {}),
          ...(input.contato !== undefined ? { contato: input.contato } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.telefone !== undefined ? { telefone: input.telefone } : {}),
          ...(input.celular !== undefined ? { celular: input.celular } : {}),
          ...(input.endereco !== undefined ? { endereco: input.endereco } : {}),
          ...(input.complemento !== undefined
            ? { complemento: input.complemento }
            : {}),
          ...(input.bairro !== undefined ? { bairro: input.bairro } : {}),
          ...(input.municipio !== undefined
            ? { municipio: input.municipio }
            : {}),
          ...(input.uf !== undefined ? { uf: input.uf } : {}),
          ...(input.cep !== undefined ? { cep: input.cep } : {}),
          ...(input.observacao !== undefined
            ? { observacao: input.observacao }
            : {}),
          ...(input.ativo !== undefined ? { ativo: input.ativo } : {}),
          updatedBy: autor,
        },
      });
      return this.paraLeitura(atualizado);
    });
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.fornecedor.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) return;
      await tx.fornecedor.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }
}
