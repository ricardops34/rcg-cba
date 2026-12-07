import { z } from "zod";
import { HORARIO_COMERCIAL_PADRAO, usuarioHorarioSchema } from "./usuario-horario";

/**
 * Horário de atendimento da **empresa**, por dia da semana (07/12/2026). Um dia
 * pode ter mais de uma faixa (manhã e tarde). É o que a IA informa ao cliente e
 * o que limita o envio do resumo e das metas por e-mail. Não confundir com o
 * horário de trabalho do usuário, que barra o acesso.
 */
export const empresaHorariosSchema = z
  .object({ horarios: z.array(usuarioHorarioSchema).min(1, "Marque ao menos um dia").max(14) })
  .refine((v) => v.horarios.every((h) => h.horaInicio < h.horaFim), {
    message: "A hora final deve ser maior que a inicial",
    path: ["horarios"],
  })
  .refine(
    (v) =>
      v.horarios.every((a, i) =>
        v.horarios.every(
          (b, j) =>
            i === j ||
            a.diaSemana !== b.diaSemana ||
            a.horaFim <= b.horaInicio ||
            b.horaFim <= a.horaInicio,
        ),
      ),
    { message: "Há faixas sobrepostas no mesmo dia", path: ["horarios"] },
  );
export type EmpresaHorarios = z.infer<typeof empresaHorariosSchema>;

export const EMPRESA_HORARIOS_EXAMPLE: EmpresaHorarios = { horarios: HORARIO_COMERCIAL_PADRAO };
