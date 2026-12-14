import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PrismaService,
  type TenantTx,
} from '../../../common/prisma/prisma.service';
import type {
  IntegracaoLoteResultado,
  IntegracaoPedido,
  IntegracaoPedidoCreate,
  IntegracaoPedidoLoteItem,
} from '@plataforma/contracts';
import { anotarErp } from '../../orcamentos/historico-erp';
import { autorIntegracao } from '../common/autor-integracao';
import { processarLote } from '../common/processar-lote';
import { resolverCliente } from '../common/resolver-cliente';
import { resolverVendedor } from '../common/resolver-vendedor';
import { criarFilhos } from '../common/sincronizar-filhos';
import { pedidoTemQuebra } from './pedido-tem-quebra';

/** Campo ausente não apaga: a versão do ERP pode ainda não mandar. */
function transportadoraDoPedido(pedido: IntegracaoPedidoCreate) {
  if (pedido.transportadora === undefined) return {};
  return {
    transportadoraNome: pedido.transportadora?.nome ?? null,
    transportadoraDocumento: pedido.transportadora?.documento || null,
  };
}

/**
 * Situação do pedido de venda que o ERP gerou a partir de um orçamento
 * (docs/planos/2026-09-28-orcamento-situacao-erp.md).
 *
 * O pedido não vira registro próprio aqui: ele é o acompanhamento do
 * orçamento. A chave do pedido (C5_FILIAL-C5_NUM) é a mesma que o vínculo
 * (PATCH .../orcamentos/pendentes/{id}) gravou no orçamento, e é por ela que
 * o orçamento é encontrado.
 *
 * Pedido digitado direto no ERP não tem orçamento: entra como histórico, um
 * orçamento de origem `erp` que espelha o pedido
 * (docs/planos/2026-09-30-historico-pedidos-erp.md).
 */
/**
 * Situação do pedido e a data dela. O ERP manda o mesmo pedido várias vezes
 * (as janelas de coleta se sobrepõem): a data só anda quando a situação muda,
 * senão viraria a hora da última mensagem.
 */
function mudancaDeSituacao(
  atual: { situacaoErp: IntegracaoPedido['situacaoErp']; historicoErp: unknown },
  situacao: NonNullable<IntegracaoPedido['situacaoErp']>,
  pedido: string | null,
  em: Date,
) {
  if (atual.situacaoErp === situacao) return { situacaoErp: situacao };
  return {
    situacaoErp: situacao,
    situacaoErpEm: em,
    historicoErp: anotarErp(
      atual.historicoErp,
      { evento: 'situacao', situacao, pedido },
      em,
    ),
  };
}

@Injectable()
export class IntegracaoPedidosService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Aplica um lote. `excluido: true` é o pedido excluído no ERP e vira
   * Cancelado; os demais atualizam situação, quebra e notas. Pedido digitado
   * direto no ERP, que ainda não existia aqui, entra como histórico e conta como
   * **criado** — antes tudo contava como atualizado, e o relatório do lote não
   * mostrava quantos pedidos novos chegaram.
   */
  upsertLote(
    empresaId: string,
    apiKeyId: string,
    registros: IntegracaoPedidoLoteItem[],
  ): Promise<IntegracaoLoteResultado> {
    return processarLote(registros, async (item) => {
      if (item.excluido) {
        await this.cancelar(empresaId, apiKeyId, item.chave);
        return 'excluido';
      }
      const { criado } = await this.aplicar(
        empresaId,
        apiKeyId,
        item as IntegracaoPedidoCreate,
      );
      return criado ? 'criado' : 'atualizado';
    });
  }

  /**
   * Pedido excluído no ERP. O orçamento que nasceu na plataforma fica
   * Cancelado e pode ser copiado (decisão de 29/09/2026). O histórico vindo
   * do ERP some da plataforma (exclusão lógica): é espelho do pedido, e na
   * plataforma ele não se exclui — só pelo ERP (decisão de 01/10/2026).
   */
  async cancelar(
    empresaId: string,
    apiKeyId: string,
    chave: string,
  ): Promise<IntegracaoPedido> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const orcamento = await this.orcamentoDoPedido(tx, empresaId, chave);
      // Exclusão repetida (o ERP reenviou a mensagem): o histórico já saiu.
      if (orcamento.deletedAt) return this.paraLeitura(chave, orcamento);
      const agora = new Date();
      const atualizado = await tx.orcamento.update({
        where: { id: orcamento.id },
        data: {
          ...mudancaDeSituacao(orcamento, 'cancelado', null, agora),
          updatedBy: autor,
          ...(orcamento.origem === 'erp'
            ? { deletedAt: agora, deletedBy: autor, ativo: false }
            : {}),
        },
      });
      return this.paraLeitura(chave, atualizado);
    });
  }

  /**
   * Situação, quebra e notas do pedido gravados no orçamento que o gerou. O
   * pedido sem orçamento (digitado no ERP) cria ou atualiza o histórico.
   */
  async atualizar(
    empresaId: string,
    apiKeyId: string,
    pedido: IntegracaoPedidoCreate,
  ): Promise<IntegracaoPedido> {
    return (await this.aplicar(empresaId, apiKeyId, pedido)).registro;
  }

  /** O mesmo que `atualizar`, dizendo também se o pedido entrou como registro novo. */
  private async aplicar(
    empresaId: string,
    apiKeyId: string,
    pedido: IntegracaoPedidoCreate,
  ): Promise<{ registro: IntegracaoPedido; criado: boolean }> {
    const autor = autorIntegracao(apiKeyId);
    return this.prisma.withTenant(empresaId, async (tx) => {
      // Sem filtrar os excluídos: a chave é única mesmo entre eles, e criar
      // de novo colidiria. Histórico excluído que o ERP manda outra vez volta
      // (gravarHistorico reativa); orçamento da plataforma excluído, não.
      let orcamento: {
        id: string;
        origem: string;
        deletedAt: Date | null;
        situacaoErp: IntegracaoPedido['situacaoErp'];
        historicoErp: unknown;
      } | null = await tx.orcamento.findFirst({
        where: { empresaId, chave: pedido.chave },
        select: {
          id: true,
          origem: true,
          deletedAt: true,
          situacaoErp: true,
          historicoErp: true,
        },
      });
      // Pedido da plataforma sem a chave vinculada: acha o orçamento pelo id que
      // o ERP gravou no pedido e liga os dois aqui. Nunca vira histórico novo —
      // o orçamento aprovado é que recebe a atualização.
      if (!orcamento && (pedido.orcamentoId || pedido.origemPlataforma)) {
        orcamento = await this.vincularPeloId(tx, empresaId, autor, pedido);
      }
      if (orcamento?.deletedAt && orcamento.origem !== 'erp') {
        throw new NotFoundException(
          `Nenhum orçamento vinculado ao pedido '${pedido.chave}'`,
        );
      }
      if (!orcamento || orcamento.origem === 'erp') {
        const registro = await this.gravarHistorico(
          tx,
          empresaId,
          autor,
          pedido,
          orcamento?.id,
        );
        return { registro, criado: !orcamento };
      }
      const itensOrcamento = await tx.orcamentoItem.findMany({
        where: { orcamentoId: orcamento.id },
        select: { chave: true, quantidade: true, vlrUnitario: true },
      });

      const atualizado = await tx.orcamento.update({
        where: { id: orcamento.id },
        data: {
          ...mudancaDeSituacao(
            orcamento,
            pedido.situacao,
            pedido.codigoErp ?? null,
            new Date(),
          ),
          comQuebra: pedidoTemQuebra(itensOrcamento, pedido.itens),
          notasErp: pedido.notas,
          itensErp: pedido.itens,
          ...transportadoraDoPedido(pedido),
          updatedBy: autor,
        },
      });
      return {
        registro: this.paraLeitura(pedido.chave, atualizado),
        criado: false,
      };
    });
  }

  /**
   * O pedido é da plataforma, mas o vínculo (PATCH .../pendentes/{id}) não
   * chegou: o id do orçamento, gravado no pedido, refaz o vínculo — chave, número
   * e a chave de cada item da SC6, casados pelo produto.
   */
  private async vincularPeloId(
    tx: TenantTx,
    empresaId: string,
    autor: string,
    pedido: IntegracaoPedidoCreate,
  ) {
    if (!pedido.orcamentoId) {
      throw new NotFoundException(
        `Pedido '${pedido.chave}' é da plataforma, mas não há orçamento com essa chave ` +
          'e o pedido não trouxe o id do orçamento (orcamentoId)',
      );
    }
    const orcamento = await tx.orcamento.findFirst({
      where: {
        id: pedido.orcamentoId,
        empresaId,
        deletedAt: null,
        origem: { not: 'erp' },
      },
      include: {
        itens: { select: { id: true, produto: { select: { chave: true } } } },
      },
    });
    if (!orcamento) {
      throw new NotFoundException(
        `Orçamento '${pedido.orcamentoId}' não encontrado para o pedido '${pedido.chave}'`,
      );
    }
    if (orcamento.chave && orcamento.chave !== pedido.chave) {
      throw new ConflictException(
        `O orçamento já está vinculado ao pedido '${orcamento.chave}'`,
      );
    }
    if (orcamento.status !== 'aprovado') {
      throw new ConflictException('Só orçamento aprovado recebe pedido');
    }

    const livres = [...orcamento.itens];
    for (const item of pedido.itens) {
      const i = livres.findIndex((o) => o.produto?.chave === item.produtoChave);
      if (i < 0) continue;
      const [doOrcamento] = livres.splice(i, 1);
      await tx.orcamentoItem.update({
        where: { id: doOrcamento.id },
        data: { chave: item.chave },
      });
    }
    const historicoErp = anotarErp(
      orcamento.historicoErp,
      { evento: 'recebido', pedido: pedido.codigoErp ?? null },
      new Date(),
    );
    await tx.orcamento.update({
      where: { id: orcamento.id },
      data: {
        historicoErp,
        chave: pedido.chave,
        codigoErp: pedido.codigoErp ?? null,
        erroIntegracao: null,
        erroIntegracaoEm: null,
        updatedBy: autor,
      },
    });
    return {
      id: orcamento.id,
      origem: orcamento.origem,
      deletedAt: null,
      situacaoErp: orcamento.situacaoErp,
      historicoErp,
    };
  }

  /**
   * Pedido digitado no ERP, como histórico: orçamento de origem `erp`,
   * aprovado, sem número de proposta, com itens e preços como o ERP mandou —
   * sem recalcular pela Tabela de Preço, sem validade e sem Atividade de
   * retorno. É espelho do pedido: cada mensagem regrava cabeçalho e itens, e
   * não há quebra (falta o lado "aprovado na plataforma" para comparar).
   */
  private async gravarHistorico(
    tx: TenantTx,
    empresaId: string,
    autor: string,
    pedido: IntegracaoPedidoCreate,
    orcamentoId: string | undefined,
  ): Promise<IntegracaoPedido> {
    if (
      !orcamentoId &&
      (!pedido.clienteChave || !pedido.vendedorChave || !pedido.emissao)
    ) {
      throw new NotFoundException(
        `Nenhum orçamento vinculado ao pedido '${pedido.chave}'; para entrar ` +
          'como histórico, o pedido precisa de clienteChave, vendedorChave e emissao',
      );
    }

    const itens: {
      empresaId: string;
      produtoId: string;
      chave: string;
      quantidade: number;
      vlrUnitario: number;
      vlrTotal: number;
    }[] = [];
    for (const item of criarFilhos(pedido.itens)) {
      const produto = await tx.produto.findFirst({
        where: { empresaId, chave: item.produtoChave, deletedAt: null },
        select: { id: true },
      });
      if (!produto) {
        throw new NotFoundException(
          `itens[].produtoChave '${item.produtoChave}' não encontrado`,
        );
      }
      itens.push({
        empresaId,
        produtoId: produto.id,
        chave: item.chave,
        quantidade: item.quantidade,
        vlrUnitario: item.vlrUnitario,
        vlrTotal: Math.round(item.quantidade * item.vlrUnitario * 100) / 100,
      });
    }
    const vlrTotal =
      Math.round(itens.reduce((soma, item) => soma + item.vlrTotal, 0) * 100) /
      100;

    // resolverCliente lança 404 quando não acha.
    const clienteId = pedido.clienteChave
      ? await resolverCliente(tx, empresaId, pedido.clienteChave)
      : null;
    const vendedorId = pedido.vendedorChave
      ? await this.resolverVendedorDoPedido(
          tx,
          empresaId,
          pedido.vendedorChave,
          clienteId,
        )
      : null;
    const dados = {
      ...(clienteId ? { clienteId } : {}),
      ...(vendedorId ? { vendedorId } : {}),
      ...(pedido.condicaoPagamentoChave !== undefined
        ? {
            condicaoPagamentoId: await this.resolverCondicaoPagamento(
              tx,
              empresaId,
              pedido.condicaoPagamentoChave,
            ),
          }
        : {}),
      // A emissão vira a data do registro: é por ela que a listagem ordena.
      // Meio-dia UTC para o dia não escorregar com o fuso.
      ...(pedido.emissao
        ? { createdAt: new Date(`${pedido.emissao}T12:00:00.000Z`) }
        : {}),
      codigoErp: pedido.codigoErp ?? null,
      titulo: `Pedido ${pedido.codigoErp ?? pedido.chave}`,
      vlrTotal,
      situacaoErp: pedido.situacao,
      situacaoErpEm: new Date(),
      comQuebra: false,
      notasErp: pedido.notas,
      itensErp: pedido.itens,
      ...transportadoraDoPedido(pedido),
      updatedBy: autor,
      // Histórico excluído no ERP e mandado de novo volta a aparecer.
      ativo: true,
      deletedAt: null,
      deletedBy: null,
    };

    if (orcamentoId) {
      await tx.orcamentoItem.deleteMany({ where: { orcamentoId } });
      await tx.orcamentoItem.createMany({
        data: itens.map((item) => ({ ...item, orcamentoId })),
      });
    }
    const gravado = orcamentoId
      ? await tx.orcamento.update({
          where: { id: orcamentoId },
          data: dados as never,
        })
      : await tx.orcamento.create({
          data: {
            ...dados,
            empresaId,
            chave: pedido.chave,
            numero: null,
            origem: 'erp',
            status: 'aprovado',
            createdBy: autor,
            itens: { createMany: { data: itens } },
          } as never,
        });
    return this.paraLeitura(pedido.chave, gravado);
  }

  /**
   * O vendedor do pedido (C5_VEND1). Pedido digitado no ERP sem vendedor chega
   * como "01-" (filial e código em branco), e um vendedor que não existe aqui
   * derrubaria o pedido inteiro da carga: nos dois casos vale o vendedor do
   * cadastro do cliente, que é com quem a venda fica na plataforma. Sem nenhum
   * dos dois, 404.
   */
  private async resolverVendedorDoPedido(
    tx: TenantTx,
    empresaId: string,
    vendedorChave: string,
    clienteId: string | null,
  ): Promise<string> {
    const codigo = vendedorChave
      .trim()
      .replace(/^[^-]*-/, '')
      .trim();
    if (codigo) {
      try {
        const id = await resolverVendedor(tx, empresaId, vendedorChave);
        if (id) return id;
      } catch (erro) {
        if (!(erro instanceof NotFoundException)) throw erro;
      }
    }
    const cliente = clienteId
      ? await tx.cliente.findFirst({
          where: { id: clienteId },
          select: { vendedorId: true },
        })
      : null;
    if (cliente?.vendedorId) return cliente.vendedorId;
    throw new NotFoundException(
      `vendedorChave '${vendedorChave}' não encontrado, e o cliente não tem vendedor`,
    );
  }

  private async resolverCondicaoPagamento(
    tx: TenantTx,
    empresaId: string,
    chave: string | null,
  ) {
    if (!chave) return null;
    const condicao = await tx.condicaoPagamento.findFirst({
      where: { empresaId, chave, deletedAt: null },
      select: { id: true },
    });
    if (!condicao) {
      throw new NotFoundException(
        `condicaoPagamentoChave '${chave}' não encontrado`,
      );
    }
    return condicao.id;
  }

  private paraLeitura(
    chave: string,
    orcamento: {
      id: string;
      situacaoErp: IntegracaoPedido['situacaoErp'];
      comQuebra: boolean;
    },
  ): IntegracaoPedido {
    return {
      id: orcamento.id,
      chave,
      situacaoErp: orcamento.situacaoErp,
      comQuebra: orcamento.comQuebra,
    };
  }

  private async orcamentoDoPedido(
    tx: TenantTx,
    empresaId: string,
    chave: string,
  ) {
    // O histórico do ERP já excluído conta como achado (a exclusão é
    // idempotente); o orçamento da plataforma excluído, não.
    const orcamento = await tx.orcamento.findFirst({
      where: { empresaId, chave },
      select: {
        id: true,
        origem: true,
        deletedAt: true,
        situacaoErp: true,
        comQuebra: true,
        historicoErp: true,
      },
    });
    if (!orcamento || (orcamento.deletedAt && orcamento.origem !== 'erp')) {
      throw new NotFoundException(
        `Nenhum orçamento vinculado ao pedido '${chave}'`,
      );
    }
    return orcamento;
  }
}
