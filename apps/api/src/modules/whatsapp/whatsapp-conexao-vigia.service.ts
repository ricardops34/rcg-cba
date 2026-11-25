import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { WhatsappProviderService } from './providers/whatsapp-provider.service';
import { WhatsappSessaoService } from './whatsapp-sessao.service';

/** Espera depois da subida da API: o gateway pode estar subindo junto. */
const ESPERA_INICIAL_MS = 30_000;
/** Nova tentativa para quem falhou na subida (gateway ainda fora do ar). */
const NOVA_TENTATIVA_MS = 5 * 60_000;
/** Conferência periódica do estado real no gateway. */
const INTERVALO_MS = 10 * 60_000;

export const AVISO_RECONECTAR =
  'A conexão com o WhatsApp caiu e não voltou sozinha. Reconecte pela tela de Atendimento.';

/**
 * Vigia das instâncias de WhatsApp — o sistema se corrige sozinho, e o que
 * ele não consegue corrigir aparece como **desconectado** para o vendedor
 * saber que precisa reconectar (decisão do usuário, 25/11/2026: "preciso que
 * o sistema me ajude; se eu tiver que trabalhar para ele não resolve").
 *
 * 1. **Na subida da API** (todo deploy ou update da stack): reenvia o
 *    webhook atual a cada instância conectada. O gateway guarda o endereço da
 *    conexão; sem isto, corrigir o endereço na stack só valia para quem
 *    reconectasse (visto em 11/2026, com a "}" sobrando no domínio).
 * 2. **A cada 10 minutos**: confere no gateway quem o sistema acha
 *    conectado. Fora do ar em duas conferências seguidas (a primeira pode ser
 *    oscilação), grava "desconectada" com o aviso — em vez de a
 *    tela mostrar "conectado" com nada chegando.
 *
 * Instância fora do ar nunca recebe o connect: parada, ele subiria um cliente
 * novo pedindo QR.
 */
@Injectable()
export class WhatsappConexaoVigiaService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WhatsappConexaoVigiaService.name);
  private readonly timers: NodeJS.Timeout[] = [];
  /** Fora do ar na conferência anterior: na segunda seguida, desconecta. */
  private readonly suspeitas = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly provedores: WhatsappProviderService,
    private readonly sessoes: WhatsappSessaoService,
  ) {}

  onModuleInit() {
    // Testes e scripts não sobem a vigia.
    if (process.env.NODE_ENV === 'test') return;
    const agendar = (fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref();
      this.timers.push(t);
    };
    agendar(() => {
      void this.varrer({ reenviarWebhook: true }).then((falhas) => {
        if (falhas > 0) {
          agendar(
            () => void this.varrer({ reenviarWebhook: true }),
            NOVA_TENTATIVA_MS,
          );
        }
      });
    }, ESPERA_INICIAL_MS);
    const periodico = setInterval(
      () => void this.varrer({ reenviarWebhook: false }),
      INTERVALO_MS,
    );
    periodico.unref();
    this.timers.push(periodico);
  }

  onModuleDestroy() {
    for (const t of this.timers) clearTimeout(t);
  }

  /**
   * Uma passada por todas as instâncias marcadas como conectadas. Devolve
   * quantas falharam por erro do gateway (para a nova tentativa da subida).
   */
  async varrer(opcoes: { reenviarWebhook: boolean }): Promise<number> {
    let falhas = 0;
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id: empresaId } of empresas) {
        const sessoes = await this.prisma.withTenant(empresaId, (tx) =>
          tx.whatsappSessao.findMany({
            where: {
              empresaId,
              status: 'conectada',
              transporte: 'evolution_go',
              instanciaExterna: { not: null },
            },
            select: { id: true },
          }),
        );
        for (const { id: sessaoId } of sessoes) {
          const ok = await this.conferir(empresaId, sessaoId, opcoes);
          if (!ok) falhas += 1;
        }
      }
    } catch (erro) {
      this.logger.error(
        `Falha na vigia das conexões de WhatsApp: ${erro instanceof Error ? erro.message : String(erro)}`,
      );
    }
    return falhas;
  }

  /**
   * Confere uma instância. `false` = gateway inalcançável (tenta de novo
   * depois, sem mexer no estado — a queda pode ser do gateway, não do
   * aparelho).
   */
  async conferir(
    empresaId: string,
    sessaoId: string,
    opcoes: { reenviarWebhook: boolean },
  ): Promise<boolean> {
    // `estadoConexao`, nunca `pareamento`: este pede QR quando a instância não
    // está conectada, e isso pode subir um segundo cliente no gateway.
    let estado: 'conectada' | 'desconectada' | null;
    try {
      estado = await this.provedores.estadoConexao(empresaId, sessaoId);
    } catch (erro) {
      this.logger.warn(
        `Vigia: gateway não respondeu sobre a sessão ${sessaoId}: ` +
          `${erro instanceof Error ? erro.message : String(erro)}`,
      );
      return false;
    }
    if (estado === null) return true; // transporte sem leitura de estado

    if (estado !== 'conectada') {
      // Uma leitura só pode ser a oscilação que o gateway resolve sozinho
      // ("Reconnecting" por segundos): marca na segunda conferência seguida.
      if (this.suspeitas.has(sessaoId)) {
        this.suspeitas.delete(sessaoId);
        await this.marcarDesconectada(empresaId, sessaoId, AVISO_RECONECTAR);
      } else {
        this.suspeitas.add(sessaoId);
      }
      return true;
    }
    this.suspeitas.delete(sessaoId);
    if (!opcoes.reenviarWebhook) return true;

    try {
      await this.provedores.atualizarWebhook(empresaId, sessaoId);
      return true;
    } catch (erro) {
      // Conectada, mas sem como receber: para o vendedor, é desconectada —
      // com o motivo (ex.: endereço do webhook inválido na API).
      const motivo = erro instanceof Error ? erro.message : String(erro);
      await this.marcarDesconectada(
        empresaId,
        sessaoId,
        `Não foi possível configurar o recebimento de mensagens: ${motivo}`,
      );
      return true;
    }
  }

  private async marcarDesconectada(
    empresaId: string,
    sessaoId: string,
    motivo: string,
  ) {
    this.logger.warn(
      `Vigia: sessão ${sessaoId} marcada desconectada — ${motivo}`,
    );
    await this.sessoes.registrarEstado(empresaId, sessaoId, {
      status: 'desconectada',
      numero: null,
      erro: motivo,
    });
  }
}
