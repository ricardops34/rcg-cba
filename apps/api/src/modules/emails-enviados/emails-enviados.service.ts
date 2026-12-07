import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  EmailEnviado,
  EmailEnviadoQuery,
  EmailEnviadoStatus,
  EmailEnviadoTipo,
} from '@plataforma/contracts';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  escopoDeLeituraDoDocumento,
  resolverEscopoVendedores,
  vendedoresDoFiltro,
} from '../../common/escopo/escopo-vendedores';
import { urlDoSistema } from '../../common/mail/email-acesso';
import { instanteLocal } from '../../common/horario/expediente';
import {
  MailService,
  type MensagemEmail,
} from '../../common/mail/mail.service';
import {
  buildPaginatedResult,
  paginationToSkipTake,
} from '../../common/pagination/paginate';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ParametrosService } from '../parametros/parametros.service';
import { leituraAtiva, montarConta } from './leitura-caixa';

/** De quem é o e-mail: o que a tela mostra e o que recorta pela hierarquia. */
export interface RegistroEmail {
  tipo: EmailEnviadoTipo;
  clienteId?: string | null;
  vendedorId?: string | null;
  /** Quem recebe, nos e-mails da equipe. */
  usuarioId?: string | null;
  /** Quem mandou; nulo no automático. */
  autorId?: string | null;
}

const TIPOS_EQUIPE: EmailEnviadoTipo[] = ['resumo', 'metas'];

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

const imagemDeAbertura = (base: string, empresaId: string, id: string) =>
  `<img src="${base}/api/v1/emails-abertura/${empresaId}/${id}.gif" width="1" height="1" alt="" style="display:block;border:0">`;

/**
 * Envio com registro (docs/planos/2026-12-07-acompanhamento-emails.md): uma
 * linha por destinatário, gravada antes de enviar, para a falha também
 * aparecer. Guarda assunto e situação, nunca o corpo nem os anexos.
 */
@Injectable()
export class EmailsEnviadosService {
  private readonly logger = new Logger(EmailsEnviadosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly parametros: ParametrosService,
  ) {}

  /**
   * Envia e registra. Devolve os ids dos registros, ou `null` sem SMTP; erro
   * do servidor propaga.
   */
  async enviar(
    empresaId: string,
    registro: RegistroEmail,
    mensagem: MensagemEmail & { para: string[] },
  ): Promise<string[] | null> {
    const linhas = mensagem.para.map((destino) => ({
      id: randomUUID(),
      destino,
    }));
    await this.prisma.withTenant(empresaId, (tx) =>
      tx.emailEnviado.createMany({
        data: linhas.map((l) => ({
          ...l,
          ...registro,
          empresaId,
          assunto: mensagem.assunto,
          status: 'enviando',
        })),
      }),
    );
    const completa = {
      ...mensagem,
      ...(await this.retorno(empresaId, registro.tipo, mensagem)),
    };
    // Com a imagem de abertura, uma mensagem por endereço: é a imagem de cada
    // uma que diz quem abriu.
    const base = await this.baseDaImagem(empresaId, registro.tipo);
    if (!base) return this.enviarUma(empresaId, linhas, completa);
    const enviados: string[] = [];
    let erro: unknown;
    for (const l of linhas) {
      try {
        const r = await this.enviarUma(empresaId, [l], {
          ...completa,
          para: [l.destino],
          // No começo: o Gmail corta o fim de mensagem longa.
          html: imagemDeAbertura(base, empresaId, l.id) + mensagem.html,
        });
        if (r) enviados.push(...r);
      } catch (e) {
        erro = e;
      }
    }
    // Saiu para alguém: a falha dos outros fica no registro, e repetir o envio
    // mandaria em dobro para quem recebeu.
    if (enviados.length) return linhas.map((l) => l.id);
    if (erro) throw erro as Error;
    return null;
  }

  private async enviarUma(
    empresaId: string,
    linhas: { id: string; destino: string }[],
    mensagem: MensagemEmail,
  ): Promise<string[] | null> {
    const ids = linhas.map((l) => l.id);
    try {
      const r = await this.mail.enviar(mensagem);
      if (!r) {
        await this.atualizar(empresaId, ids, {
          status: 'falhou',
          erro: 'Envio de e-mail não configurado',
        });
        return null;
      }
      // O servidor pode aceitar uns endereços e recusar outros.
      const recusados = new Set(r.recusados.map((e) => e.toLowerCase()));
      const recusado = (l: { destino: string }) =>
        recusados.has(l.destino.toLowerCase());
      await this.atualizar(
        empresaId,
        linhas.filter((l) => !recusado(l)).map((l) => l.id),
        { status: 'enviado', messageId: r.messageId },
      );
      await this.atualizar(
        empresaId,
        linhas.filter(recusado).map((l) => l.id),
        { status: 'falhou', erro: 'Endereço recusado pelo servidor de e-mail' },
      );
      return ids;
    } catch (e) {
      await this.atualizar(empresaId, ids, {
        status: 'falhou',
        erro: (e as Error).message.slice(0, 500),
      });
      throw e;
    }
  }

  /**
   * Com a leitura da caixa ligada, ela recebe o recibo de leitura e uma cópia
   * das respostas, que é como a situação do envio se atualiza.
   */
  private async retorno(
    empresaId: string,
    tipo: EmailEnviadoTipo,
    mensagem: MensagemEmail,
  ): Promise<Partial<MensagemEmail>> {
    if (!(await leituraAtiva(this.parametros, empresaId))) return {};
    const caixa = montarConta(mensagem.smtp ?? null, {})?.endereco;
    if (!caixa) return {};
    const equipe = TIPOS_EQUIPE.includes(tipo);
    const recibo = await this.parametros.obterBoolean(
      empresaId,
      equipe ? 'EMAIL_RECIBO_EQUIPE' : 'EMAIL_RECIBO_CLIENTE',
      false,
    );
    const respostas = [mensagem.replyTo ?? []].flat();
    return {
      reciboPara: recibo ? caixa : null,
      // Sem Reply-To a resposta já volta para o remetente.
      ...(respostas.length
        ? { replyTo: [...new Set([...respostas, caixa])] }
        : {}),
    };
  }

  /** Endereço público da imagem; `null` com a abertura desligada. */
  private async baseDaImagem(empresaId: string, tipo: EmailEnviadoTipo) {
    const ligada = await this.parametros.obterBoolean(
      empresaId,
      TIPOS_EQUIPE.includes(tipo)
        ? 'EMAIL_ABERTURA_EQUIPE'
        : 'EMAIL_ABERTURA_CLIENTE',
      false,
    );
    return ligada ? urlDoSistema() : null;
  }

  /**
   * A imagem do e-mail foi carregada. Guarda só a data e a hora da primeira
   * vez (decisão do usuário, 07/12/2026): nada de IP, aparelho ou local. Não
   * propaga erro, que iria com o IP para o log de erros.
   */
  async registrarAbertura(empresaId: string, id: string) {
    if (!UUID.test(empresaId) || !UUID.test(id)) return;
    try {
      await this.prisma.withTenant(empresaId, (tx) =>
        tx.emailEnviado.updateMany({
          where: { empresaId, id, status: 'enviado' },
          data: { status: 'aberto', statusEm: new Date() },
        }),
      );
    } catch (e) {
      this.logger.warn(`Abertura de e-mail não registrada: ${String(e)}`);
    }
  }

  /** Liga o envio ao registro dele no histórico de atendimento. */
  async ligarAtividade(empresaId: string, ids: string[], atividadeId: string) {
    await this.atualizar(empresaId, ids, { atividadeId });
  }

  /** E-mail da equipe que não tinha para onde ir. */
  async registrarSemEmail(
    empresaId: string,
    registro: RegistroEmail,
    assunto: string,
  ) {
    await this.prisma.withTenant(empresaId, (tx) =>
      tx.emailEnviado.create({
        data: { ...registro, empresaId, assunto, status: 'sem_email' },
      }),
    );
  }

  /**
   * Não propaga erro: o e-mail já saiu (ou já falhou), e uma falha aqui faria
   * a pessoa mandar de novo.
   */
  private async atualizar(
    empresaId: string,
    ids: string[],
    data: {
      status?: EmailEnviadoStatus;
      erro?: string;
      messageId?: string | null;
      atividadeId?: string;
    },
  ) {
    if (!ids.length) return;
    try {
      await this.prisma.withTenant(empresaId, (tx) =>
        tx.emailEnviado.updateMany({
          where: { empresaId, id: { in: ids } },
          data,
        }),
      );
    } catch (e) {
      this.logger.warn(`Registro do e-mail não atualizado: ${String(e)}`);
    }
  }

  /**
   * O vendedor vê os e-mails dele e os dos clientes da carteira; supervisor e
   * gerente, os da equipe. O filtro de vendedor nunca alarga esse alcance.
   */
  async listar(
    empresaId: string,
    user: AuthenticatedUser,
    q: EmailEnviadoQuery,
  ) {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const escopo = await resolverEscopoVendedores(tx, empresaId, user);
      const contem = { contains: q.search, mode: 'insensitive' as const };
      const where: Prisma.EmailEnviadoWhereInput = {
        empresaId,
        AND: [
          ...escopoDeLeituraDoDocumento(escopo, vendedoresDoFiltro(q)),
          ...(q.para
            ? [
                {
                  tipo:
                    q.para === 'equipe'
                      ? { in: TIPOS_EQUIPE }
                      : { notIn: TIPOS_EQUIPE },
                },
              ]
            : []),
          ...(q.tipo ? [{ tipo: q.tipo }] : []),
          ...(q.status ? [{ status: q.status }] : []),
          ...(q.de
            ? [{ createdAt: { gte: instanteLocal(q.de, '00:00') } }]
            : []),
          ...(q.ate
            ? [
                {
                  createdAt: { lt: instanteLocal(diaSeguinte(q.ate), '00:00') },
                },
              ]
            : []),
          ...(q.search
            ? [
                {
                  OR: [
                    { assunto: contem },
                    { destino: contem },
                    { vendedor: { is: { nome: contem } } },
                    { cliente: { is: { razaoSocial: contem } } },
                    { cliente: { is: { nomeFantasia: contem } } },
                    { cliente: { is: { codigoErp: contem } } },
                  ],
                },
              ]
            : []),
        ],
      };
      const total = await tx.emailEnviado.count({ where });
      const linhas = await tx.emailEnviado.findMany({
        where,
        ...paginationToSkipTake(q),
        orderBy: [
          { createdAt: q.sortBy === 'createdAt' ? q.sortOrder : 'desc' },
          { id: 'asc' },
        ],
        include: {
          cliente: { select: { id: true, codigoErp: true, razaoSocial: true } },
          vendedor: { select: { id: true, nome: true, nomeReduzido: true } },
        },
      });
      const pessoas = linhas
        .flatMap((l) => [l.usuarioId, l.autorId])
        .filter((id): id is string => !!id);
      const usuarios = await tx.usuario.findMany({
        where: { id: { in: [...new Set(pessoas)] } },
        select: { id: true, nome: true },
      });
      const nome = new Map(usuarios.map((u) => [u.id, u.nome]));
      const data: EmailEnviado[] = linhas.map((l) => ({
        id: l.id,
        tipo: l.tipo as EmailEnviadoTipo,
        status: l.status as EmailEnviadoStatus,
        statusEm: l.statusEm?.toISOString() ?? null,
        erro: l.erro,
        assunto: l.assunto,
        destino: l.destino,
        createdAt: l.createdAt.toISOString(),
        cliente: l.cliente,
        vendedor: l.vendedor,
        usuarioNome: (l.usuarioId && nome.get(l.usuarioId)) || null,
        autorNome: (l.autorId && nome.get(l.autorId)) || null,
      }));
      return buildPaginatedResult(data, total, q);
    });
  }
}

const diaSeguinte = (dia: string) =>
  new Date(Date.parse(`${dia}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
