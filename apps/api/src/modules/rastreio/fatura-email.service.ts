import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import type { CaixaFaturasTeste } from '@plataforma/contracts';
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
/** O teste lê só as mensagens mais recentes. */
const TESTE_MAX_MENSAGENS = 10;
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
          const ativa = await this.parametros.obterBoolean(
            id,
            'FRETE_EMAIL_ATIVO',
            false,
          );
          const conta = ativa ? await this.conta(id) : null;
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
    const host = (await p.obterTexto(empresaId, 'FRETE_EMAIL_HOST'))?.trim();
    const usuario = (
      await p.obterTexto(empresaId, 'FRETE_EMAIL_USUARIO')
    )?.trim();
    const senha = await p.obterTexto(empresaId, 'FRETE_EMAIL_SENHA');
    if (!host || !usuario || !senha) return null;
    const porta = await p.obterNumero(empresaId, 'FRETE_EMAIL_PORTA', 993);
    return { host, porta: porta || 993, usuario, senha };
  }

  /** Abre a caixa só para leitura e fecha no fim, dando certo ou não. */
  private async comCaixa<T>(
    conta: Conta,
    fn: (cliente: ImapFlow) => Promise<T>,
  ): Promise<T> {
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
      return await fn(cliente);
    } finally {
      cliente.close();
    }
  }

  /** As mensagens do SSW desde a data, ou depois do último uid lido. */
  private async buscar(cliente: ImapFlow, ate: number, dias: number) {
    const achadas = await cliente.search(
      {
        from: REMETENTE_SSW,
        ...(ate
          ? { uid: `${ate + 1}:*` }
          : { since: new Date(Date.now() - dias * 86_400_000) }),
      },
      { uid: true },
    );
    if (!achadas) throw new Error('a busca na caixa falhou');
    // `n:*` sempre devolve a última mensagem, mesmo já lida.
    return achadas.filter((uid) => uid > ate).sort((a, b) => a - b);
  }

  private async fatura(cliente: ImapFlow, uid: number) {
    const m = await cliente.fetchOne(
      String(uid),
      { uid: true, source: { maxLength: LIMITE_BYTES } },
      { uid: true },
    );
    return m && m.source ? lerFaturaSsw(m.source.toString('latin1')) : null;
  }

  private ler(empresaId: string, conta: Conta) {
    return this.comCaixa(conta, async (cliente) => {
      const validade = cliente.mailbox ? cliente.mailbox.uidValidity : 0;
      const caixa = `${conta.host}|${conta.usuario}|${validade}`;
      const antes = this.lidoAte.get(empresaId);
      let ate = antes?.caixa === caixa ? antes.uid : 0;
      for (const uid of await this.buscar(cliente, ate, DIAS_INICIAIS)) {
        const fatura = await this.fatura(cliente, uid);
        if (fatura) await this.anexar(empresaId, fatura);
        ate = Math.max(ate, uid);
        this.lidoAte.set(empresaId, { caixa, uid: ate });
      }
    });
  }

  /**
   * Confere a caixa com o que está gravado, sem baixar foto nem anexar: quantas
   * faturas do SSW há nos últimos dias e quantas notas delas a plataforma
   * reconhece. Vale mesmo com a leitura desligada, para testar antes de ligar.
   */
  async testar(empresaId: string): Promise<CaixaFaturasTeste> {
    const conta = await this.conta(empresaId);
    if (!conta) {
      throw new ConflictException(
        'Preencha o servidor, o usuário e a senha da caixa e salve antes de testar.',
      );
    }
    try {
      return await this.comCaixa(conta, async (cliente) => {
        const uids = await this.buscar(cliente, 0, DIAS_INICIAIS);
        const r: CaixaFaturasTeste = {
          caixa: conta.usuario,
          dias: DIAS_INICIAIS,
          mensagens: uids.length,
          faturas: 0,
          comprovantes: 0,
          notasEncontradas: 0,
          jaComCanhoto: 0,
        };
        // As mais recentes bastam para mostrar que funciona.
        for (const uid of uids.slice(-TESTE_MAX_MENSAGENS)) {
          const fatura = await this.fatura(cliente, uid);
          if (!fatura) continue;
          r.faturas += 1;
          r.comprovantes += fatura.comprovantes.length;
          for (const { nf } of fatura.comprovantes) {
            const nota = await this.notaDaLinha(empresaId, fatura, nf);
            if (!nota) continue;
            r.notasEncontradas += 1;
            if (nota.entregaCanhoto) r.jaComCanhoto += 1;
          }
        }
        return r;
      });
    } catch (e) {
      const erro = e as Error & { authenticationFailed?: boolean };
      throw new BadGatewayException(
        `Não foi possível ler a caixa em ${conta.host}:${conta.porta}: ${
          erro.authenticationFailed
            ? 'usuário ou senha recusados'
            : (erro.message || String(e)).slice(0, 300)
        }`,
      );
    }
  }

  /** A nota de saída da linha: o número e a transportadora, e só uma. */
  private async notaDaLinha(
    empresaId: string,
    fatura: NonNullable<ReturnType<typeof lerFaturaSsw>>,
    nf: string,
  ) {
    const desde = new Date(Date.now() - DIAS_DA_NOTA * 86_400_000);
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
    return daTransportadora.length === 1 ? daTransportadora[0] : null;
  }

  /**
   * Cada linha da fatura vai para a nota de saída com aquele número e aquela
   * transportadora. Mais de uma, ou nenhuma, não anexa: na dúvida, nada.
   */
  async anexar(
    empresaId: string,
    fatura: NonNullable<ReturnType<typeof lerFaturaSsw>>,
  ) {
    for (const { nf, link } of fatura.comprovantes) {
      const nota = await this.notaDaLinha(empresaId, fatura, nf);
      if (!nota || nota.entregaCanhoto) continue;
      await this.rastreio.anexarCanhotoDoLink(
        empresaId,
        { id: nota.id, origem: 'venda' },
        link,
      );
      await new Promise((ok) => setTimeout(ok, PAUSA_MS));
    }
  }
}
