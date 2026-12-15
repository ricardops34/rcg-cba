import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { pessoasDaEmpresa } from '../../common/usuarios/aniversario';
import {
  ANIVERSARIANTES_JANELA_DIAS,
  type Aniversariante,
} from '@plataforma/contracts';

/**
 * Cartão da tela inicial: usuários, vendedores e quem não usa o sistema, pelo
 * cadastro de Aniversariantes. O ano não sai daqui.
 */
@Injectable()
export class AniversariantesService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(empresaId: string): Promise<Aniversariante[]> {
    const pessoas = await this.prisma.withTenant(empresaId, (tx) =>
      tx.aniversariante.findMany({
        where: pessoasDaEmpresa(empresaId),
        select: {
          id: true,
          nome: true,
          dia: true,
          mes: true,
          usuario: { select: { nome: true } },
          vendedor: { select: { nome: true } },
        },
      }),
    );

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    return pessoas
      .map(({ id, nome, dia, mes, usuario, vendedor }) => {
        // Próxima ocorrência: este ano, ou o ano que vem se já passou. É o
        // que faz dezembro→janeiro funcionar sem caso especial.
        const proxima = new Date(hoje.getFullYear(), mes - 1, dia);
        if (proxima < hoje)
          proxima.setFullYear(hoje.getFullYear() + 1, mes - 1, dia);
        return {
          id,
          nome: usuario?.nome ?? vendedor?.nome ?? nome ?? '',
          dia,
          mes,
          emDias: Math.round((proxima.getTime() - hoje.getTime()) / 86_400_000),
        };
      })
      .filter((a) => a.emDias <= ANIVERSARIANTES_JANELA_DIAS)
      .sort((a, b) => a.emDias - b.emDias || a.nome.localeCompare(b.nome));
  }
}
