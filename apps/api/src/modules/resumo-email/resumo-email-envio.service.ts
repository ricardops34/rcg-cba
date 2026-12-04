import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ResumoEmailConfig,
  ResumoEmailEnvio,
  ResumoEmailEstado,
  ResumoEmailPrevia,
  ResumoPublico,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { carregarCalendarioUtil } from '../../common/horario/calendario-util';
import { MailService } from '../../common/mail/mail.service';
import { smtpDaEmpresa } from '../../common/mail/smtp-da-empresa';
import { ParametrosService } from '../parametros/parametros.service';
import {
  ResumoEmailConfigService,
  type Destinatario,
} from './resumo-email-config.service';
import { ResumoEmailMontagemService } from './resumo-email-montagem.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

/** Quinze minutos: a hora configurada é respeitada com folga pequena. */
const INTERVALO_MS = 15 * 60_000;

/** Envio do público: vendedor usa a configuração de vendedor; o resto, a de equipe. */
const envioDo = (c: ResumoEmailConfig, p: ResumoPublico) =>
  p === 'vendedor' ? c.vendedor : c.equipe;

/**
 * Envio automático do resumo por e-mail
 * (docs/planos/2026-12-03-resumo-por-email.md).
 *
 * A cada 15 min, por empresa com o resumo ligado e SMTP: se hoje é dia de
 * envio e já passou da hora, manda a quem ainda não recebeu aquele período.
 * A linha do histórico é gravada **antes** de enviar (índice único por pessoa
 * + público + período): duas instâncias da API ou um reinício no meio não
 * mandam de novo.
 */
@Injectable()
export class ResumoEmailEnvioService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ResumoEmailEnvioService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly mail: MailService,
    private readonly config: ResumoEmailConfigService,
    private readonly montagem: ResumoEmailMontagemService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
    // Primeira passagem pouco depois do boot (a API sobe sem esperar e-mail).
    setTimeout(() => void this.varrer(), 60_000).unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer(agora = new Date()) {
    if (this.rodando) return;
    this.rodando = true;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        try {
          await this.varrerEmpresa(id, agora);
        } catch (e) {
          this.logger.error(
            `Resumo por e-mail da empresa ${id}: ${(e as Error).message}`,
          );
        }
      }
    } finally {
      this.rodando = false;
    }
  }

  private async varrerEmpresa(empresaId: string, agora: Date) {
    const cfg = await this.config.ler(empresaId);
    if (!cfg.ativo) return;
    const smtp = await smtpDaEmpresa(this.parametros, empresaId);
    if (!(await this.podeEnviar(empresaId, smtp))) return;

    const { destinatarios, util } = await this.prisma.withTenant(
      empresaId,
      async (tx) => ({
        destinatarios: await this.config.destinatarios(tx, empresaId),
        util: await carregarCalendarioUtil(tx, empresaId),
      }),
    );
    const diaUtil = (d: string) => util.util(d);

    for (const dest of destinatarios) {
      if (!cfg.publicos[dest.publico]) continue;
      const envio = envioDo(cfg, dest.publico);
      if (!envio.itens.length) continue;
      const periodo = this.config.periodoDevido(
        envio,
        cfg.hora,
        agora,
        diaUtil,
        cfg.soDiasUteis,
      );
      if (!periodo) continue;
      await this.enviar(empresaId, dest, cfg, periodo, false, agora, smtp);
    }
  }

  /**
   * Reserva a linha do período e envia. Linha que já existe = já foi (ou está
   * indo): não faz nada. `teste` grava com período próprio e vai para o
   * e-mail de quem pediu.
   */
  private async enviar(
    empresaId: string,
    dest: Destinatario,
    cfg: ResumoEmailConfig,
    periodo: string,
    teste: boolean,
    agora: Date,
    smtp: Awaited<ReturnType<typeof smtpDaEmpresa>>,
    paraOutro?: string,
  ) {
    const destino = paraOutro ?? dest.email;
    let reserva: { id: string };
    try {
      reserva = await this.prisma.withTenant(empresaId, (tx) =>
        tx.resumoEmailEnvio.create({
          data: {
            empresaId,
            usuarioId: dest.usuarioId,
            vendedorId: dest.vendedorId,
            publico: dest.publico,
            periodo,
            destino,
            status: destino ? 'enviando' : 'sem_email',
            teste,
          },
          select: { id: true },
        }),
      );
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        return null;
      throw e;
    }
    if (!destino) return { status: 'sem_email' as const };

    const marcar = (status: string, erro: string | null = null) =>
      this.prisma.withTenant(empresaId, (tx) =>
        tx.resumoEmailEnvio.update({
          where: { id: reserva.id },
          data: { status, erro },
        }),
      );
    try {
      const envio = envioDo(cfg, dest.publico);
      const { assunto, html, anexos } = await this.montagem.montar(
        empresaId,
        dest,
        envio,
        cfg.coberturaDias,
        agora,
      );
      const saiu = await this.mail.send(
        destino,
        teste ? `[Teste] ${assunto}` : assunto,
        html,
        smtp,
        anexos,
      );
      await marcar(saiu ? 'enviado' : 'sem_smtp');
      return { status: saiu ? ('enviado' as const) : ('sem_smtp' as const) };
    } catch (e) {
      const msg = (e as Error).message.slice(0, 500);
      await marcar('erro', msg);
      this.logger.warn(`Resumo por e-mail para ${destino}: ${msg}`);
      return { status: 'erro' as const, erro: msg };
    }
  }

  /**
   * Há como enviar: o envio de e-mails da empresa ligado (EMAIL_ATIVO, a chave
   * geral de Administração > E-mail) **e** SMTP configurado. Desligada a chave
   * geral, o resumo também não sai.
   */
  private async podeEnviar(
    empresaId: string,
    smtp: Awaited<ReturnType<typeof smtpDaEmpresa>>,
  ) {
    return (
      (await this.parametros.obterBoolean(empresaId, 'EMAIL_ATIVO', false)) &&
      this.mail.configurado(smtp)
    );
  }

  // ------------------------------------------------------------- tela

  async estado(empresaId: string): Promise<ResumoEmailEstado> {
    const config = await this.config.ler(empresaId);
    const smtp = await smtpDaEmpresa(this.parametros, empresaId);
    const { destinatarios, util } = await this.prisma.withTenant(
      empresaId,
      async (tx) => ({
        destinatarios: await this.config.destinatarios(tx, empresaId),
        util: await carregarCalendarioUtil(tx, empresaId),
      }),
    );
    const agora = new Date();
    const diaUtil = (d: string) => util.util(d);
    return {
      config,
      smtpConfigurado: await this.podeEnviar(empresaId, smtp),
      destinatarios: destinatarios.map((d) => ({
        publico: d.publico,
        usuarioId: d.usuarioId,
        nome: d.nome,
        email: d.email,
      })),
      proximos: {
        vendedor: this.config.proximo(
          config.vendedor,
          config.hora,
          agora,
          diaUtil,
          config.soDiasUteis,
        ),
        equipe: this.config.proximo(
          config.equipe,
          config.hora,
          agora,
          diaUtil,
          config.soDiasUteis,
        ),
      },
    };
  }

  private async destinatario(
    empresaId: string,
    usuarioId: string,
    publico: ResumoPublico,
  ) {
    const lista = await this.prisma.withTenant(empresaId, (tx) =>
      this.config.destinatarios(tx, empresaId),
    );
    const d = lista.find(
      (x) => x.usuarioId === usuarioId && x.publico === publico,
    );
    if (!d)
      throw new NotFoundException(
        'Pessoa fora da lista de quem recebe o resumo.',
      );
    return d;
  }

  async previa(
    empresaId: string,
    usuarioId: string,
    publico: ResumoPublico,
  ): Promise<ResumoEmailPrevia> {
    const cfg = await this.config.ler(empresaId);
    const dest = await this.destinatario(empresaId, usuarioId, publico);
    const { assunto, html, anexos } = await this.montagem.montar(
      empresaId,
      dest,
      envioDo(cfg, publico),
      cfg.coberturaDias,
    );
    // Na tela, a imagem embutida do e-mail (cid:) não abre: vira data URI.
    let previa = html;
    for (const a of anexos)
      if (a.cid)
        previa = previa.replaceAll(
          `cid:${a.cid}`,
          `data:${a.mime};base64,${a.conteudo.toString('base64')}`,
        );
    return { assunto, html: previa, destino: dest.email };
  }

  /** O resumo de uma pessoa, enviado ao e-mail de quem pediu (o administrador). */
  async teste(
    empresaId: string,
    user: AuthenticatedUser,
    usuarioId: string,
    publico: ResumoPublico,
  ) {
    const cfg = await this.config.ler(empresaId);
    const smtp = await smtpDaEmpresa(this.parametros, empresaId);
    if (!(await this.podeEnviar(empresaId, smtp)))
      throw new BadRequestException(
        'Ligue o envio de e-mails e configure o SMTP em Administração > E-mail antes do teste.',
      );
    const dest = await this.destinatario(empresaId, usuarioId, publico);
    const eu = await this.prisma.usuario.findFirst({
      where: { id: user.id },
      select: { email: true },
    });
    if (!eu?.email)
      throw new BadRequestException('Seu usuário não tem e-mail.');
    const r = await this.enviar(
      empresaId,
      dest,
      cfg,
      `teste:${new Date().toISOString()}`,
      true,
      new Date(),
      smtp,
      eu.email,
    );
    if (r?.status === 'erro')
      throw new BadRequestException(`O envio falhou: ${r.erro}`);
    return { enviadoPara: eu.email };
  }

  async historico(empresaId: string): Promise<ResumoEmailEnvio[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.resumoEmailEnvio.findMany({
        where: { empresaId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      const usuarios = await tx.usuario.findMany({
        where: { id: { in: [...new Set(linhas.map((l) => l.usuarioId))] } },
        select: { id: true, nome: true },
      });
      const nome = new Map(usuarios.map((u) => [u.id, u.nome]));
      return linhas.map((l) => ({
        id: l.id,
        usuarioNome: nome.get(l.usuarioId) ?? null,
        publico: l.publico as ResumoPublico,
        periodo: l.periodo,
        destino: l.destino,
        status: l.status as ResumoEmailEnvio['status'],
        erro: l.erro,
        teste: l.teste,
        createdAt: l.createdAt.toISOString(),
      }));
    });
  }
}
