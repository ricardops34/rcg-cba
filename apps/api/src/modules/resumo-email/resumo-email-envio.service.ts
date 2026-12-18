import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CENTRAL_EMAIL_TIPOS,
  RESUMO_EMAIL_HISTORICO_MAX,
  RESUMO_EMAIL_TIPO_LABEL,
} from '@plataforma/contracts';
import type {
  CentralEmailTipo,
  EmailEnviadoTipo,
  ResumoEmailConfig,
  ResumoEmailEnvio,
  ResumoEmailEstado,
  ResumoEmailHistoricoQuery,
  ResumoEmailPrevia,
  ResumoEmailTipo,
  ResumoDestino,
  ResumoPublico,
} from '@plataforma/contracts';
import { PrismaService } from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { MailService, type AnexoEmail } from '../../common/mail/mail.service';
import { smtpDaEmpresa } from '../../common/mail/smtp-da-empresa';
import {
  EmailsEnviadosService,
  TIPOS_EQUIPE,
} from '../emails-enviados/emails-enviados.service';
import { ParametrosService } from '../parametros/parametros.service';
import {
  ResumoEmailConfigService,
  carregarAgendaEnvio,
  diaLocal,
  ehAniversario,
  ehDestinatario,
  offsetLocal,
  referenciaDoPeriodo,
  type Aniversariante,
  dentroDaJanela,
} from './resumo-email-config.service';
import { momentoLocal } from '../../common/horario/horario-trabalho';
import { ResumoEmailCentralService } from './resumo-email-central.service';
import { ResumoEmailFretesService } from './resumo-email-fretes.service';
import { ResumoEmailMontagemService } from './resumo-email-montagem.service';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

/** Quinze minutos: a hora configurada é respeitada com folga pequena. */
/** Curto para sair perto da hora marcada; a folga é `JANELA_MIN`. */
const INTERVALO_MS = 5 * 60_000;

/** Envio do público: cada tipo de perfil tem o seu (usuário, 17/12/2026). */
const envioDo = (c: ResumoEmailConfig, p: ResumoPublico) => c[p];

/** O tipo pela chave do período: `A2026` aniversário, `MT…` metas, `CXnfe…` Central por tipo de documento, `CM…` Central mensal, `CC…` canceladas, `FR…` fretes, o resto resumo. */
export function tipoDoPeriodo(periodo: string): ResumoEmailTipo {
  if (/^A\d{4}$/.test(periodo) || periodo.startsWith('teste:aniversario:'))
    return 'aniversario';
  if (periodo.startsWith('MT') || periodo.startsWith('teste:metas:'))
    return 'metas';
  if (periodo.startsWith('CM') || periodo.startsWith('teste:central_mensal:'))
    return 'central_mensal';
  // `CCN<instante>` o aviso, `CCD<dia>` o lembrete diário.
  if (
    periodo.startsWith('CC') ||
    periodo.startsWith('teste:central_cancelada:')
  )
    return 'central_cancelada';
  // `CX2026-…`, sem o tipo, é o e-mail único de antes de 16/12/2026.
  const central = /^(?:CX|teste:central_?)(nfe|cte|nfse)?/.exec(periodo);
  if (central)
    return central[1] ? `central_${central[1] as CentralEmailTipo}` : 'central';
  if (periodo.startsWith('FR') || periodo.startsWith('teste:fretes:'))
    return 'fretes';
  return 'resumo';
}

/** Meia-noite local de um dia AAAA-MM-DD. */
const inicioDoDia = (dia: string) =>
  new Date(`${dia}T00:00:00${offsetLocal(new Date(`${dia}T12:00:00Z`))}`);

/** O documento do e-mail da Central (`central_nfe` → `nfe`); null nos demais. */
const documentoDo = (tipo: ResumoEmailTipo) =>
  CENTRAL_EMAIL_TIPOS.find((t) => tipo === `central_${t}`) ?? null;

/** Os próximos aniversários, uma linha por pessoa (até 10, a partir de hoje). */
export function proximosAniversarios(
  aniversariantes: Aniversariante[],
  agora: Date,
) {
  const hoje = diaLocal(agora).slice(5, 10);
  const vistos = new Set<string>();
  return aniversariantes
    .filter((d) => d.aniversario)
    .filter((d) => !vistos.has(d.usuarioId) && !!vistos.add(d.usuarioId))
    .map((d) => {
      const mmdd = d.aniversario!;
      return {
        usuarioId: d.usuarioId,
        nome: d.nome,
        dia: `${mmdd.slice(3, 5)}/${mmdd.slice(0, 2)}`,
        // Ainda este ano (0) ou no próximo (1), para ordenar a partir de hoje.
        ordem: `${mmdd >= hoje ? 0 : 1}${mmdd}`,
      };
    })
    .sort((a, b) => a.ordem.localeCompare(b.ordem))
    .slice(0, 10)
    .map((a) => ({ usuarioId: a.usuarioId, nome: a.nome, dia: a.dia }));
}

/**
 * Envio automático do resumo por e-mail
 * (docs/planos/2026-12-03-resumo-por-email.md).
 *
 * A cada 5 min, por empresa com o resumo ligado e SMTP: se hoje é dia de
 * envio (dia útil, empresa aberta) e está na hora, manda a quem ainda não
 * recebeu aquele período. Hora perdida não é recuperada (`JANELA_MIN`).
 * A linha do histórico é gravada **antes** de enviar (índice único por pessoa
 * + público + período): duas instâncias da API ou um reinício no meio não
 * mandam de novo.
 */
@Injectable()
export class ResumoEmailEnvioService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ResumoEmailEnvioService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;
  /** Dia da última limpeza do histórico. */
  private limpoEm: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly mail: MailService,
    private readonly config: ResumoEmailConfigService,
    private readonly montagem: ResumoEmailMontagemService,
    private readonly emailsEnviados: EmailsEnviadosService,
    private readonly central: ResumoEmailCentralService,
    private readonly fretes: ResumoEmailFretesService,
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
    const inicio = Date.now();
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      const hoje = diaLocal(agora);
      const limpar = this.limpoEm !== hoje;
      this.limpoEm = hoje;
      for (const { id } of empresas) {
        try {
          if (limpar) await this.limparHistorico(id, agora);
          await this.varrerEmpresa(id, agora, inicio);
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

  /**
   * Apaga o histórico mais antigo que RESUMO_HISTORICO_MESES (usuário,
   * 16/12/2026), uma vez por dia: as linhas da tela e o registro de envio dos
   * e-mails da equipe. O dos e-mails a cliente fica.
   */
  private async limparHistorico(empresaId: string, agora: Date) {
    const antes = new Date(agora);
    antes.setUTCMonth(
      antes.getUTCMonth() - (await this.config.mesesDeHistorico(empresaId)),
    );
    const where = { empresaId, createdAt: { lt: antes } };
    await this.prisma.withTenant(empresaId, async (tx) => {
      // Os excluídos no dia do envio já cumpriram o papel de trava.
      await tx.resumoEmailEnvio.deleteMany({
        where: {
          empresaId,
          OR: [
            { createdAt: where.createdAt },
            {
              ocultoEm: { not: null },
              createdAt: { lt: inicioDoDia(diaLocal(agora)) },
            },
          ],
        },
      });
      await tx.emailEnviado.deleteMany({
        where: { ...where, tipo: { in: TIPOS_EQUIPE }, clienteId: null },
      });
    });
  }

  private async varrerEmpresa(empresaId: string, agora: Date, inicio: number) {
    const cfg = await this.config.ler(empresaId);
    // Antes da conferência do SMTP: o sino não depende do e-mail.
    const canceladas = await this.canceladasNovas(empresaId, cfg, agora);
    // Cada e-mail liga e desliga sozinho (04/12/2026).
    if (
      !cfg.ativo &&
      !cfg.aniversario.ativo &&
      !cfg.metas.ativo &&
      !cfg.central.ativo &&
      !cfg.central.mensal &&
      !cfg.central.canceladas.ativo &&
      !cfg.fretes.ativo
    )
      return;
    const smtp = await smtpDaEmpresa(this.parametros, empresaId);
    if (!(await this.podeEnviar(empresaId, smtp))) return;

    const { destinatarios, aniversariantes, agenda } =
      await this.prisma.withTenant(empresaId, async (tx) => {
        const destinatarios = await this.config.destinatarios(tx, empresaId);
        return {
          destinatarios,
          aniversariantes: cfg.aniversario.ativo
            ? await this.config.aniversariantes(tx, empresaId, destinatarios)
            : [],
          agenda: await carregarAgendaEnvio(tx, empresaId),
        };
      });
    // A varredura pode demorar (muitas pessoas, muitas empresas): confere o
    // relógio a cada pessoa, para não passar do horário da empresa no meio.
    const podeSair = () =>
      agenda.aberta(new Date(agora.getTime() + Date.now() - inicio));

    // Ligado ou reagendado depois da hora de hoje: só no próximo envio.
    const hoje = diaLocal(agora);
    const ligadoATempo = await this.config.ligadoATempo(empresaId, agora);
    const aTempo = (email: Parameters<typeof ligadoATempo>[0], hora: string) =>
      ligadoATempo(email, agenda.horaDoDia(hoje, hora));

    if (cfg.ativo && aTempo('resumo', cfg.hora))
      for (const dest of destinatarios) {
        if (!podeSair()) break;
        if (!cfg.publicos[dest.publico]) continue;
        const envio = envioDo(cfg, dest.publico);
        if (!envio.itens.length) continue;
        const periodo = this.config.periodoDevido(
          envio,
          cfg.hora,
          agora,
          agenda,
        );
        if (!periodo) continue;
        await this.enviar(empresaId, dest, periodo, false, smtp, () =>
          this.conteudo(
            empresaId,
            dest,
            cfg,
            'resumo',
            agora,
            referenciaDoPeriodo(periodo, agora),
          ),
        );
      }

    // Aniversário: na manhã do dia, uma vez por ano (`A2026`), a todo usuário
    // ativo com a data — uma vez por pessoa (06/12/2026).
    if (
      cfg.aniversario.ativo &&
      ligadoATempo('aniversario', cfg.aniversario.hora) &&
      dentroDaJanela(momentoLocal(agora).hora, cfg.aniversario.hora)
    )
      for (const dest of aniversariantes) {
        if (!ehAniversario(dest.aniversario, hoje)) continue;
        await this.enviar(
          empresaId,
          dest,
          `A${hoje.slice(0, 4)}`,
          false,
          smtp,
          () => this.conteudo(empresaId, dest, cfg, 'aniversario', agora),
        );
      }

    // Metas: dia do meio e últimos dias úteis (`MT2026-12-15`).
    const periodoMetas =
      cfg.metas.ativo && aTempo('metas', cfg.metas.hora)
        ? this.config.metasDevido(cfg.metas, agora, agenda)
        : null;
    if (periodoMetas)
      for (const dest of destinatarios) {
        if (!podeSair()) break;
        // Cada tipo de perfil liga o seu (usuário, 17/12/2026).
        // Sem item marcado, o e-mail sairia vazio.
        const perfil = cfg.metas.perfis[dest.publico];
        if (!perfil.ativo || !perfil.itens.length) continue;
        await this.enviar(empresaId, dest, periodoMetas, false, smtp, () =>
          this.conteudo(empresaId, dest, cfg, 'metas', agora),
        );
      }

    // Central de Notas: todo dia de envio, o que foi recebido desde o anterior.
    // Um e-mail por tipo de documento (`CXnfe2026-12-15`), a quem foi escolhido
    // para o tipo.
    for (const doc of CENTRAL_EMAIL_TIPOS) {
      const ids = cfg.central.porTipo[doc];
      const periodoCentral =
        cfg.central.ativo &&
        ids.length &&
        aTempo(`central_${doc}`, cfg.central.hora)
          ? this.config.centralDevido(cfg.central, doc, agora, agenda)
          : null;
      if (
        !periodoCentral ||
        !(await this.central.temDocumentos(empresaId, doc, agora))
      )
        continue;
      const usuarios = await this.prisma.withTenant(empresaId, (tx) =>
        this.config.usuariosDaEmpresa(tx, empresaId),
      );
      // O e-mail é o mesmo para todos: os anexos são montados uma vez só, e
      // só se alguém ainda não recebeu.
      let pronto: ReturnType<ResumoEmailCentralService['montar']> | undefined;
      for (const dest of usuarios) {
        if (!podeSair()) break;
        if (!ids.includes(dest.usuarioId)) continue;
        await this.enviar(
          empresaId,
          dest,
          periodoCentral,
          false,
          smtp,
          () => (pronto ??= this.central.montar(empresaId, doc, agora)),
        );
      }
    }

    // Central de Notas, no primeiro dia útil: o mês anterior sem lançamento no
    // ERP (`CM2026-12`). Mês todo lançado não gera e-mail.
    const periodoMensal =
      cfg.central.mensal && aTempo('central_mensal', cfg.central.hora)
        ? this.config.centralMensalDevido(cfg.central, agora, agenda)
        : null;
    if (
      periodoMensal &&
      cfg.central.usuarioIds.length &&
      (await this.central.temPendentesDoMes(empresaId, agora))
    ) {
      const usuarios = await this.prisma.withTenant(empresaId, (tx) =>
        this.config.usuariosDaEmpresa(tx, empresaId),
      );
      for (const dest of usuarios) {
        if (!podeSair()) break;
        if (!cfg.central.usuarioIds.includes(dest.usuarioId)) continue;
        await this.enviar(empresaId, dest, periodoMensal, false, smtp, () =>
          this.central.montarMensal(empresaId, agora),
        );
      }
    }

    // Canceladas na SEFAZ que já foram ao ERP: o aviso assim que se sabe e, por
    // dia de envio, o lembrete do que segue classificado. O que foi avisado hoje
    // entra no lembrete de amanhã.
    const quemCanceladas = cfg.central.canceladas.usuarioIds;
    const lembrete =
      cfg.central.canceladas.ativo &&
      quemCanceladas.length &&
      aTempo('central_cancelada', cfg.central.hora)
        ? this.config.canceladasDevido(cfg.central, agora, agenda)
        : null;
    for (const [periodo, opcoes] of [
      [
        canceladas.length ? `CCN${agora.toISOString()}` : null,
        { ids: canceladas },
      ],
      [lembrete, { avisadasAntesDe: inicioDoDia(hoje) }],
    ] as const) {
      if (!periodo) continue;
      const pronto = await this.central.montarCanceladas(empresaId, opcoes);
      if (!pronto.quantidade) continue;
      const usuarios = await this.prisma.withTenant(empresaId, (tx) =>
        this.config.usuariosDaEmpresa(tx, empresaId),
      );
      for (const dest of usuarios) {
        if (!podeSair()) break;
        if (!quemCanceladas.includes(dest.usuarioId)) continue;
        await this.enviar(empresaId, dest, periodo, false, smtp, () =>
          Promise.resolve(pronto),
        );
      }
    }

    // Fretes em atraso e com ocorrência: todo dia de envio em que houver algum
    // (`FR2026-12-15`), aos usuários escolhidos na tela.
    const periodoFretes =
      cfg.fretes.ativo && aTempo('fretes', cfg.fretes.hora)
        ? this.config.fretesDevido(cfg.fretes, agora, agenda)
        : null;
    if (periodoFretes && cfg.fretes.usuarioIds.length) {
      const faltam = await this.prisma.withTenant(empresaId, async (tx) => {
        const usuarios = await this.config.usuariosDaEmpresa(tx, empresaId);
        const foram = await tx.resumoEmailEnvio.findMany({
          where: { empresaId, periodo: periodoFretes },
          select: { usuarioId: true },
        });
        const jaFoi = new Set(foram.map((f) => f.usuarioId));
        return usuarios.filter(
          (u) =>
            cfg.fretes.usuarioIds.includes(u.usuarioId) &&
            !jaFoi.has(u.usuarioId),
        );
      });
      // O e-mail é o mesmo para todos: levantado uma vez, e só se falta alguém.
      if (faltam.length) {
        const pronto = await this.fretes.montar(empresaId, agora);
        if (pronto.pendentes)
          for (const dest of faltam) {
            if (!podeSair()) break;
            await this.enviar(empresaId, dest, periodoFretes, false, smtp, () =>
              Promise.resolve(pronto),
            );
          }
      }
    }
  }

  /**
   * Põe no sino as canceladas que ainda não tiveram aviso e devolve os ids, para
   * o e-mail. Só com a empresa aberta, como os e-mails; sem ninguém escolhido,
   * não marca nada: o aviso espera alguém ser escolhido.
   */
  private canceladasNovas(
    empresaId: string,
    cfg: ResumoEmailConfig,
    agora: Date,
  ): Promise<string[]> {
    return this.prisma.withTenant(empresaId, async (tx) => {
      await this.central.encerrarAvisos(tx, empresaId);
      const { ativo, usuarioIds } = cfg.central.canceladas;
      if (!ativo || !usuarioIds.length) return [];
      if (!(await carregarAgendaEnvio(tx, empresaId)).aberta(agora)) return [];
      const validos = (await this.config.usuariosDaEmpresa(tx, empresaId))
        .map((u) => u.usuarioId)
        .filter((id) => usuarioIds.includes(id));
      if (!validos.length) return [];
      return this.central.avisarCanceladas(tx, empresaId, validos, agora);
    });
  }

  /** O e-mail de cada tipo, pronto para enviar ou mostrar. */
  private conteudo(
    empresaId: string,
    dest: Aniversariante,
    cfg: ResumoEmailConfig,
    tipo: ResumoEmailTipo,
    agora: Date,
    referencia = agora,
  ) {
    if (tipo === 'aniversario')
      return this.montagem.montarAniversario(
        empresaId,
        dest,
        cfg.aniversario.mensagem,
      );
    const doc = documentoDo(tipo);
    if (doc) return this.central.montar(empresaId, doc, agora);
    if (tipo === 'central_mensal')
      return this.central.montarMensal(empresaId, agora);
    if (tipo === 'central_cancelada')
      return this.central.montarCanceladas(empresaId);
    if (tipo === 'fretes') return this.fretes.montar(empresaId, agora);
    if (!ehDestinatario(dest))
      throw new BadRequestException('Esta pessoa só recebe o aniversário.');
    if (tipo === 'metas')
      return this.montagem.montarMetas(
        empresaId,
        dest,
        agora,
        cfg.metas.perfis[dest.publico].itens,
      );
    return this.montagem.montar(
      empresaId,
      dest,
      envioDo(cfg, dest.publico),
      cfg.coberturaDias,
      agora,
      referencia,
    );
  }

  /**
   * Reserva a linha do período e envia. Linha que já existe = já foi (ou está
   * indo): não faz nada. `teste` grava com período próprio e vai para o
   * e-mail de quem pediu.
   */
  private async enviar(
    empresaId: string,
    dest: Aniversariante,
    periodo: string,
    teste: boolean,
    smtp: Awaited<ReturnType<typeof smtpDaEmpresa>>,
    gerar: () => Promise<{
      assunto: string;
      html: string;
      anexos: AnexoEmail[];
    }>,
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
    // Resumo e metas ficam registrados com a situação; teste e aniversário, não.
    const tipo = tipoDoPeriodo(periodo);
    const registro =
      teste || tipo === 'aniversario'
        ? null
        : {
            tipo: (documentoDo(tipo) || tipo === 'central_cancelada'
              ? 'central'
              : tipo) as EmailEnviadoTipo,
            usuarioId: dest.usuarioId,
            vendedorId: dest.vendedorId,
          };
    if (!destino) {
      if (registro)
        await this.emailsEnviados.registrarSemEmail(
          empresaId,
          registro,
          RESUMO_EMAIL_TIPO_LABEL[tipo],
        );
      return { status: 'sem_email' as const };
    }

    let leitura: { emailEnviadoId?: string; comLeitura?: boolean } = {};
    const marcar = (status: string, erro: string | null = null) =>
      this.prisma.withTenant(empresaId, (tx) =>
        tx.resumoEmailEnvio.update({
          where: { id: reserva.id },
          data: { status, erro, ...leitura },
        }),
      );
    try {
      const { assunto, html, anexos } = await gerar();
      const mensagem = {
        para: [destino],
        assunto: teste ? `[Teste] ${assunto}` : assunto,
        html,
        smtp,
        anexos,
        // Só as metas, poucos dias no mês: em todo e-mail a marca perde o efeito.
        prioritario: tipo === 'metas',
      };
      const saiu = registro
        ? await this.emailsEnviados.enviar(empresaId, registro, mensagem)
        : await this.mail.enviar(mensagem);
      if (registro && Array.isArray(saiu))
        leitura = {
          emailEnviadoId: saiu[0],
          comLeitura: await this.emailsEnviados.comLeitura(
            empresaId,
            registro.tipo,
          ),
        };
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
    const { destinatarios, aniversariantes, usuarios, agenda } =
      await this.prisma.withTenant(empresaId, async (tx) => {
        const destinatarios = await this.config.destinatarios(tx, empresaId);
        return {
          destinatarios,
          usuarios: await this.config.usuariosDaEmpresa(tx, empresaId),
          aniversariantes: await this.config.aniversariantes(
            tx,
            empresaId,
            destinatarios,
          ),
          agenda: await carregarAgendaEnvio(tx, empresaId),
        };
      });
    const agora = new Date();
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
          agenda,
        ),
        supervisor: this.config.proximo(
          config.supervisor,
          config.hora,
          agora,
          agenda,
        ),
        gerente: this.config.proximo(
          config.gerente,
          config.hora,
          agora,
          agenda,
        ),
        diretoria: this.config.proximo(
          config.diretoria,
          config.hora,
          agora,
          agenda,
        ),
        metas: config.metas.ativo
          ? this.config.proximoMetas(config.metas, agora, agenda)
          : null,
        // Todo dia de envio, como o resumo diário.
        central: config.central.ativo
          ? this.config.proximo(
              { periodicidade: 'diaria', dia: 1 },
              config.central.hora,
              agora,
              agenda,
            )
          : null,
        centralMensal: config.central.mensal
          ? this.config.proximo(
              { periodicidade: 'mensal', dia: 1 },
              config.central.hora,
              agora,
              agenda,
            )
          : null,
        centralCanceladas: config.central.canceladas.ativo
          ? this.config.proximo(
              { periodicidade: 'diaria', dia: 1 },
              config.central.hora,
              agora,
              agenda,
            )
          : null,
        fretes: config.fretes.ativo
          ? this.config.proximo(
              { periodicidade: 'diaria', dia: 1 },
              config.fretes.hora,
              agora,
              agenda,
            )
          : null,
      },
      usuarios: usuarios.map((d) => ({
        publico: d.publico,
        usuarioId: d.usuarioId,
        nome: d.nome,
        email: d.email,
      })),
      aniversario: aniversariantes.map((d) => ({
        publico: d.publico,
        usuarioId: d.usuarioId,
        nome: d.nome,
        email: d.email,
      })),
      aniversariantes: proximosAniversarios(aniversariantes, agora),
    };
  }

  private async destinatario(
    empresaId: string,
    usuarioId: string,
    publico: ResumoDestino,
    tipo: ResumoEmailTipo,
  ): Promise<Aniversariante> {
    const lista: Aniversariante[] = await this.prisma.withTenant(
      empresaId,
      (tx) =>
        tipo === 'aniversario'
          ? this.config.aniversariantes(tx, empresaId)
          : documentoDo(tipo) ||
              ['central_mensal', 'central_cancelada', 'fretes'].includes(tipo)
            ? this.config.usuariosDaEmpresa(tx, empresaId)
            : this.config.destinatarios(tx, empresaId),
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
    publico: ResumoDestino,
    tipo: ResumoEmailTipo = 'resumo',
  ): Promise<ResumoEmailPrevia> {
    const cfg = await this.config.ler(empresaId);
    const dest = await this.destinatario(empresaId, usuarioId, publico, tipo);
    const { assunto, html, anexos } = await this.conteudo(
      empresaId,
      dest,
      cfg,
      tipo,
      new Date(),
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
    publico: ResumoDestino,
    tipo: ResumoEmailTipo = 'resumo',
  ) {
    const cfg = await this.config.ler(empresaId);
    const smtp = await smtpDaEmpresa(this.parametros, empresaId);
    if (!(await this.podeEnviar(empresaId, smtp)))
      throw new BadRequestException(
        'Ligue o envio de e-mails e configure o SMTP em Administração > E-mail antes do teste.',
      );
    const dest = await this.destinatario(empresaId, usuarioId, publico, tipo);
    const eu = await this.prisma.usuario.findFirst({
      where: { id: user.id },
      select: { email: true },
    });
    if (!eu?.email)
      throw new BadRequestException('Seu usuário não tem e-mail.');
    const agora = new Date();
    const r = await this.enviar(
      empresaId,
      dest,
      // O resumo mantém a chave antiga; os outros levam o tipo (histórico).
      tipo === 'resumo'
        ? `teste:${agora.toISOString()}`
        : `teste:${tipo}:${agora.toISOString()}`,
      true,
      smtp,
      () => this.conteudo(empresaId, dest, cfg, tipo, agora),
      eu.email,
    );
    if (r?.status === 'erro')
      throw new BadRequestException(`O envio falhou: ${r.erro}`);
    return { enviadoPara: eu.email };
  }

  async historico(
    empresaId: string,
    q: ResumoEmailHistoricoQuery = {},
  ): Promise<ResumoEmailEnvio[]> {
    const ate = q.ate ?? diaLocal(new Date());
    const de =
      q.de ??
      new Date(Date.parse(`${ate}T00:00:00Z`) - 29 * 86_400_000)
        .toISOString()
        .slice(0, 10);
    return this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.resumoEmailEnvio.findMany({
        where: {
          empresaId,
          ocultoEm: null,
          createdAt: {
            gte: inicioDoDia(de),
            lt: new Date(inicioDoDia(ate).getTime() + 86_400_000),
          },
        },
        orderBy: { createdAt: 'desc' },
        take: RESUMO_EMAIL_HISTORICO_MAX,
      });
      const usuarios = await tx.usuario.findMany({
        where: { id: { in: [...new Set(linhas.map((l) => l.usuarioId))] } },
        select: { id: true, nome: true },
      });
      const nome = new Map(usuarios.map((u) => [u.id, u.nome]));
      // Vendedor aparece sempre pelo nome reduzido (usuário, 16/12/2026).
      const vendedores = await tx.vendedor.findMany({
        where: {
          empresaId,
          id: { in: [...new Set(linhas.flatMap((l) => l.vendedorId ?? []))] },
        },
        select: { id: true, nome: true, nomeReduzido: true },
      });
      const nomeVendedor = new Map(
        vendedores.map((v) => [v.id, v.nomeReduzido?.trim() || v.nome]),
      );
      const abertos = await tx.emailEnviado.findMany({
        where: {
          empresaId,
          id: { in: linhas.flatMap((l) => l.emailEnviadoId ?? []) },
          status: { in: ['aberto', 'lido', 'respondido'] },
        },
        select: { id: true, statusEm: true },
      });
      const abertoEm = new Map(abertos.map((a) => [a.id, a.statusEm]));
      return linhas.map((l) => ({
        id: l.id,
        tipo: tipoDoPeriodo(l.periodo),
        usuarioNome:
          (l.vendedorId ? nomeVendedor.get(l.vendedorId) : undefined) ??
          nome.get(l.usuarioId) ??
          null,
        publico: l.publico as ResumoDestino,
        periodo: l.periodo,
        destino: l.destino,
        status: l.status as ResumoEmailEnvio['status'],
        erro: l.erro,
        teste: l.teste,
        comLeitura: l.comLeitura,
        abertoEm:
          (l.emailEnviadoId && abertoEm.get(l.emailEnviadoId)?.toISOString()) ||
          null,
        createdAt: l.createdAt.toISOString(),
      }));
    });
  }

  /**
   * Apaga linhas do histórico (usuário, 16/12/2026). A linha é também o que
   * impede mandar duas vezes (`enviar`): a de hoje só some da tela, porque sem
   * ela a próxima varredura mandaria de novo, e sai na limpeza de amanhã.
   */
  async excluirHistorico(empresaId: string, ids: string[]) {
    const excluidos = await this.prisma.withTenant(empresaId, async (tx) => {
      const where = { empresaId, id: { in: ids }, ocultoEm: null };
      const apagados = await tx.resumoEmailEnvio.deleteMany({
        where: {
          ...where,
          OR: [
            { teste: true },
            { createdAt: { lt: inicioDoDia(diaLocal(new Date())) } },
          ],
        },
      });
      const ocultos = await tx.resumoEmailEnvio.updateMany({
        where,
        data: { ocultoEm: new Date() },
      });
      return apagados.count + ocultos.count;
    });
    return { excluidos, ignorados: ids.length - excluidos };
  }
}
