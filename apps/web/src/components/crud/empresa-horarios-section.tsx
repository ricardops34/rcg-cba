"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import {
  DIAS_SEMANA,
  HORARIO_COMERCIAL_PADRAO,
  empresaHorariosSchema,
  type EmpresaHorarios,
  type UsuarioHorario,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldDescription } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/**
 * Horário de atendimento da empresa, até duas faixas por dia (manhã e tarde).
 * Vive dentro do <form> da empresa e salva à parte, como o horário do usuário.
 */
export function EmpresaHorariosSection({ empresaId }: { empresaId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["empresas", empresaId, "horarios"];
  const { data } = useQuery({
    queryKey,
    queryFn: () => apiFetch<EmpresaHorarios>(`/empresas/${empresaId}/horarios`),
  });
  const [rascunho, setRascunho] = useState<UsuarioHorario[] | null>(null);
  const horarios = rascunho ?? data?.horarios;

  const salvar = useMutation({
    mutationFn: (body: EmpresaHorarios) =>
      apiFetch<EmpresaHorarios>(`/empresas/${empresaId}/horarios`, { method: "PUT", body }),
    onSuccess: (salvo) => {
      queryClient.setQueryData(queryKey, salvo);
      void queryClient.invalidateQueries({ queryKey: ["resumo-email"] });
      setRascunho(null);
      toast.success("Horário de atendimento salvo.");
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Erro ao salvar o horário."),
  });

  if (!horarios) return null;

  const trocarDia = (dia: number, faixas: UsuarioHorario[]) =>
    setRascunho([...horarios.filter((h) => h.diaSemana !== dia), ...faixas]);

  const onSalvar = () => {
    const r = empresaHorariosSchema.safeParse({ horarios });
    if (!r.success) {
      toast.error(r.error.issues[0]?.message ?? "Confira os horários.");
      return;
    }
    salvar.mutate(r.data);
  };

  return (
    <div className="rounded-lg border p-3">
      <span className="flex items-center gap-2 text-sm font-medium">
        <CalendarClock className="size-4" />
        Horário de atendimento
      </span>
      <FieldDescription className="pt-2">
        O resumo e o acompanhamento de metas por e-mail só saem dentro deste horário, em dias úteis.
        É também o horário que a IA informa no atendimento. Os feriados ficam em Administração &gt;
        Feriados.
      </FieldDescription>

      <div className="space-y-2 pt-3">
        {DIAS_SEMANA.map(({ valor, nome }) => {
          const faixas = horarios.filter((h) => h.diaSemana === valor);
          return (
            <div key={valor} className="flex flex-wrap items-center gap-2">
              <label className="flex w-36 cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={faixas.length > 0}
                  onCheckedChange={(v) =>
                    trocarDia(
                      valor,
                      v === true
                        ? [{ diaSemana: valor, horaInicio: "08:00", horaFim: "18:00" }]
                        : [],
                    )
                  }
                />
                {nome}
              </label>
              {faixas.map((f, i) => {
                const mudar = (m: Partial<UsuarioHorario>) =>
                  trocarDia(
                    valor,
                    faixas.map((x, j) => (j === i ? { ...x, ...m } : x)),
                  );
                return (
                  <div key={i} className="flex items-center gap-2">
                    {i > 0 && <span className="text-sm text-muted-foreground">e</span>}
                    <Input
                      type="time"
                      className="w-28"
                      aria-label={`Início ${nome}, faixa ${i + 1}`}
                      value={f.horaInicio}
                      onChange={(e) => mudar({ horaInicio: e.target.value })}
                    />
                    <span className="text-sm text-muted-foreground">até</span>
                    <Input
                      type="time"
                      className="w-28"
                      aria-label={`Fim ${nome}, faixa ${i + 1}`}
                      value={f.horaFim}
                      onChange={(e) => mudar({ horaFim: e.target.value })}
                    />
                  </div>
                );
              })}
              {faixas.length === 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    trocarDia(valor, [
                      { ...faixas[0], horaFim: "12:00" },
                      { diaSemana: valor, horaInicio: "13:00", horaFim: faixas[0].horaFim },
                    ])
                  }
                >
                  Incluir intervalo
                </Button>
              )}
              {faixas.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    trocarDia(valor, [{ ...faixas[0], horaFim: faixas[faixas.length - 1].horaFim }])
                  }
                >
                  Tirar intervalo
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex justify-end gap-2 pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRascunho(HORARIO_COMERCIAL_PADRAO)}
        >
          Seg a sex, 08:00–18:00
        </Button>
        <Button type="button" size="sm" onClick={onSalvar} disabled={!rascunho || salvar.isPending}>
          Salvar horário
        </Button>
      </div>
    </div>
  );
}
