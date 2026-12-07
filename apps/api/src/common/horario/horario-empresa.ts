import {
  HORARIO_COMERCIAL_PADRAO,
  type UsuarioHorario,
} from '@plataforma/contracts';
import type { TenantTx } from '../prisma/prisma.service';

/**
 * O horário de atendimento da empresa (Administração > Empresas). Sem nenhum
 * cadastrado, o comercial: segunda a sexta, 08:00–18:00.
 */
export async function carregarHorarioEmpresa(
  tx: TenantTx,
  empresaId: string,
): Promise<UsuarioHorario[]> {
  const faixas = await tx.empresaHorarioAtendimento.findMany({
    where: { empresaId },
    select: { diaSemana: true, horaInicio: true, horaFim: true },
    orderBy: [{ diaSemana: 'asc' }, { horaInicio: 'asc' }],
  });
  return faixas.length ? faixas : HORARIO_COMERCIAL_PADRAO;
}
