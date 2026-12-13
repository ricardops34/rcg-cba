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
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../../common/pagination/paginate';
import type {
  IntegracaoNfeXml,
  IntegracaoNfeXmlResultado,
  IntegracaoNfeXmlStatus,
  IntegracaoNotaSaida,
  IntegracaoNotaSaidaCreate,
  IntegracaoNotaSaidaItem,
  IntegracaoNotaSaidaQuery,
  IntegracaoNotaSaidaUpdate,
  IntegracaoNotaSaidaLoteItem,
  IntegracaoLoteResultado,
} from '@plataforma/contracts';
import { autorIntegracao } from '../common/autor-integracao';
import { dadosDuplicata } from '../common/duplicata';
import {
  camposDaDecisao,
  decidirUpsert,
  type DecisaoUpsert,
} from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';
import { criarFilhos, sincronizarFilhos } from '../common/sincronizar-filhos';
import { resolverRegraDesconto } from '../common/resolver-regra-desconto';
import { resolverVendedor } from '../common/resolver-vendedor';
import { resolverCliente } from '../common/resolver-cliente';
import {
  CFOPS_REMESSA_COMODATO,
  itemEhComodato,
  recalcularComodatoDaNota,
} from '../common/comodato';
import {
  extrairNfe,
  NFE_XML_MAX_BYTES,
  NfeXmlInvalidoError,
} from '../../notas-saida/nfe-xml';

const INCLUDE = {
  cliente: { select: { chave: true } },
  fornecedor: { select: { chave: true } },
  vendedor: { select: { chave: true } },
  condicaoPagamento: { select: { chave: true } },
  itens: {
    include: {
      produto: { select: { chave: true } },
      regraDesconto: { select: { chave: true } },
    },
  },
} satisfies Prisma.NotaSaidaInclude;
type NotaComRelacoes = Prisma.NotaSaidaGetPayload<{ include: typeof INCLUDE }>;

/**
 * Tipos de nota de saída (F2_TIPO) cujo participante é fornecedor, não
 * cliente. Ver `resolverRefs`.
 */
const TIPOS_DE_FORNECEDOR = ['D'];

/**
 * Fornecedor pela chave do ERP (A2_FILIAL-A2_COD-A2_LOJA), com a mesma
 * tolerância de `resolverCliente` à filial vazia ("  -000072-04"). Ausente ou
 * desconhecido volta `null` — ver `resolverRefs`.
 */
async function resolverFornecedorOuNulo(
  tx: TenantTx,
  empresaId: string,
  fornecedorChave: string | null | undefined,
): Promise<string | null> {
  if (!fornecedorChave) return null;
  const trimmed = fornecedorChave.trim();
  const codigoLimpo = trimmed.replace(/^-+/, '').trim();
  if (!codigoLimpo) return null;

  const fornecedor = await tx.fornecedor.findFirst({
    where: {
      empresaId,
      deletedAt: null,
      OR: [
        { chave: fornecedorChave },
        { chave: trimmed },
        { chave: { endsWith: `-${codigoLimpo}` } },
      ],
    },
    select: { id: true },
  });
  return fornecedor?.id ?? null;
}

@Injectable()
export class IntegracaoNotasSaidaService {
  constructor(private readonly prisma: PrismaService) {}

  private paraLeitura(row: NotaComRelacoes): IntegracaoNotaSaida {
    return {
      id: row.id,
      chave: row.chave ?? '',
      codigoErp: row.codigoErp,
      clienteChave: row.cliente?.chave ?? null,
      fornecedorChave: row.fornecedor?.chave ?? null,
      vendedorChave: row.vendedor?.chave ?? null,
      condicaoChave: row.condicaoPagamento?.chave ?? null,
      numero: row.numero,
      serie: row.serie,
      especieFiscal: row.especieFiscal,
      tipo: row.tipo,
      dtEmissao: row.dtEmissao,
      vlrBruto: row.vlrBruto,
      vlrMercadoria: row.vlrMercadoria,
      vlrItens: row.vlrItens,
      vlrDesconto: row.vlrDesconto,
      vlrIcms: row.vlrIcms,
      vlrIpi: row.vlrIpi,
      vlrFrete: row.vlrFrete,
      vlrDevolucao: row.vlrDevolucao,
      chaveNfe: row.chaveNfe,
      dtNfe: row.dtNfe,
      mensagem: row.mensagem,
      duplicata: row.duplicata,
      comodato: row.comodato,
      ativo: row.ativo,
      itens: row.itens.map((item) => ({
        delete: false,
        chave: item.chave ?? '',
        produtoChave: item.produto?.chave ?? null,
        item: item.item,
        cfop: item.cfop,
        tipo: item.tipo,
        quantidade: item.quantidade,
        vlrUnitario: item.vlrUnitario,
        vlrTabela: item.vlrTabela,
        percDesconto: item.percDesconto,
        vlrDesconto: item.vlrDesconto,
        vlrTotal: item.vlrTotal,
        quantidadeDev: item.quantidadeDev,
        vlrDev: item.vlrDev,
        peso: item.peso,
        comodato: item.comodato,
        percComissao: item.percComissao,
        regraDescontoChave: item.regraDesconto?.chave ?? null,
        ativo: item.ativo,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  findAll(empresaId: string, query: IntegracaoNotaSaidaQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        // O filtro olha `xmlRecebidoEm`, e não a existência da linha em
        // `nota_saida_xml`: é uma coluna da própria tabela, então a varredura
        // de "o que falta enviar" não vira um join na tabela dos XMLs.
        ...(query.semXml === true ? { xmlRecebidoEm: null } : {}),
        ...(query.semXml === false ? { xmlRecebidoEm: { not: null } } : {}),
        ...(query.search
          ? { numero: { contains: query.search, mode: 'insensitive' as const } }
          : {}),
      };
      const [data, total] = await Promise.all([
        tx.notaSaida.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { chave: 'asc' },
        }),
        tx.notaSaida.count({ where }),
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
  ): Promise<IntegracaoNotaSaida> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.notaSaida.findFirst({
        where: { empresaId, chave, deletedAt: null },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException('Nota de saída não encontrada');
      return this.paraLeitura(row);
    });
  }

  private async montarItens(
    tx: TenantTx,
    empresaId: string,
    itens: IntegracaoNotaSaidaItem[],
    clienteId: string | null,
    vendedorId: string | null,
    dtEmissao: Date | null,
  ) {
    return Promise.all(
      itens.map(async (item) => {
        let produtoId: string | null = null;
        if (item.produtoChave) {
          const produto = await tx.produto.findFirst({
            where: {
              empresaId,
              chave: item.produtoChave,
              deletedAt: null,
            },
            select: { id: true },
          });
          if (!produto) {
            throw new NotFoundException(
              `itens[].produtoChave '${item.produtoChave}' não encontrado`,
            );
          }
          produtoId = produto.id;
        }
        return {
          delete: item.delete,
          empresaId,
          chave: item.chave,
          clienteId,
          vendedorId,
          produtoId,
          item: item.item ?? null,
          dtEmissao,
          ano: dtEmissao?.getUTCFullYear() ?? null,
          mes: dtEmissao ? dtEmissao.getUTCMonth() + 1 : null,
          cfop: item.cfop ?? null,
          tipo: item.tipo ?? null,
          quantidade: item.quantidade,
          vlrUnitario: item.vlrUnitario,
          vlrTabela: item.vlrTabela ?? null,
          percDesconto: item.percDesconto ?? null,
          vlrDesconto: item.vlrDesconto,
          vlrTotal: item.vlrTotal,
          quantidadeDev: item.quantidadeDev ?? null,
          vlrDev: item.vlrDev ?? null,
          peso: item.peso ?? null,
          comodato: itemEhComodato(
            item.cfop,
            CFOPS_REMESSA_COMODATO,
            item.comodato,
          ),
          percComissao: item.percComissao ?? null,
          regraDescontoId:
            (await resolverRegraDesconto(
              tx,
              empresaId,
              item.regraDescontoChave,
            )) ?? null,
          ativo: item.ativo,
        };
      }),
    );
  }

  /**
   * `tipo` decide quem é o participante, e só a chave dele é lida. Na
   * devolução de compra ('D') o F2_CLIENTE do ERP é um **fornecedor** (SA2):
   * procurá-lo entre os clientes dava 404 — e o ERP para o lote no primeiro
   * erro — ou, pior, ligava a nota ao cliente que por acaso tivesse o mesmo
   * código e loja.
   *
   * Fornecedor não encontrado grava `null` em vez de 404: a devolução de compra
   * não entra em venda nenhuma, e travar o lote por ela seria desproporcional.
   * Também é o que acontece com as mensagens gravadas na fila antes de o ERP
   * mandar `fornecedorChave` — elas passam, sem fornecedor.
   */
  private async resolverRefs(
    tx: TenantTx,
    empresaId: string,
    clienteChave: string | null | undefined,
    fornecedorChave: string | null | undefined,
    vendedorChave: string | null | undefined,
    condicaoChave: string | null | undefined,
    tipo: string | null | undefined,
  ) {
    const ehDeFornecedor = TIPOS_DE_FORNECEDOR.includes(tipo?.trim() ?? '');
    const clienteId = ehDeFornecedor
      ? null
      : await resolverCliente(tx, empresaId, clienteChave);
    const fornecedorId = ehDeFornecedor
      ? await resolverFornecedorOuNulo(tx, empresaId, fornecedorChave)
      : null;
    const vendedorId = await resolverVendedor(tx, empresaId, vendedorChave);
    const condicaoPagamentoId = condicaoChave
      ? (
          await tx.condicaoPagamento.findFirst({
            where: { empresaId, chave: condicaoChave, deletedAt: null },
            select: { id: true },
          })
        )?.id ?? null
      : null;
    if (condicaoChave && !condicaoPagamentoId) {
      throw new NotFoundException(
        `condicaoChave '${condicaoChave}' não encontrado`,
      );
    }
    return { clienteId, fornecedorId, vendedorId, condicaoPagamentoId };
  }

  async create(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoNotaSaidaCreate,
  ): Promise<IntegracaoNotaSaida> {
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
    input: IntegracaoNotaSaidaCreate,
  ): Promise<{ registro: IntegracaoNotaSaida; decisao: DecisaoUpsert }> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.notaSaida.findFirst({
        where: { empresaId, chave: input.chave },
      });
      const decisao = decidirUpsert(existente);

      const { clienteId, fornecedorId, vendedorId, condicaoPagamentoId } =
        await this.resolverRefs(
          tx,
          empresaId,
          input.clienteChave,
          input.fornecedorChave,
          input.vendedorChave,
          input.condicaoChave,
          input.tipo,
        );
      const dtEmissao = input.dtEmissao ?? null;
      const itensData = await this.montarItens(
        tx,
        empresaId,
        input.itens,
        clienteId,
        vendedorId,
        dtEmissao,
      );

      const dados = {
          chave: input.chave,
          codigoErp: input.codigoErp ?? null,
          clienteId,
          fornecedorId,
          vendedorId,
          condicaoPagamentoId,
          numero: input.numero,
          serie: input.serie ?? null,
          especieFiscal: input.especieFiscal ?? null,
          tipo: input.tipo ?? null,
          dtEmissao,
          ano: dtEmissao?.getUTCFullYear() ?? null,
          mes: dtEmissao ? dtEmissao.getUTCMonth() + 1 : null,
          vlrBruto: input.vlrBruto,
          vlrMercadoria: input.vlrMercadoria,
          vlrItens: input.vlrItens,
          vlrDesconto: input.vlrDesconto,
          vlrIcms: input.vlrIcms,
          vlrIpi: input.vlrIpi,
          vlrFrete: input.vlrFrete,
          vlrDevolucao: input.vlrDevolucao,
          chaveNfe: input.chaveNfe ?? null,
          dtNfe: input.dtNfe ?? null,
          mensagem: input.mensagem ?? null,
          ...dadosDuplicata(input.duplicata),
          comodato: input.comodato,
          ativo: input.ativo,
          updatedBy: autor,
      };

      if (decisao !== 'criar') {
        // O ERP manda a nota inteira: item que não veio mais não existe mais,
        // e o que veio é casado pela chave em vez de recriado.
        const atualizadoUpsert = await tx.notaSaida.update({
          where: { id: existente!.id },
          data: {
            ...dados,
            ...camposDaDecisao(decisao),
            itens: sincronizarFilhos(
              { campo: 'notaSaidaId', id: existente!.id },
              itensData,
            ),
          },
          include: INCLUDE,
        });
        return {
          registro: await this.comComodatoRecalculado(
            tx,
            atualizadoUpsert,
            input.comodato,
          ),
          decisao,
        };
      }

      const criada = await tx.notaSaida.create({
        data: {
          ...dados,
          empresaId,
          createdBy: autor,
          itens: { create: criarFilhos(itensData) },
        },
        include: INCLUDE,
      });
      return {
        registro: await this.comComodatoRecalculado(tx, criada, input.comodato),
        decisao,
      };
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
    registros: IntegracaoNotaSaidaLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as IntegracaoNotaSaidaCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async update(
    empresaId: string,
    apiKeyId: string,
    chave: string,
    input: IntegracaoNotaSaidaUpdate,
  ): Promise<IntegracaoNotaSaida> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.notaSaida.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente)
        throw new NotFoundException('Nota de saída não encontrada');

      const tipoFinal = input.tipo !== undefined ? input.tipo : existente.tipo;
      const ehDeFornecedor = TIPOS_DE_FORNECEDOR.includes(
        tipoFinal?.trim() ?? '',
      );
      const { clienteId, fornecedorId, vendedorId, condicaoPagamentoId } =
        await this.resolverRefs(
          tx,
          empresaId,
          input.clienteChave,
          input.fornecedorChave,
          input.vendedorChave,
          input.condicaoChave,
          tipoFinal,
        );
      const dtEmissao =
        input.dtEmissao !== undefined ? input.dtEmissao : undefined;

      let itensUpdate: Record<string, unknown> = {};
      if (input.itens) {
        const clienteIdFinal =
          input.clienteChave !== undefined || ehDeFornecedor
            ? clienteId
            : existente.clienteId;
        const vendedorIdFinal =
          input.vendedorChave !== undefined
            ? vendedorId
            : existente.vendedorId;
        const dtEmissaoFinal =
          dtEmissao !== undefined ? dtEmissao : existente.dtEmissao;
        const itensData = await this.montarItens(
          tx,
          empresaId,
          input.itens,
          clienteIdFinal,
          vendedorIdFinal,
          dtEmissaoFinal,
        );
        itensUpdate = { itens: sincronizarFilhos(
          { campo: 'notaSaidaId', id: existente.id },
          itensData,
        ) };
      }

      const atualizada = await tx.notaSaida.update({
        where: { id: existente.id },
        data: {
          // Nota de fornecedor nunca fica com cliente, e nota de cliente nunca
          // fica com fornecedor — mesmo que o PATCH só tenha mudado o tipo.
          ...(input.clienteChave !== undefined || ehDeFornecedor
            ? { clienteId }
            : {}),
          ...(input.fornecedorChave !== undefined || !ehDeFornecedor
            ? { fornecedorId }
            : {}),
          ...(input.vendedorChave !== undefined ? { vendedorId } : {}),
          ...(input.condicaoChave !== undefined
            ? { condicaoPagamentoId }
            : {}),
          ...(input.numero !== undefined ? { numero: input.numero } : {}),
          ...(input.serie !== undefined ? { serie: input.serie } : {}),
          ...(input.especieFiscal !== undefined
            ? { especieFiscal: input.especieFiscal }
            : {}),
          ...(input.tipo !== undefined ? { tipo: input.tipo } : {}),
          ...(dtEmissao !== undefined
            ? {
                dtEmissao,
                ano: dtEmissao?.getUTCFullYear() ?? null,
                mes: dtEmissao ? dtEmissao.getUTCMonth() + 1 : null,
              }
            : {}),
          ...(input.vlrBruto !== undefined ? { vlrBruto: input.vlrBruto } : {}),
          ...(input.vlrMercadoria !== undefined
            ? { vlrMercadoria: input.vlrMercadoria }
            : {}),
          ...(input.vlrItens !== undefined ? { vlrItens: input.vlrItens } : {}),
          ...(input.vlrDesconto !== undefined
            ? { vlrDesconto: input.vlrDesconto }
            : {}),
          ...(input.vlrIcms !== undefined ? { vlrIcms: input.vlrIcms } : {}),
          ...(input.vlrIpi !== undefined ? { vlrIpi: input.vlrIpi } : {}),
          ...(input.vlrFrete !== undefined ? { vlrFrete: input.vlrFrete } : {}),
          ...(input.vlrDevolucao !== undefined
            ? { vlrDevolucao: input.vlrDevolucao }
            : {}),
          ...(input.chaveNfe !== undefined ? { chaveNfe: input.chaveNfe } : {}),
          ...(input.dtNfe !== undefined ? { dtNfe: input.dtNfe } : {}),
          ...(input.mensagem !== undefined ? { mensagem: input.mensagem } : {}),
          ...dadosDuplicata(input.duplicata),
          ...(input.comodato !== undefined ? { comodato: input.comodato } : {}),
          ...(input.ativo !== undefined ? { ativo: input.ativo } : {}),
          updatedBy: autor,
          ...itensUpdate,
        },
        include: INCLUDE,
      });
      // Os itens carregam cópia do cliente, vendedor e emissão do cabeçalho — é
      // por elas que Dashboard, Objetivos e Consultas somam a venda. PATCH só do
      // cabeçalho deixava os itens com o vendedor ou o mês antigos, e a venda
      // seguia contando para quem já não era o dono dela.
      if (
        !input.itens &&
        (input.clienteChave !== undefined ||
          input.vendedorChave !== undefined ||
          input.tipo !== undefined ||
          dtEmissao !== undefined)
      ) {
        await tx.notaSaidaItem.updateMany({
          where: { notaSaidaId: existente.id },
          data: {
            clienteId: atualizada.clienteId,
            vendedorId: atualizada.vendedorId,
            dtEmissao: atualizada.dtEmissao,
            ano: atualizada.ano,
            mes: atualizada.mes,
          },
        });
      }
      // Sem itens nem `comodato` no PATCH, nada do que decide o cabeçalho
      // mudou.
      if (input.itens || input.comodato !== undefined) {
        return this.comComodatoRecalculado(tx, atualizada, input.comodato);
      }
      return this.paraLeitura(atualizada);
    });
  }

  /**
   * Marca o cabeçalho como comodato pelos itens gravados (ver
   * `recalcularComodatoDaNota`) e relê a nota se a marcação mudou.
   */
  private async comComodatoRecalculado(
    tx: TenantTx,
    row: NotaComRelacoes,
    informado: boolean | undefined,
  ): Promise<IntegracaoNotaSaida> {
    const mudou = await recalcularComodatoDaNota(
      tx,
      'saida',
      row.id,
      informado ?? false,
    );
    if (!mudou) return this.paraLeitura(row);
    return this.paraLeitura(
      await tx.notaSaida.findUniqueOrThrow({
        where: { id: row.id },
        include: INCLUDE,
      }),
    );
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.notaSaida.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) return;
      await tx.notaSaida.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }

  /**
   * Recebe o XML autorizado da NF-e e o guarda para a 2ª via do DANFE
   * (ver `docs/planos/segunda-via-danfe-boleto.md`).
   *
   * O arquivo é lido **antes** de tocar o banco: XML que não é NF-e, ou sem
   * chave de 44 dígitos, é recusado na hora — guardar primeiro e descobrir na
   * hora da 2ª via jogaria o erro para o vendedor, na frente do cliente.
   *
   * A chave também é conferida contra a que a nota já tem. Divergência aqui
   * quase sempre é a chave de integração trocada no ERP, e aceitar significaria
   * pendurar o XML de uma nota em outra — o cliente receberia a nota de
   * outra pessoa.
   */
  async salvarXml(
    empresaId: string,
    apiKeyId: string,
    chave: string,
    input: IntegracaoNfeXml,
  ): Promise<IntegracaoNfeXmlResultado> {
    const autor = autorIntegracao(apiKeyId);

    const conteudo =
      input.xml ?? Buffer.from(input.xmlBase64 ?? '', 'base64').toString('utf8');
    const tamanho = Buffer.byteLength(conteudo, 'utf8');
    if (tamanho > NFE_XML_MAX_BYTES) {
      throw new ConflictException(
        `XML acima do limite de ${Math.round(NFE_XML_MAX_BYTES / 1024 / 1024)} MB`,
      );
    }

    let dados;
    try {
      dados = extrairNfe(conteudo);
    } catch (erro) {
      throw new ConflictException(
        erro instanceof NfeXmlInvalidoError
          ? erro.message
          : 'Não foi possível ler o XML enviado',
      );
    }

    const nota = await this.prisma.withTenant(empresaId, (tx) =>
      tx.notaSaida.findFirst({
        where: { empresaId, chave, deletedAt: null },
        select: { id: true, chaveNfe: true },
      }),
    );
    if (!nota) throw new NotFoundException('Nota de saída não encontrada');

    const chaveAtual = (nota.chaveNfe ?? '').replace(/\D/g, '');
    if (chaveAtual && chaveAtual !== dados.chave) {
      throw new ConflictException(
        `A chave do XML (${dados.chave}) não confere com a da nota ${chave} (${chaveAtual})`,
      );
    }

    const situacao = dados.cancelada
      ? 'cancelada'
      : dados.protocolo
        ? 'autorizada'
        : 'sem_protocolo';
    const recebidoEm = new Date();

    // Numa transação só: o XML e os metadados da nota que dizem que ele
    // existe (`xmlRecebidoEm`, situação, protocolo) não podem divergir. Era
    // exatamente essa janela que a versão em disco deixava aberta.
    await this.prisma.withTenant(empresaId, async (tx) => {
      await tx.notaSaidaXml.upsert({
        where: { notaSaidaId: nota.id },
        // Reenvio substitui: a nota autorizada é uma só, e guardar versões
        // antigas de um documento fiscal corrigido só cria dúvida.
        update: {
          conteudo,
          tamanhoBytes: tamanho,
          recebidoEm,
          recebidoPor: autor,
        },
        create: {
          empresaId,
          notaSaidaId: nota.id,
          conteudo,
          tamanhoBytes: tamanho,
          recebidoEm,
          recebidoPor: autor,
        },
      });

      await tx.notaSaida.update({
        where: { id: nota.id },
        data: {
          xmlRecebidoEm: recebidoEm,
          protocoloNfe: dados.protocolo,
          situacaoNfe: situacao,
          // A chave só é gravada quando faltava: nota importada do legado
          // costuma vir sem ela, e é o XML que a traz.
          ...(chaveAtual ? {} : { chaveNfe: dados.chave }),
          // Quem entrega sai do XML; a situação, o RastreioService preenche.
          modalidadeFrete: dados.transporte.modalidadeFrete,
          transportadoraNome: dados.transporte.transportador,
          transportadoraDocumento: dados.transporte.documentoTransportador,
          updatedBy: autor,
        },
      });
    });

    return {
      chave,
      chaveNfe: dados.chave,
      numero: dados.numero,
      serie: dados.serie,
      protocolo: dados.protocolo,
      situacao,
      recebidoEm: recebidoEm.toISOString(),
    };
  }

  /**
   * O que a plataforma tem do XML desta nota.
   *
   * É como o ERP confere se a entrega chegou — inclusive depois de uma carga
   * que falhou no meio. `comConteudo` devolve o arquivo; sem ele, só os
   * metadados, porque numa varredura de milhares de notas o conteúdo seria o
   * maior tráfego da integração sem que ninguém precise dele.
   */
  async statusXml(
    empresaId: string,
    chave: string,
    comConteudo = false,
  ): Promise<IntegracaoNfeXmlStatus> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const nota = await tx.notaSaida.findFirst({
        where: { empresaId, chave, deletedAt: null },
        select: {
          id: true,
          chaveNfe: true,
          protocoloNfe: true,
          situacaoNfe: true,
          xmlRecebidoEm: true,
        },
      });
      if (!nota) throw new NotFoundException('Nota de saída não encontrada');

      const xml = await tx.notaSaidaXml.findUnique({
        where: { notaSaidaId: nota.id },
        select: {
          tamanhoBytes: true,
          recebidoEm: true,
          ...(comConteudo ? { conteudo: true } : {}),
        },
      });

      return {
        chave,
        temXml: !!xml,
        chaveNfe: nota.chaveNfe,
        protocolo: nota.protocoloNfe,
        situacao: nota.situacaoNfe,
        recebidoEm: (xml?.recebidoEm ?? nota.xmlRecebidoEm)?.toISOString() ?? null,
        tamanhoBytes: xml?.tamanhoBytes ?? null,
        ...(comConteudo
          ? { conteudo: (xml as { conteudo?: string } | null)?.conteudo ?? null }
          : {}),
      };
    });
  }

  /**
   * Remove o XML de uma nota.
   *
   * Existe para o caso real: o ERP mandou o arquivo na chave de integração errada e
   * a nota ficou com o XML de outra. Sem isto, o único jeito de corrigir seria
   * no banco, à mão.
   *
   * Os metadados da nota voltam a zero junto — deixar `situacaoNfe` preenchida
   * sem XML faria a tela oferecer uma 2ª via que não existe.
   */
  async removerXml(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const nota = await tx.notaSaida.findFirst({
        where: { empresaId, chave, deletedAt: null },
        select: { id: true },
      });
      if (!nota) throw new NotFoundException('Nota de saída não encontrada');

      const removidos = await tx.notaSaidaXml.deleteMany({
        where: { notaSaidaId: nota.id },
      });
      if (removidos.count === 0) {
        throw new NotFoundException('Esta nota não tem XML na plataforma');
      }

      await tx.notaSaida.update({
        where: { id: nota.id },
        data: {
          xmlRecebidoEm: null,
          protocoloNfe: null,
          situacaoNfe: null,
          updatedBy: autor,
        },
      });
    });
  }
}
