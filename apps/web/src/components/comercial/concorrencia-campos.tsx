"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import type { ConcorrenteOpcao } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface ConcorrenciaValor {
  atendidoConcorrente: boolean;
  concorrenteId: string | null;
}

const SEM_CONCORRENTE = "__nenhum__";

/**
 * "Atendido por concorrente" e qual (2026-12-09), no cadastro do cliente e na
 * Posição de Cliente. "Novo" cadastra o concorrente na hora, só com o nome
 * (POST /concorrentes/rapido, liberado para quem edita o cliente ou vê a Posição).
 *
 * `atual`: o concorrente que o cliente já tem — continua na lista mesmo se
 * tiver sido desativado depois.
 */
export function ConcorrenciaCampos({
  valor,
  onChange,
  atual,
  disabled,
  podeCadastrar = true,
}: {
  valor: ConcorrenciaValor;
  onChange: (v: ConcorrenciaValor) => void;
  atual?: { id: string; nome: string } | null;
  disabled?: boolean;
  podeCadastrar?: boolean;
}) {
  const queryClient = useQueryClient();
  const [novoAberto, setNovoAberto] = useState(false);
  const [novoNome, setNovoNome] = useState("");

  const { data: opcoesApi = [], isLoading } = useQuery({
    queryKey: ["concorrentes", "opcoes"],
    queryFn: () => apiFetch<ConcorrenteOpcao[]>("/concorrentes/opcoes"),
    enabled: valor.atendidoConcorrente,
  });
  const opcoes =
    atual && !opcoesApi.some((o) => o.id === atual.id) ? [...opcoesApi, atual] : opcoesApi;

  const criar = useMutation({
    mutationFn: (nome: string) =>
      apiFetch<ConcorrenteOpcao>("/concorrentes/rapido", { method: "POST", body: { nome } }),
    onSuccess: (c) => {
      queryClient.setQueryData<ConcorrenteOpcao[]>(["concorrentes", "opcoes"], (lista = []) =>
        lista.some((o) => o.id === c.id)
          ? lista
          : [...lista, c].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
      );
      void queryClient.invalidateQueries({ queryKey: ["concorrentes"] });
      onChange({ atendidoConcorrente: true, concorrenteId: c.id });
      setNovoAberto(false);
      setNovoNome("");
      toast.success(`Concorrente "${c.nome}" escolhido`);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Erro ao cadastrar o concorrente"),
  });

  const salvarNovo = () => {
    const nome = novoNome.trim();
    if (!nome) {
      toast.error("Informe o nome do concorrente");
      return;
    }
    criar.mutate(nome);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Switch
          id="atendido-concorrente"
          checked={valor.atendidoConcorrente}
          disabled={disabled}
          onCheckedChange={(v) =>
            onChange({ atendidoConcorrente: v, concorrenteId: v ? valor.concorrenteId : null })
          }
        />
        <FieldLabel htmlFor="atendido-concorrente">Atendido por concorrente</FieldLabel>
      </div>

      {valor.atendidoConcorrente && (
        <div className="space-y-2">
          <FieldLabel>Concorrente</FieldLabel>
          <div className="flex gap-2">
            <Select
              value={valor.concorrenteId ?? SEM_CONCORRENTE}
              disabled={disabled || isLoading}
              onValueChange={(v) =>
                onChange({ atendidoConcorrente: true, concorrenteId: v === SEM_CONCORRENTE ? null : v })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder={isLoading ? "Carregando..." : "Escolha o concorrente"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SEM_CONCORRENTE}>Não informado</SelectItem>
                {opcoes.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {podeCadastrar && (
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => setNovoAberto((a) => !a)}
              >
                <Plus className="size-4" /> Novo
              </Button>
            )}
          </div>
          {novoAberto && (
            <div className="flex gap-2">
              <Input
                autoFocus
                placeholder="Nome do concorrente"
                value={novoNome}
                maxLength={120}
                onChange={(e) => setNovoNome(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    salvarNovo();
                  }
                }}
              />
              <Button type="button" onClick={salvarNovo} disabled={criar.isPending}>
                Cadastrar
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
