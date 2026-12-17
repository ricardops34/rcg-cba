import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  abrirParametro,
  cifrarParametro,
} from '../parametros/parametros-cripto';
import {
  PrismaService,
  type TenantTx,
} from '../../common/prisma/prisma.service';
import { resolverEscopoOrcamentos } from '../../common/escopo/escopo-vendedores';
import { diaLocal } from '../../common/horario/expediente';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  ParametrosService,
  PARAMETRO_ORCAMENTO_LINK_URL_BASE,
} from '../parametros/parametros.service';
import { urlDoSistema } from '../../common/mail/email-acesso';
import {
  orcamentoExigeAutorizacao,
  registrarAtividadeOrcamento,
} from './registrar-atividade-orcamento';
import {
  garantirCondicaoInformada,
  garantirValorMinimoCondicao,
  orcamentoAbaixoDoMinimo,
  orcamentoSemCondicao,
} from './valor-minimo-condicao';

export type DecisaoLink = 'aprovado' | 'recusado';

export interface OrigemDecisaoLink {
  ip: string | null;
  agente: string | null;
}

type Situacao =
  'aberto' | 'aprovado' | 'recusado' | 'revogado' | 'vencido' | 'pendente';

const MOTIVO: Record<Exclude<Situacao, 'aberto'>, string> = {
  aprovado: 'Este orçamento já foi respondido',
  recusado: 'Este orçamento já foi respondido',
  revogado: 'Este link não está mais disponível — peça um novo ao vendedor',
  vencido: 'O orçamento está vencido',
  pendente: 'O orçamento está em análise — fale com o vendedor',
};

type LinkRow = {
  id: string;
  empresaId: string;
  orcamentoId: string;
  revogadoEm: Date | null;
};

/**
 * Link público do orçamento (docs/planos/orcamento-link-publico.md): o vendedor
 * gera, leva ao cliente por fora (e-mail, WhatsApp...) e o cliente aprova ou
 * recusa sem login. Uma resposta só, e só dentro da validade do orçamento.
 *
 * O token carrega a empresa (`<empresaId>.<aleatório>`) porque a RLS exige a
 * empresa para ler qualquer coisa: sem usuário logado, é o único jeito de abrir
 * a transação do tenant certo. Quem adivinhar a empresa ainda precisa dos 32
 * bytes aleatórios.
 */
/**
 * SEC-14: no banco fica o SHA-256 do token, não o token. Quem lê a tabela não
 * usa o link; a rota pública procura pelo hash do que recebeu.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class OrcamentoLinkService implements OnModuleInit {
  private readonly logger = new Logger(OrcamentoLinkService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
  ) {}

  // ---------------------------------------------------------------- vendedor

  /** Link ativo do orçamento, ou nulo. Não gera nada. */
  async obter(empresaId: string, user: AuthenticatedUser, orcamentoId: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.buscarNoEscopo(tx, empresaId, user, orcamentoId);
      return this.linkAtivo(tx, empresaId, orcamentoId);
    });
  }

  /**
   * Gera (ou devolve) o link do orçamento. Recusa orçamento com pendência — o
   * desconto acima do máximo da regra sem autorização — e o que já não aceita
   * resposta. Passar de rascunho para enviado é consequência: o link só decide
   * orçamento enviado.
   */
  async gerar(empresaId: string, user: AuthenticatedUser, orcamentoId: string) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const orc = await this.buscarNoEscopo(tx, empresaId, user, orcamentoId);
      if (orc.status !== 'rascunho' && orc.status !== 'enviado') {
        throw new ConflictException(
          'Só orçamento em rascunho ou enviado pode ter link para o cliente',
        );
      }
      // O link existe para o cliente aprovar, e orçamento de quem ainda não é
      // cliente não pode ser aprovado: a proposta segue em PDF.
      if (!orc.clienteId) {
        throw new ConflictException(
          'Orçamento de quem ainda não é cliente não tem link de aprovação — envie a proposta em PDF',
        );
      }
      if (orc.dataValidade && this.venceu(orc.dataValidade)) {
        throw new ConflictException(
          'Orçamento vencido — faça uma cópia para gerar um novo',
        );
      }
      const itens = await tx.orcamentoItem.count({ where: { orcamentoId } });
      if (itens === 0) {
        throw new ConflictException('Orçamento sem itens não pode ser enviado');
      }
      if (
        !orc.descontoAutorizadoEm &&
        (await orcamentoExigeAutorizacao(tx, orcamentoId))
      ) {
        throw new ConflictException(
          'Orçamento com desconto igual ou acima do máximo da regra — ' +
            'solicite a autorização de desconto antes de gerar o link',
        );
      }
      await garantirCondicaoInformada(
        tx,
        orcamentoId,
        'não é possível gerar o link',
      );
      await garantirValorMinimoCondicao(
        tx,
        orcamentoId,
        'não é possível gerar o link',
      );

      const existente = await this.linkAtivo(tx, empresaId, orcamentoId);
      if (existente) return existente;

      const token = `${empresaId}.${randomBytes(32).toString('base64url')}`;
      await tx.orcamentoLink.create({
        data: {
          empresaId,
          orcamentoId,
          token: hashToken(token),
          tokenCifrado: cifrarParametro(token),
          expiraEm: orc.dataValidade,
          createdBy: user.id,
        },
      });
      if (orc.status === 'rascunho') {
        await tx.orcamento.update({
          where: { id: orcamentoId },
          data: { status: 'enviado', updatedBy: user.id },
        });
      }
      await registrarAtividadeOrcamento(
        tx,
        empresaId,
        user.id,
        'link_gerado',
        orc,
      );
      return {
        token,
        url: await this.montarUrl(empresaId, token, tx),
        expiraEm: orc.dataValidade,
        usadoEm: null,
      };
    });
  }

  async revogar(
    empresaId: string,
    user: AuthenticatedUser,
    orcamentoId: string,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.buscarNoEscopo(tx, empresaId, user, orcamentoId);
      await this.revogarDoOrcamento(tx, orcamentoId);
      return { ok: true };
    });
  }

  /** Chamado quando o orçamento é alterado: o que o cliente viu deixou de valer. */
  async revogarDoOrcamento(tx: TenantTx, orcamentoId: string) {
    await tx.orcamentoLink.updateMany({
      where: { orcamentoId, revogadoEm: null },
      data: { revogadoEm: new Date() },
    });
  }

  // ----------------------------------------------------------------- cliente

  async ver(token: string) {
    return this.comLink(token, async (tx, link) => {
      const { descontoAutorizadoEm, ...publico } =
        await tx.orcamento.findFirstOrThrow({
          where: { id: link.orcamentoId, empresaId: link.empresaId },
          select: {
            id: true,
            numero: true,
            codigoErp: true,
            titulo: true,
            status: true,
            dataValidade: true,
            observacao: true,
            vlrTotal: true,
            clienteDecisao: true,
            clienteDecididoEm: true,
            clienteDecisaoObservacao: true,
            descontoAutorizadoEm: true,
            empresa: {
              select: { nomeFantasia: true, razaoSocial: true, logoUrl: true },
            },
            cliente: { select: { razaoSocial: true, nomeFantasia: true } },
            vendedor: { select: { nome: true, nomeReduzido: true } },
            condicaoPagamento: {
              select: {
                descricao: true,
                acrescimoFinanceiro: true,
                valorMinimo: true,
              },
            },
            itens: {
              select: {
                id: true,
                quantidade: true,
                vlrUnitario: true,
                percDesconto: true,
                vlrTotal: true,
                produto: { select: { codigoErp: true, descricao: true } },
              },
            },
          },
        });
      const situacao = await this.situacao(tx, link, {
        ...publico,
        descontoAutorizadoEm,
      });
      // Acréscimo financeiro da condição de pagamento soma sobre o subtotal
      // dos itens, igual na tela e no PDF (decisão do usuário, 2026-11-19).
      const percAcrescimo = publico.condicaoPagamento?.acrescimoFinanceiro || 0;
      const vlrAcrescimo = percAcrescimo
        ? Math.round(publico.vlrTotal * (percAcrescimo / 100) * 100) / 100
        : 0;
      // O mesmo nome do PDF do orçamento: o reduzido.
      const vendedor = {
        nome: publico.vendedor.nomeReduzido || publico.vendedor.nome,
      };
      return { ...publico, vendedor, vlrAcrescimo, situacao };
    });
  }

  async decidir(
    token: string,
    decisao: DecisaoLink,
    observacao: string | undefined,
    origem: OrigemDecisaoLink,
  ) {
    const justificativa = observacao?.trim() || null;
    if (decisao === 'recusado' && !justificativa) {
      throw new ConflictException('Informe a justificativa da recusa');
    }
    return this.comLink(token, async (tx, link) => {
      const orc = await tx.orcamento.findFirstOrThrow({
        where: { id: link.orcamentoId, empresaId: link.empresaId },
      });
      const situacao = await this.situacao(tx, link, orc);
      if (situacao !== 'aberto') throw new ConflictException(MOTIVO[situacao]);

      const agora = new Date();
      // updateMany com a condição de ainda estar sem resposta: dois cliques ao
      // mesmo tempo gravam um só.
      const { count } = await tx.orcamento.updateMany({
        where: { id: orc.id, status: 'enviado', clienteDecididoEm: null },
        data: {
          status: decisao,
          clienteDecididoEm: agora,
          clienteDecisao: decisao,
          clienteDecisaoObservacao: justificativa,
          clienteDecisaoCanal: 'link',
          clienteDecisaoIp: origem.ip?.slice(0, 64) ?? null,
          clienteDecisaoAgente: origem.agente?.slice(0, 300) ?? null,
          updatedBy: 'link-publico',
        },
      });
      if (count === 0) throw new ConflictException(MOTIVO.aprovado);
      await tx.orcamentoLink.update({
        where: { id: link.id },
        data: { usadoEm: agora },
      });
      await registrarAtividadeOrcamento(
        tx,
        link.empresaId,
        null,
        decisao === 'aprovado' ? 'aprovacao_cliente' : 'recusa_cliente',
        orc,
        `${justificativa ?? orc.titulo} (pelo link enviado ao cliente)`,
      );
      return { situacao: decisao };
    });
  }

  // ----------------------------------------------------------------- interno

  private async comLink<T>(
    token: string,
    fn: (tx: TenantTx, link: LinkRow) => Promise<T>,
  ): Promise<T> {
    const empresaId = token.split('.')[0];
    if (!/^[0-9a-f-]{36}$/.test(empresaId) || token.length > 200) {
      throw new NotFoundException('Link inválido');
    }
    return this.prisma.withTenant(empresaId, async (tx) => {
      let link = await tx.orcamentoLink.findUnique({
        where: { token: hashToken(token) },
      });
      if (!link) {
        // Link de antes do SEC-14, ainda com o token em claro: vale, e é
        // convertido agora (sem a chave mestra, segue como está).
        link = await tx.orcamentoLink.findUnique({ where: { token } });
        if (link && !link.tokenCifrado) await this.converter(tx, link);
      }
      if (!link || link.empresaId !== empresaId) {
        throw new NotFoundException('Link inválido');
      }
      return fn(tx, link);
    });
  }

  /**
   * SEC-14: troca o token em claro de um link antigo pelo hash + cifrado. Sem
   * PARAMETROS_CRYPTO_KEY não converte (e o link segue funcionando como antes).
   */
  private async converter(
    tx: TenantTx,
    link: { id: string; token: string },
  ): Promise<boolean> {
    let cifrado: string;
    try {
      cifrado = cifrarParametro(link.token);
    } catch {
      return false;
    }
    await tx.orcamentoLink.update({
      where: { id: link.id },
      data: { token: hashToken(link.token), tokenCifrado: cifrado },
    });
    return true;
  }

  /** Converte, na subida, os links antigos que ainda guardam o token em claro. */
  async onModuleInit() {
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null },
        select: { id: true },
      });
      let convertidos = 0;
      for (const { id } of empresas) {
        convertidos += await this.prisma.withTenant(id, async (tx) => {
          const legados = await tx.orcamentoLink.findMany({
            where: { empresaId: id, tokenCifrado: null },
            select: { id: true, token: true },
          });
          let n = 0;
          for (const l of legados) if (await this.converter(tx, l)) n++;
          return n;
        });
      }
      if (convertidos > 0) {
        this.logger.log(
          `SEC-14: ${convertidos} link(s) de orçamento convertidos para hash + cifra`,
        );
      }
    } catch (erro) {
      this.logger.error(`Falha ao converter links de orçamento: ${erro}`);
    }
  }

  private async situacao(
    tx: TenantTx,
    link: LinkRow,
    orc: {
      id: string;
      status: string;
      dataValidade: Date | null;
      descontoAutorizadoEm: Date | null;
    },
  ): Promise<Situacao> {
    if (orc.status === 'aprovado') return 'aprovado';
    if (orc.status === 'recusado') return 'recusado';
    if (link.revogadoEm) return 'revogado';
    if (
      orc.status === 'expirado' ||
      (orc.dataValidade && this.venceu(orc.dataValidade))
    ) {
      return 'vencido';
    }
    if (orc.status !== 'enviado') return 'revogado';
    if (
      !orc.descontoAutorizadoEm &&
      (await orcamentoExigeAutorizacao(tx, orc.id))
    ) {
      return 'pendente';
    }
    // Sem condição de pagamento o ERP recusa o pedido: o cliente não aprova.
    if (await orcamentoSemCondicao(tx, orc.id)) return 'pendente';
    // Total abaixo do mínimo da condição: o cliente não aprova.
    if (await orcamentoAbaixoDoMinimo(tx, orc.id)) return 'pendente';
    return 'aberto';
  }

  private venceu(dataValidade: Date): boolean {
    return dataValidade.toISOString().slice(0, 10) < diaLocal(new Date());
  }

  private async linkAtivo(
    tx: TenantTx,
    empresaId: string,
    orcamentoId: string,
  ) {
    const link = await tx.orcamentoLink.findFirst({
      where: { empresaId, orcamentoId, revogadoEm: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!link) return null;
    // Token legível só para quem pode ver o orçamento; no banco fica o hash.
    const token = link.tokenCifrado
      ? abrirParametro(link.tokenCifrado)
      : link.token;
    return {
      token,
      url: await this.montarUrl(empresaId, token, tx),
      expiraEm: link.expiraEm,
      usadoEm: link.usadoEm,
    };
  }

  /**
   * Endereço completo do link. A base é o parâmetro ORCAMENTO_LINK_URL_BASE da
   * empresa; sem ele, o endereço do sistema (WEB_URL / CORS_ORIGIN). Nulo quando
   * nenhum dos dois existe — a tela cai no endereço em que o vendedor está.
   */
  private async montarUrl(
    empresaId: string,
    token: string,
    tx: TenantTx,
  ): Promise<string | null> {
    const configurada = await this.parametros.obterTexto(
      empresaId,
      PARAMETRO_ORCAMENTO_LINK_URL_BASE,
      null,
      tx,
    );
    const base = (configurada?.trim() || urlDoSistema() || '').replace(
      /\/+$/,
      '',
    );
    return base ? `${base}/o/${token}` : null;
  }

  private async buscarNoEscopo(
    tx: TenantTx,
    empresaId: string,
    user: AuthenticatedUser,
    id: string,
  ) {
    const escopo = await resolverEscopoOrcamentos(tx, empresaId, user);
    const orc = await tx.orcamento.findFirst({
      where: {
        id,
        empresaId,
        deletedAt: null,
        ...(escopo ? { vendedorId: { in: escopo } } : {}),
      },
    });
    if (!orc) throw new NotFoundException('Orçamento não encontrado');
    return orc;
  }
}
