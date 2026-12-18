import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ParametrosService } from '../parametros/parametros.service';
import { lerFaturaSsw, mesmaTransportadora } from './fatura-email';
import { RastreioService } from './rastreio.service';

const INTERVALO_MS = 15 * 60_000;
/** Até onde a primeira leitura depois de subir a API volta. */
const DIAS_INICIAIS = 45;
/** A fatura vem com links; anexo grande (PDF) não interessa. */
const LIMITE_BYTES = 512 * 1024;
/** Nota da fatura procurada até este tempo depois da emissão. */
const DIAS_DA_NOTA = 180;
const PAUSA_MS = 2_000;
/** Quem envia as faturas das transportadoras (no-reply@sswsistemas.com.br). */
const REMETENTE_SSW = 'sswsistemas.com.br';

type Conta = { host: string; porta: number; usuario: string; senha: string };

/**
 * Lê a caixa que recebe as faturas das transportadoras e anexa a foto do
 * canhoto às notas de saída (docs/planos/2026-12-17-canhoto-email-fatura-ssw.md).
 *
 * Só leitura: nada é apagado nem marcado como lido. A busca já pede ao
 * servidor só as mensagens do SSW (remetente), e da mensagem nada é guardado:
 * só a foto, na nota a que ela pertence.
 */
@Injectable()
export class FaturaEmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FaturaEmailService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;
  /** Até onde cada caixa já foi lida. Perder é inofensivo: relê e nada muda. */
  private readonly lidoAte = new Map<string, { caixa: string; uid: number }>();
  private readonly ultimoErro = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
    private readonly rastreio: RastreioService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        try {
          const conta = await this.conta(id);
          if (conta) await this.ler(id, conta);
          this.ultimoErro.delete(id);
        } catch (e) {
          // Uma vez por erro: a cada 15 minutos, encheria o log.
          const msg = e instanceof Error ? e.message : String(e);
          if (this.ultimoErro.get(id) !== msg) {
            this.logger.warn(`Caixa das faturas de frete (${id}): ${msg}`);
          }
          this.ultimoErro.set(id, msg);
        }
      }
    } catch (e) {
      this.logger.error(`Falha na leitura das faturas de frete: ${String(e)}`);
    } finally {
      this.rodando = false;
    }
  }

  private async conta(empresaId: string): Promise<Conta | null> {
    const p = this.parametros;
    if (!(await p.obterBoolean(empresaId, 'FRETE_EMAIL_ATIVO', false))) {
      return null;
    }
    const host = (await p.obterTexto(empresaId, 'FRETE_EMAIL_HOST'))?.trim();
    const usuario = (
      await p.obterTexto(empresaId, 'FRETE_EMAIL_USUARIO')
    )?.trim();
    const senha = await p.obterTexto(empresaId, 'FRETE_EMAIL_SENHA');
    if (!host || !usuario || !senha) return null;
    const porta = await p.obterNumero(empresaId, 'FRETE_EMAIL_PORTA', 993);
    return { host, porta: porta || 993, usuario, senha };
  }

  private async ler(empresaId: string, conta: Conta) {
    const direta = conta.porta === 993;
    const cliente = new ImapFlow({
      host: conta.host,
      port: conta.porta,
      secure: direta,
      // Fora da 993, a senha só vai depois de a conexão ser cifrada.
      ...(direta ? {} : { doSTARTTLS: true }),
      auth: { user: conta.usuario, pass: conta.senha },
      logger: false,
      connectionTimeout: 20_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000,
    });
    // Sem ouvinte, uma queda de conexão derrubaria a API.
    cliente.on('error', () => undefined);
    try {
      await cliente.connect();
      await cliente.mailboxOpen('INBOX', { readOnly: true });
      const validade = cliente.mailbox ? cliente.mailbox.uidValidity : 0;
      const caixa = `${conta.host}|${conta.usuario}|${validade}`;
      const antes = this.lidoAte.get(empresaId);
      let ate = antes?.caixa === caixa ? antes.uid : 0;
      const achadas = await cliente.search(
        {
          from: REMETENTE_SSW,
          ...(ate
            ? { uid: `${ate + 1}:*` }
            : { since: new Date(Date.now() - DIAS_INICIAIS * 86_400_000) }),
        },
        { uid: true },
      );
      if (!achadas) throw new Error('a busca na caixa falhou');
      // `n:*` sempre devolve a última mensagem, mesmo já lida.
      const novas = achadas.filter((uid) => uid > ate).sort((a, b) => a - b);
      for (const uid of novas) {
        const m = await cliente.fetchOne(
          String(uid),
          { uid: true, source: { maxLength: LIMITE_BYTES } },
          { uid: true },
        );
        const fatura =
          m && m.source ? lerFaturaSsw(m.source.toString('latin1')) : null;
        if (fatura) await this.anexar(empresaId, fatura);
        ate = Math.max(ate, uid);
        this.lidoAte.set(empresaId, { caixa, uid: ate });
      }
    } finally {
      cliente.close();
    }
  }

  /**
   * Cada linha da fatura vai para a nota de saída com aquele número e aquela
   * transportadora. Mais de uma, ou nenhuma, não anexa: na dúvida, nada.
   */
  async anexar(
    empresaId: string,
    fatura: NonNullable<ReturnType<typeof lerFaturaSsw>>,
  ) {
    const desde = new Date(Date.now() - DIAS_DA_NOTA * 86_400_000);
    for (const { nf, link } of fatura.comprovantes) {
      const candidatas = await this.prisma.withTenant(empresaId, (tx) =>
        tx.notaSaida.findMany({
          where: {
            empresaId,
            deletedAt: null,
            numero: { in: [nf, nf.padStart(6, '0'), nf.padStart(9, '0')] },
            dtEmissao: { gte: desde },
            transportadoraNome: { not: null },
          },
          select: { id: true, transportadoraNome: true, entregaCanhoto: true },
        }),
      );
      const daTransportadora = candidatas.filter((n) =>
        mesmaTransportadora(fatura.transportadora, n.transportadoraNome),
      );
      if (daTransportadora.length !== 1) continue;
      const [nota] = daTransportadora;
      if (nota.entregaCanhoto) continue;
      await this.rastreio.anexarCanhotoDoLink(
        empresaId,
        { id: nota.id, origem: 'venda' },
        link,
      );
      await new Promise((ok) => setTimeout(ok, PAUSA_MS));
    }
  }
}
