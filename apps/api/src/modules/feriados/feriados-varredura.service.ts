import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { whereEmpresaAcessivel } from '../../common/empresa/situacao-empresa';
import { HORARIO_TIMEZONE } from '../../common/horario/horario-trabalho';
import { FeriadosService } from './feriados.service';

/** Seis horas: o que importa é a virada do mês, não o minuto. */
const INTERVALO_MS = 6 * 60 * 60_000;

/** A partir de novembro (mês 11) o ano seguinte já é gerado. */
export const MES_GERA_ANO_SEGUINTE = 11;

/**
 * Anos que a varredura garante numa data: o atual sempre (empresa nova, ou
 * base que nunca gerou) e, a partir de novembro, o seguinte — para o
 * calendário de dias úteis (vencimentos, horário de atendimento) já estar
 * pronto antes da virada.
 */
export function anosAGarantir(agora: Date): number[] {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: HORARIO_TIMEZONE,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(agora);
  const ano = Number(partes.find((p) => p.type === 'year')?.value);
  const mes = Number(partes.find((p) => p.type === 'month')?.value);
  return mes >= MES_GERA_ANO_SEGUINTE ? [ano, ano + 1] : [ano];
}

/**
 * Feriados nacionais gerados sozinhos, empresa por empresa (02/12/2026).
 * Antes dependiam do botão "Gerar feriados nacionais" em cada empresa, a
 * cada ano; esquecido, o ano novo começava sem feriado nenhum. Os estaduais
 * e municipais continuam manuais.
 */
@Injectable()
export class FeriadosVarreduraService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FeriadosVarreduraService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly feriados: FeriadosService,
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
    try {
      // `empresas` é lida fora de requisição (modo sistema); os feriados têm
      // RLS e vão por `withTenant` dentro do serviço.
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null, ...whereEmpresaAcessivel() },
        select: { id: true },
      });
      for (const ano of anosAGarantir(agora)) {
        for (const { id } of empresas) {
          const criados = await this.feriados.garantirNacionaisDoAno(id, ano);
          if (criados > 0) {
            this.logger.log(
              `Feriados nacionais de ${ano} gerados para a empresa ${id}: ${criados}`,
            );
          }
        }
      }
    } catch (erro) {
      this.logger.error(`Falha na geração automática de feriados: ${erro}`);
    }
  }
}
