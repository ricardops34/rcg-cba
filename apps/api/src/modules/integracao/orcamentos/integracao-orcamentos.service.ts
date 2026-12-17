import { ajustarValidadeOrcamento } from '../../orcamentos/validade-orcamento';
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
  IntegracaoOrcamento,
  IntegracaoOrcamentoCreate,
  IntegracaoOrcamentoErro,
  IntegracaoOrcamentoItem,
  IntegracaoOrcamentoQuery,
  IntegracaoOrcamentoUpdate,
  IntegracaoOrcamentoVincular,
  PaginationQuery,
  IntegracaoOrcamentoLoteItem,
  IntegracaoLoteResultado,
} from '@plataforma/contracts';
import { numeroOrcamento, tratarErroErp } from '@plataforma/contracts';
import { calcularItensOrcamento } from '../../orcamentos/calcular-itens-orcamento';
import { criarAtividadeRetorno } from '../../orcamentos/criar-atividade-retorno';
import { proximoNumeroOrcamento } from '../../orcamentos/proximo-numero-orcamento';
import { anotarErp } from '../../orcamentos/historico-erp';
import {
  marcarNotificacoesDaOrigem,
  registrarNotificacao,
  usuarioDoVendedor,
} from '../../notificacoes/registrar-notificacao';
import { autorIntegracao } from '../common/autor-integracao';
import {
  camposDaDecisao,
  decidirUpsert,
  type DecisaoUpsert,
} from '../common/decidir-upsert';
import { processarLote } from '../common/processar-lote';
import { resolverVendedor } from '../common/resolver-vendedor';
import { resolverCliente } from '../common/resolver-cliente';
import { criarFilhos, sincronizarFilhos } from '../common/sincronizar-filhos';
import { ParametrosService } from '../../parametros/parametros.service';
import { resolverRegraDesconto } from '../common/resolver-regra-desconto';
import { HORARIO_TIMEZONE } from '../../../common/horario/horario-trabalho';

const INCLUDE = {
  cliente: { select: { chave: true } },
  vendedor: { select: { chave: true } },
  condicaoPagamento: { select: { chave: true } },
  itens: {
    include: {
      produto: { select: { chave: true } },
      regraDesconto: { select: { chave: true } },
    },
  },
} satisfies Prisma.OrcamentoInclude;
type OrcamentoComRelacoes = Prisma.OrcamentoGetPayload<{
  include: typeof INCLUDE;
}>;

/**
 * "dd/mm/aaaa hh:mm" no fuso da plataforma. O ERP grava o texto como está:
 * converter de UTC no AdvPL é frágil, então a hora já sai local daqui.
 */
function dataHoraLocal(data: Date): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: HORARIO_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(data)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

@Injectable()
export class IntegracaoOrcamentosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * `paraLeitura` de várias linhas, com o nome de quem autorizou o desconto
   * buscado de uma vez (o orçamento guarda só o id do usuário).
   */
  private async ler(
    tx: TenantTx,
    rows: OrcamentoComRelacoes[],
  ): Promise<IntegracaoOrcamento[]> {
    const ids = [
      ...new Set(
        rows
          .filter((r) => r.descontoAutorizadoEm)
          .flatMap((r) => [r.descontoAutorizadoPor, r.descontoSolicitadoPor])
          .filter((id): id is string => !!id),
      ),
    ];
    const usuarios = ids.length
      ? await tx.usuario.findMany({
          where: { id: { in: ids } },
          select: { id: true, nome: true },
        })
      : [];
    const nomes = new Map(usuarios.map((u) => [u.id, u.nome]));
    // Vendedor de quem incluiu (C5_XVDMAX): o orçamento guarda só o id.
    const idsInclusao = [
      ...new Set(
        rows
          .map((r) => r.vendedorInclusaoId)
          .filter((id): id is string => !!id),
      ),
    ];
    const vendedoresInclusao = idsInclusao.length
      ? await tx.vendedor.findMany({
          where: { id: { in: idsInclusao } },
          select: { id: true, chave: true },
        })
      : [];
    const chavesInclusao = new Map(
      vendedoresInclusao.map((v) => [v.id, v.chave]),
    );
    return rows.map((r) => this.paraLeitura(r, nomes, chavesInclusao));
  }

  private paraLeitura(
    row: OrcamentoComRelacoes,
    nomes: Map<string, string>,
    chavesInclusao: Map<string, string | null> = new Map(),
  ): IntegracaoOrcamento {
    // Autorização de desconto vigente: vai para o pedido no ERP (C5_XOBSVEN,
    // decisão do usuário 2026-11-10 — quem, quando e por quê). Só a vigente:
    // mexer nos itens derruba a liberação, e a de uma liberação que caiu não
    // descreve este pedido.
    const autorizadoEm = row.descontoAutorizadoEm;
    return {
      id: row.id,
      chave: row.chave ?? '',
      codigoErp: row.codigoErp,
      clienteChave: row.cliente?.chave ?? '',
      vendedorChave: row.vendedor.chave ?? '',
      condicaoPagamentoChave: row.condicaoPagamento?.chave ?? null,
      titulo: row.titulo,
      status: row.status,
      dataValidade: row.dataValidade,
      dataRetorno: row.dataRetorno,
      observacao: row.observacao,
      pedidoCompraCliente: row.pedidoCompraCliente,
      // Vendedor sem chave (cadastrado só na plataforma) não tem código no ERP.
      vendedorInclusaoChave: row.vendedorInclusaoId
        ? (chavesInclusao.get(row.vendedorInclusaoId) ?? null)
        : null,
      // O pedido do vendedor sobrevive à autorização (só a recusa o apaga);
      // nulo quando o superior liberou sem pedido.
      descontoSolicitadoPor:
        autorizadoEm && row.descontoSolicitadoPor
          ? (nomes.get(row.descontoSolicitadoPor) ?? null)
          : null,
      descontoSolicitacaoMotivo: autorizadoEm
        ? row.descontoSolicitacaoMotivo
        : null,
      descontoAutorizadoPor:
        autorizadoEm && row.descontoAutorizadoPor
          ? (nomes.get(row.descontoAutorizadoPor) ?? null)
          : null,
      descontoAutorizadoEm: autorizadoEm ? dataHoraLocal(autorizadoEm) : null,
      descontoJustificativa: autorizadoEm ? row.descontoJustificativa : null,
      ativo: row.ativo,
      itens: row.itens.map((item) => ({
        id: item.id,
        delete: false,
        chave: item.chave ?? '',
        produtoChave: item.produto?.chave ?? '',
        quantidade: item.quantidade,
        vlrUnitario: item.vlrUnitario,
        percComissao: item.percComissao,
        regraDescontoChave: item.regraDesconto?.chave ?? null,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  }

  findAll(empresaId: string, query: IntegracaoOrcamentoQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        chave: { not: null },
        deletedAt: null,
        ...(query.ativo !== undefined ? { ativo: query.ativo } : {}),
        ...(query.status !== undefined ? { status: query.status } : {}),
      };
      const [data, total] = await Promise.all([
        tx.orcamento.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { chave: 'asc' },
        }),
        tx.orcamento.count({ where }),
      ]);
      return buildPaginatedResult(
        await this.ler(tx, data),
        total,
        query,
      );
    });
  }

  async findOne(
    empresaId: string,
    chave: string,
  ): Promise<IntegracaoOrcamento> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const row = await tx.orcamento.findFirst({
        where: { empresaId, chave, deletedAt: null },
        include: INCLUDE,
      });
      if (!row) throw new NotFoundException('Orçamento não encontrado');
      return (await this.ler(tx, [row]))[0];
    });
  }

  /**
   * Orçamentos aprovados criados na plataforma (sem chave ainda) —
   * prontos pro ERP importar. Depois de importar, o ERP chama vincular()
   * com o código gerado lá pra "reivindicar" o registro; a partir daí ele
   * passa a aparecer no findAll/findOne normais, como qualquer outro.
   */
  findAllPendentes(empresaId: string, query: PaginationQuery) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const where = {
        empresaId,
        chave: null,
        // Sem cliente cadastrado (orçamento avulso) o ERP não tem a quem
        // faturar: fica fora da fila.
        clienteId: { not: null },
        // Cliente cadastrado na plataforma (ex.: lead que virou cliente) só
        // tem chave depois que o ERP o importa e devolve o código: até lá o
        // orçamento espera, efetivado, fora da fila (decisão do usuário,
        // 21/11/2026: "só vai ser enviado após o envio e retorno do cliente").
        cliente: { chave: { not: null } },
        status: 'aprovado' as const,
        // Recusado pelo ERP sai da fila e fica como erro; o caminho é copiar
        // (decisão do usuário, 29/09/2026) ou reabrir, que limpa o erro e
        // devolve à fila quando efetivado de novo (2026-12-02). Sem isto o
        // ERP tentaria de novo a cada ciclo, com o mesmo erro.
        erroIntegracao: null,
        deletedAt: null,
      };
      const [data, total] = await Promise.all([
        tx.orcamento.findMany({
          where,
          include: INCLUDE,
          ...paginationToSkipTake(query),
          orderBy: { createdAt: 'asc' },
        }),
        tx.orcamento.count({ where }),
      ]);
      return buildPaginatedResult(
        await this.ler(tx, data),
        total,
        query,
      );
    });
  }

  /**
   * Vincula um orçamento aprovado (criado na plataforma) ao pedido que o ERP
   * gerou a partir dele. Pedido e itens vêm juntos: a chave do SC5 vai para o
   * orçamento, e a de cada SC6 para o item do orçamento de mesmo id. Só
   * funciona uma vez — já vinculado, ainda não aprovado, chave colidindo com
   * outro orçamento ou item que não é deste orçamento dão 409.
   */
  async vincular(
    empresaId: string,
    apiKeyId: string,
    id: string,
    dto: IntegracaoOrcamentoVincular,
  ): Promise<IntegracaoOrcamento> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.orcamento.findFirst({
        where: { id, empresaId, deletedAt: null },
        include: { itens: { select: { id: true } } },
      });
      if (!existente) throw new NotFoundException('Orçamento não encontrado');
      if (existente.chave != null) {
        throw new ConflictException('Orçamento já está vinculado a um pedido');
      }
      if (existente.status !== 'aprovado') {
        throw new ConflictException(
          'Só orçamentos aprovados podem ser vinculados',
        );
      }
      const duplicado = await tx.orcamento.findFirst({
        where: { empresaId, chave: dto.chave },
      });
      if (duplicado) {
        throw new ConflictException(
          `Já existe orçamento com a chave '${dto.chave}'`,
        );
      }
      const doOrcamento = new Set(existente.itens.map((item) => item.id));
      const alheio = dto.itens.find((item) => !doOrcamento.has(item.id));
      if (alheio) {
        throw new ConflictException(
          `Item '${alheio.id}' não pertence a este orçamento`,
        );
      }

      // A trava: só quem muda a linha de "sem chave" para "com chave" vincula.
      // As conferências acima leem e decidem sem lock; dois vínculos ao mesmo
      // tempo, com chaves diferentes, passavam os dois e o segundo vencia.
      const { count } = await tx.orcamento.updateMany({
        where: { id, empresaId, chave: null, status: 'aprovado', deletedAt: null },
        data: {
          chave: dto.chave,
          codigoErp: dto.codigoErp ?? null,
          // Uma recusa anterior do ERP deixa de valer: o pedido saiu.
          erroIntegracao: null,
          erroIntegracaoEm: null,
          historicoErp: anotarErp(
            existente.historicoErp,
            { evento: 'recebido', pedido: dto.codigoErp ?? null },
            new Date(),
          ),
          updatedBy: autor,
        },
      });
      if (count === 0) {
        throw new ConflictException('Orçamento já está vinculado a um pedido');
      }
      // O aviso de uma recusa anterior perdeu o sentido.
      await marcarNotificacoesDaOrigem(tx, {
        empresaId,
        tipos: ['orcamento_recusado_erp'],
        referenciaId: id,
      });
      for (const item of dto.itens) {
        await tx.orcamentoItem.update({
          where: { id: item.id },
          data: { chave: item.chave },
        });
      }
      const atualizado = await tx.orcamento.findUniqueOrThrow({
        where: { id },
        include: INCLUDE,
      });
      return (await this.ler(tx, [atualizado]))[0];
    });
  }

  /**
   * O ERP recusou gravar o pedido do orçamento pendente (MATA410). O orçamento
   * sai da fila de pendentes e fica como Erro de integração, com o motivo; o
   * caminho é copiar para um novo (decisão do usuário, 29/09/2026).
   */
  async registrarErro(
    empresaId: string,
    apiKeyId: string,
    id: string,
    dto: IntegracaoOrcamentoErro,
  ): Promise<IntegracaoOrcamento> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.orcamento.findFirst({
        where: { id, empresaId, deletedAt: null },
        select: { chave: true, status: true, historicoErp: true },
      });
      if (!existente) throw new NotFoundException('Orçamento não encontrado');
      if (existente.chave != null) {
        throw new ConflictException('Orçamento já está vinculado a um pedido');
      }
      if (existente.status !== 'aprovado') {
        throw new ConflictException('Só orçamentos aprovados vão ao ERP');
      }
      const agora = new Date();
      const atualizado = await tx.orcamento.update({
        where: { id },
        data: {
          erroIntegracao: dto.mensagem,
          erroIntegracaoEm: agora,
          historicoErp: anotarErp(
            existente.historicoErp,
            { evento: 'recusado', detalhe: dto.mensagem },
            agora,
          ),
          updatedBy: autor,
        },
        include: INCLUDE,
      });
      await this.avisarRecusa(tx, empresaId, atualizado, dto.mensagem);
      return (await this.ler(tx, [atualizado]))[0];
    });
  }

  /**
   * Sino do vendedor do orçamento e de quem o efetivou, se for outra pessoa
   * (decisão do usuário, 17/12/2026): sem isto, só o ícone na listagem dizia
   * que o pedido não saiu.
   */
  private async avisarRecusa(
    tx: TenantTx,
    empresaId: string,
    orcamento: {
      id: string;
      numero: number | null;
      codigoErp: string | null;
      vendedorId: string;
      decididoPorUsuarioId: string | null;
    },
    mensagem: string,
  ) {
    const destinatarios = new Set(
      [
        await usuarioDoVendedor(tx, empresaId, orcamento.vendedorId),
        orcamento.decididoPorUsuarioId,
      ].filter((u): u is string => !!u),
    );
    const { resumo, acao } = tratarErroErp(mensagem);
    const descricao = acao ? `${resumo}. ${acao}` : resumo;
    for (const usuarioId of destinatarios) {
      await registrarNotificacao(tx, {
        empresaId,
        usuarioId,
        tipo: 'orcamento_recusado_erp',
        titulo: `Pedido recusado pelo ERP — orçamento nº ${numeroOrcamento(orcamento)}`,
        descricao,
        rota: `/crm/orcamentos/${orcamento.id}`,
        referenciaId: orcamento.id,
      });
    }
  }

  private async resolverCliente(
    tx: TenantTx,
    empresaId: string,
    codigo: string,
  ) {
    const id = await resolverCliente(tx, empresaId, codigo);
    if (!id)
      throw new NotFoundException(`clienteChave '${codigo}' não encontrado`);
    return id;
  }

  private async resolverVendedor(
    tx: TenantTx,
    empresaId: string,
    codigo: string,
  ) {
    const id = await resolverVendedor(tx, empresaId, codigo);
    if (!id)
      throw new NotFoundException(`vendedorChave '${codigo}' não encontrado`);
    return id;
  }

  private async resolverCondicaoPagamento(
    tx: TenantTx,
    empresaId: string,
    codigo: string | null | undefined,
  ) {
    if (!codigo) return null;
    const condicao = await tx.condicaoPagamento.findFirst({
      where: { empresaId, chave: codigo, deletedAt: null },
      select: { id: true },
    });
    if (!condicao)
      throw new NotFoundException(
        `condicaoPagamentoChave '${codigo}' não encontrado`,
      );
    return condicao.id;
  }

  private async montarItens(
    tx: TenantTx,
    empresaId: string,
    clienteId: string | null,
    itens: IntegracaoOrcamentoItem[],
    vendedorId: string,
  ) {
    const itensExcluidos = itens.filter((item) => item.delete);
    const itensParaCalculo = await Promise.all(
      itens.filter((item) => !item.delete).map(async (item) => {
        const produto = await tx.produto.findFirst({
          where: { empresaId, chave: item.produtoChave, deletedAt: null },
          select: { id: true },
        });
        if (!produto)
          throw new NotFoundException(
            `itens[].produtoChave '${item.produtoChave}' não encontrado`,
          );
        return {
          chave: item.chave,
          produtoId: produto.id,
          quantidade: item.quantidade,
          vlrUnitario: item.vlrUnitario,
          percComissao: item.percComissao ?? null,
          regraDescontoId: await resolverRegraDesconto(
            tx,
            empresaId,
            item.regraDescontoChave,
          ),
        };
      }),
    );
    const calculados = await calcularItensOrcamento(
      tx,
      empresaId,
      clienteId,
      itensParaCalculo,
      vendedorId,
      await this.parametros.obterBoolean(
        empresaId,
        'DESCONTO_ACIMA_LIMITE_BLOQUEIA',
        false,
      ),
    );
    return {
      ...calculados,
      data: [
        ...calculados.data,
        ...itensExcluidos.map((item) => ({
          empresaId,
          chave: item.chave,
          delete: true,
        })),
      ],
    };
  }

  async create(
    empresaId: string,
    apiKeyId: string,
    input: IntegracaoOrcamentoCreate,
  ): Promise<IntegracaoOrcamento> {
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
    input: IntegracaoOrcamentoCreate,
  ): Promise<{ registro: IntegracaoOrcamento; decisao: DecisaoUpsert }> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.orcamento.findFirst({
        where: { empresaId, chave: input.chave },
      });
      const decisao = decidirUpsert(existente);
      this.garantirNaoEhDaPlataforma(existente);

      const clienteId = await this.resolverCliente(
        tx,
        empresaId,
        input.clienteChave,
      );
      const vendedorId = await this.resolverVendedor(
        tx,
        empresaId,
        input.vendedorChave,
      );
      const condicaoPagamentoId = await this.resolverCondicaoPagamento(
        tx,
        empresaId,
        input.condicaoPagamentoChave,
      );
      const { data: itensData, vlrTotal } = await this.montarItens(
        tx,
        empresaId,
        clienteId,
        input.itens,
        vendedorId,
      );

      const dados = {
        chave: input.chave,
        codigoErp: input.codigoErp ?? null,
        clienteId,
        vendedorId,
        condicaoPagamentoId,
        titulo: input.titulo,
        status: input.status,
        dataValidade: await ajustarValidadeOrcamento(tx, empresaId, input.dataValidade ?? null),
        dataRetorno: input.dataRetorno ?? null,
        observacao: input.observacao ?? null,
        vlrTotal,
        ativo: input.ativo,
        updatedBy: autor,
      };

      // No upsert o orçamento **mantém o número que já tinha**: numerar de
      // novo criaria uma segunda proposta com o mesma chave do ponto de
      // vista do ERP, e o cliente já viu o número antigo.
      const criado = decisao !== 'criar'
        ? await (async () => {
            return tx.orcamento.update({
              where: { id: existente!.id },
              data: {
                ...dados,
                ...camposDaDecisao(decisao),
                itens: sincronizarFilhos(
              { campo: 'orcamentoId', id: existente!.id },
              itensData,
            ),
              } as never,
              include: INCLUDE,
            });
          })()
        : await tx.orcamento.create({
            data: {
              ...dados,
              empresaId,
              numero: await proximoNumeroOrcamento(tx, empresaId),
              // O que nasce por esta rota é do ERP: sem isto entrava com a
              // origem padrão (`vendedor`) e parecia ter sido feito na tela.
              origem: 'erp',
              createdBy: autor,
              itens: { create: criarFilhos(itensData) },
            } as never,
            include: INCLUDE,
          });

      if (input.dataRetorno) {
        await criarAtividadeRetorno(tx, empresaId, autor, {
          orcamentoId: criado.id,
          titulo: input.titulo,
          clienteId,
          vendedorId,
          oportunidadeId: null,
          dataRetorno: input.dataRetorno,
        });
      }

      return { registro: (await this.ler(tx, [criado]))[0], decisao };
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
    registros: IntegracaoOrcamentoLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.remove(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { decisao } = await this.upsert(
        empresaId,
        apiKeyId,
        item as IntegracaoOrcamentoCreate,
      );
      return decisao === 'criar' ? 'criado' : 'atualizado';
    });
  }

  async update(
    empresaId: string,
    apiKeyId: string,
    chave: string,
    input: IntegracaoOrcamentoUpdate,
  ): Promise<IntegracaoOrcamento> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.orcamento.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) throw new NotFoundException('Orçamento não encontrado');
      if (existente.status === 'aprovado') {
        throw new ConflictException('Orçamento aprovado não pode ser alterado');
      }

      const clienteId =
        input.clienteChave !== undefined
          ? await this.resolverCliente(tx, empresaId, input.clienteChave)
          : undefined;
      const vendedorId =
        input.vendedorChave !== undefined
          ? await this.resolverVendedor(tx, empresaId, input.vendedorChave)
          : undefined;
      const condicaoPagamentoId =
        input.condicaoPagamentoChave !== undefined
          ? await this.resolverCondicaoPagamento(
              tx,
              empresaId,
              input.condicaoPagamentoChave,
            )
          : undefined;

      let itensUpdate: Record<string, unknown> = {};
      let vlrTotal: number | undefined;
      if (input.itens) {
        const clienteIdFinal = clienteId ?? existente.clienteId;
        const { data: itensData, vlrTotal: total } = await this.montarItens(
          tx,
          empresaId,
          clienteIdFinal,
          input.itens,
          vendedorId ?? existente.vendedorId,
        );
        itensUpdate = { itens: sincronizarFilhos(
          { campo: 'orcamentoId', id: existente.id },
          itensData,
        ) };
        vlrTotal = total;
      }

      const dataRetorno =
        input.dataRetorno !== undefined ? input.dataRetorno : undefined;

      const atualizado = await tx.orcamento.update({
        where: { id: existente.id },
        data: {
          ...(clienteId !== undefined ? { clienteId } : {}),
          ...(vendedorId !== undefined ? { vendedorId } : {}),
          ...(condicaoPagamentoId !== undefined ? { condicaoPagamentoId } : {}),
          ...(input.titulo !== undefined ? { titulo: input.titulo } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.dataValidade !== undefined
            ? { dataValidade: await ajustarValidadeOrcamento(tx, empresaId, input.dataValidade) }
            : {}),
          ...(dataRetorno !== undefined ? { dataRetorno } : {}),
          ...(input.observacao !== undefined
            ? { observacao: input.observacao }
            : {}),
          ...(vlrTotal !== undefined ? { vlrTotal } : {}),
          ...(input.ativo !== undefined ? { ativo: input.ativo } : {}),
          updatedBy: autor,
          ...itensUpdate,
        } as never,
        include: INCLUDE,
      });

      const dataRetornoMudou =
        dataRetorno !== undefined &&
        dataRetorno != null &&
        (!existente.dataRetorno ||
          dataRetorno.getTime() !== existente.dataRetorno.getTime());
      if (dataRetornoMudou) {
        await criarAtividadeRetorno(tx, empresaId, autor, {
          orcamentoId: existente.id,
          titulo: atualizado.titulo,
          clienteId: clienteId ?? existente.clienteId,
          vendedorId: vendedorId ?? existente.vendedorId,
          oportunidadeId: null,
          dataRetorno,
        });
      }

      return (await this.ler(tx, [atualizado]))[0];
    });
  }

  /**
   * Orçamento **aprovado na plataforma** é o que o ERP está transformando em
   * pedido: reescrevê-lo (itens, status, valores) ou excluí-lo por esta rota
   * desfaria o que o vendedor aprovou e o ERP já recebeu. O que o próprio ERP
   * criou segue livre — ali ele é a fonte.
   *
   * "Da plataforma" = criado por um usuário (`createdBy` é um id de usuário) e
   * sem `origem = erp`: os importados antes de a origem ser gravada ficaram com
   * a origem padrão, e bloquear só pela origem faria o ERP levar 409 ao reenviar
   * o próprio histórico.
   */
  private garantirNaoEhDaPlataforma(
    existente: {
      status: string;
      origem: string;
      createdBy: string | null;
      deletedAt: Date | null;
    } | null,
  ) {
    // Só é "da plataforma" o que foi criado por um usuário: `createdBy` vazio
    // é carga antiga (importação), que o ERP continua podendo reescrever.
    const criadoPorUsuario =
      !!existente?.createdBy && !existente.createdBy.startsWith('integracao:');
    if (
      existente &&
      !existente.deletedAt &&
      existente.status === 'aprovado' &&
      existente.origem !== 'erp' &&
      criadoPorUsuario
    ) {
      throw new ConflictException(
        'Orçamento aprovado na plataforma não pode ser alterado nem excluído pelo ERP',
      );
    }
  }

  async remove(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<void> {
    const autor = autorIntegracao(apiKeyId);
    await this.prisma.withTenant(empresaId, async (tx) => {
      const existente = await tx.orcamento.findFirst({
        where: { empresaId, chave, deletedAt: null },
      });
      if (!existente) return;
      this.garantirNaoEhDaPlataforma(existente);
      await tx.orcamento.update({
        where: { id: existente.id },
        data: { deletedAt: new Date(), deletedBy: autor, ativo: false },
      });
    });
  }
}
