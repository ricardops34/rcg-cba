import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import { ObjetivosService } from './objetivos.service';

const INTERVALO_MS = 10 * 60_000;

/** Hora local a partir da qual o dia 1 copia as metas. */
export const HORA_COPIA = 1;

/**
 * Mês que deve receber a cópia agora, ou null fora do dia 1 (das 01:00 em
 * diante). Vale o dia inteiro, e não só a uma da manhã: se a API estiver
 * reiniciando nessa hora, a próxima passada resolve. Depois do dia 1 não copia
 * mais — a tela tem o "Copiar período".
 */
export function mesDaCopiaAutomatica(
  agora: Date,
): { mes: number; ano: number } | null {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: HORARIO_TIMEZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(agora);
  const ler = (tipo: string) =>
    Number(partes.find((p) => p.type === tipo)?.value);
  if (ler('day') !== 1 || ler('hour') < HORA_COPIA) return null;
  return { mes: ler('month'), ano: ler('year') };
}

/**
 * Cópia automática dos objetivos na virada do mês (16/12/2026): quem ainda não
 * tem meta no mês repete a do mês anterior, sem reajuste.
 */
@Injectable()
export class ObjetivosVarreduraService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ObjetivosVarreduraService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly objetivos: ObjetivosService,
  ) {}

  onModuleInit() {
    void this.varrer();
    this.timer = setInterval(() => void this.varrer(), INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async varrer(agora = new Date()) {
    const destino = mesDaCopiaAutomatica(agora);
    if (!destino) return;
    try {
      // `empresas` é lida fora de requisição (modo sistema); os objetivos têm
      // RLS e vão por `withTenant` dentro do serviço.
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const { id } of empresas) {
        // Uma empresa com problema não pode deixar as outras sem meta.
        try {
          const copiados = await this.objetivos.copiarAutomatico(id, destino);
          if (copiados > 0) {
            this.logger.log(
              `Objetivos de ${destino.mes}/${destino.ano} copiados do mês anterior para a empresa ${id}: ${copiados}`,
            );
          }
        } catch (erro) {
          this.logger.error(
            `Falha na cópia automática de objetivos da empresa ${id}: ${erro}`,
          );
        }
      }
    } catch (erro) {
      this.logger.error(`Falha na cópia automática de objetivos: ${erro}`);
    }
  }
}
