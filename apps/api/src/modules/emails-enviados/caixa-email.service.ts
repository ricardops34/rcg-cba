import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import {
  EMAIL_ENVIADO_TIPO_LABEL,
  type EmailEnviadoStatus,
  type EmailEnviadoTipo,
  type EmailLeituraTesteResultado,
} from '@plataforma/contracts';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  registrarNotificacao,
  usuarioDoVendedor,
} from '../notificacoes/registrar-notificacao';
import { ParametrosService } from '../parametros/parametros.service';
import { classificarMensagem, type RetornoEmail } from './caixa-classificador';
import { contaDaCaixa, leituraAtiva, type ContaCaixa } from './leitura-caixa';

const INTERVALO_MS = 5 * 60_000;
/** Até onde a primeira passagem depois de subir a API volta. */
const DIAS_INICIAIS = 15;
/** Do começo da mensagem; anexo de resposta não interessa. */
const LIMITE_BYTES = 256 * 1024;

/** De que situação cada retorno pode partir: nunca volta atrás. */
const PARTE_DE: Record<RetornoEmail['situacao'], EmailEnviadoStatus[]> = {
  devolvido: ['enviado', 'aberto'],
  // A devolução pode ser de um encaminhamento do cliente; a leitura corrige.
  lido: ['enviado', 'aberto', 'devolvido'],
  respondido: ['enviado', 'aberto', 'devolvido', 'lido'],
};

/**
 * Lê a caixa da conta que envia os e-mails e atualiza a situação dos envios:
 * devolvido, lido (recibo) e respondido. Só leitura: nada é apagado nem marcado
 * como lido na caixa, e só o que se liga a um envio da empresa é gravado.
 */
@Injectable()
export class CaixaEmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CaixaEmailService.name);
  private timer: NodeJS.Timeout | null = null;
  private rodando = false;
  /** Até onde cada caixa já foi lida. Perder é inofensivo: relê e nada muda. */
  private readonly lidoAte = new Map<string, { caixa: string; uid: number }>();
  private readonly ultimoErro = new Map<string, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly parametros: ParametrosService,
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
          if (!(await leituraAtiva(this.parametros, id))) continue;
          const conta = await contaDaCaixa(this.parametros, id);
          if (conta) await this.ler(id, conta);
          this.ultimoErro.delete(id);
        } catch (e) {
          // Uma vez por erro: a cada 5 minutos, encheria o log.
          const msg = descreverErro(e);
          if (this.ultimoErro.get(id) !== msg)
            this.logger.warn(`Leitura da caixa de e-mail (${id}): ${msg}`);
          this.ultimoErro.set(id, msg);
        }
      }
    } catch (e) {
      this.logger.error(`Falha na leitura das caixas de e-mail: ${String(e)}`);
    } finally {
      this.rodando = false;
    }
  }

  /** Abre a caixa só para leitura e fecha no fim, dando certo ou não. */
  private async comCaixa<T>(
    conta: ContaCaixa,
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

  private ler(empresaId: string, conta: ContaCaixa) {
    return this.comCaixa(conta, async (cliente) => {
      const validade = cliente.mailbox ? cliente.mailbox.uidValidity : 0;
      const caixa = `${conta.host}|${conta.usuario}|${validade}`;
      const antes = this.lidoAte.get(empresaId);
      let ate = antes?.caixa === caixa ? antes.uid : 0;
      const achadas = await cliente.search(
        ate
          ? { uid: `${ate + 1}:*` }
          : { since: new Date(Date.now() - DIAS_INICIAIS * 86_400_000) },
        { uid: true },
      );
      if (!achadas) throw new Error('a busca na caixa falhou');
      // `n:*` sempre devolve a última mensagem, mesmo já lida.
      const novas = achadas.filter((uid) => uid > ate).sort((a, b) => a - b);
      for (const uid of novas) {
        const m = await cliente.fetchOne(
          String(uid),
          {
            uid: true,
            internalDate: true,
            source: { maxLength: LIMITE_BYTES },
          },
          { uid: true },
        );
        const retorno =
          m && m.source ? classificarMensagem(m.source.toString('utf8')) : null;
        if (retorno)
          await this.aplicar(
            empresaId,
            retorno,
            m && m.internalDate ? new Date(m.internalDate) : new Date(),
            conta.endereco,
          );
        ate = uid;
        this.lidoAte.set(empresaId, { caixa, uid: ate });
      }
    });
  }

  /** Grava o retorno nos envios a que ele se refere. */
  async aplicar(
    empresaId: string,
    r: RetornoEmail,
    quando: Date,
    caixa: string,
  ) {
    if (!r.ids.length) return;
    await this.prisma.withTenant(empresaId, async (tx) => {
      const linhas = await tx.emailEnviado.findMany({
        where: { empresaId, messageId: { in: r.ids } },
        include: { cliente: { select: { razaoSocial: true } } },
      });
      for (const d of r.destinatarios) {
        for (const l of linhasDoDestinatario(linhas, r.situacao, d, caixa)) {
          // Condicional: com duas réplicas da API, só uma avisa.
          const { count } = await tx.emailEnviado.updateMany({
            where: {
              empresaId,
              id: l.id,
              status: { in: PARTE_DE[r.situacao] },
            },
            data: {
              status: r.situacao,
              statusEm: quando,
              erro: d.motivo ?? null,
            },
          });
          if (!count || r.situacao !== 'devolvido' || !l.clienteId) continue;
          const avisar = new Set([
            await usuarioDoVendedor(tx, empresaId, l.vendedorId),
            l.autorId,
          ]);
          for (const usuarioId of avisar) {
            if (!usuarioId) continue;
            await registrarNotificacao(tx, {
              empresaId,
              usuarioId,
              tipo: 'email_devolvido',
              titulo: `E-mail devolvido: ${l.cliente?.razaoSocial ?? l.destino}`,
              descricao: `${EMAIL_ENVIADO_TIPO_LABEL[l.tipo as EmailEnviadoTipo]} para ${l.destino}. ${(d.motivo ?? '').split(' (')[0]}.`,
              rota: `/comercial/posicao-cliente/${l.clienteId}?aba=emails`,
              referenciaId: l.id,
              ocorridaEm: quando,
            });
          }
        }
      }
    });
  }

  /** Testa com o que está gravado, mesmo com a leitura desligada. */
  async testar(empresaId: string): Promise<EmailLeituraTesteResultado> {
    const conta = await contaDaCaixa(this.parametros, empresaId);
    if (!conta)
      throw new ConflictException(
        'A leitura usa o usuário e a senha do envio: preencha os dois e salve antes de testar.',
      );
    try {
      const mensagens = await this.comCaixa(conta, (c) =>
        Promise.resolve(c.mailbox ? c.mailbox.exists : 0),
      );
      return {
        caixa: conta.endereco,
        mensagens,
        remetenteDiferente:
          conta.remetente && conta.remetente !== conta.endereco
            ? conta.remetente
            : null,
      };
    } catch (e) {
      throw new BadGatewayException(
        `Não foi possível ler a caixa em ${conta.host}:${conta.porta}: ${descreverErro(e)}`,
      );
    }
  }
}

/**
 * De quem é o retorno. Sem casar o endereço (apelido, encaminhamento), só vale
 * se não houver dúvida: um destinatário só, ou uma resposta, que é do cliente
 * inteiro. Colega respondendo na mesma conversa não é resposta do cliente.
 */
export function linhasDoDestinatario<T extends { destino: string | null }>(
  linhas: T[],
  situacao: RetornoEmail['situacao'],
  { enderecos }: { enderecos: string[] },
  caixa: string,
): T[] {
  for (const e of enderecos) {
    const iguais = linhas.filter((l) => l.destino?.toLowerCase() === e);
    if (iguais.length) return iguais;
  }
  if (situacao === 'respondido') {
    const dominio = caixa.slice(caixa.indexOf('@'));
    return enderecos.some((e) => e.endsWith(dominio)) ? [] : linhas;
  }
  return linhas.length === 1 ? linhas : [];
}

function descreverErro(e: unknown) {
  const erro = e as Error & {
    authenticationFailed?: boolean;
    responseText?: string;
  };
  if (erro.authenticationFailed) return 'usuário ou senha recusados';
  return (erro.responseText || erro.message || String(e)).slice(0, 300);
}
