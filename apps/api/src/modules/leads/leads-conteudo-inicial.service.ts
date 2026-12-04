import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  criarConteudoInicialLeads,
  PARAM_CONTEUDO_INICIAL,
} from './conteudo-inicial-leads';

/**
 * Ao subir a API, cria as cadências e etiquetas iniciais nas empresas que
 * ainda não receberam (sem a marca `LEAD_CONTEUDO_INICIAL`) — é o caminho da
 * empresa criada pelo seed, que não pode importar de `src/`. Quem já recebeu
 * não recebe de novo, mesmo que tenha excluído tudo.
 */
@Injectable()
export class LeadsConteudoInicialService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LeadsConteudoInicialService.name);

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    void this.garantir();
  }

  async garantir() {
    try {
      const empresas = await this.prisma.empresa.findMany({
        where: { deletedAt: null },
        select: { id: true },
      });
      for (const { id } of empresas) {
        const criou = await this.prisma.withTenant(id, async (tx) => {
          const marca = await tx.parametroEmpresa.findFirst({
            where: { empresaId: id, parametro: PARAM_CONTEUDO_INICIAL },
            select: { id: true },
          });
          if (marca) return false;
          await criarConteudoInicialLeads(tx, id);
          return true;
        });
        if (criou)
          this.logger.log(
            `Cadências e etiquetas iniciais de leads criadas na empresa ${id}`,
          );
      }
    } catch (e) {
      this.logger.error(`Conteúdo inicial de leads: ${(e as Error).message}`);
    }
  }
}
