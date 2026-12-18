"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ParametroEmpresa } from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface CampoParametro {
  chave: string;
  rotulo: string;
  ajuda?: string;
  /** Lista fechada de valores; `""` é o "vazio". */
  opcoes?: { valor: string; rotulo: string }[];
  /** Texto longo (lista separada por ponto e vírgula, por exemplo). */
  longo?: boolean;
  placeholder?: string;
}

export interface SecaoParametros {
  titulo: string;
  descricao?: string;
  campos: CampoParametro[];
  /** Ações próprias da seção (testar, atalhos), abaixo dos campos. */
  rodape?: React.ReactNode;
}

const VAZIO = "__vazio__";

/**
 * Página de configuração de uma função, feita de parâmetros da empresa
 * (usuário, 17/12/2026): os mesmos de Administração > Parâmetros, agrupados e
 * com rótulo de gente. Grava pela API dos parâmetros; senha em branco mantém a
 * atual.
 */
export function ConfiguracaoParametros({ secoes }: { secoes: SecaoParametros[] }) {
  const chaves = secoes.flatMap((s) => s.campos.map((c) => c.chave));
  const { data, isLoading, error } = useQuery({
    queryKey: ["parametros", "configuracao", chaves.join(",")],
    queryFn: () =>
      apiFetch<{ data: ParametroEmpresa[] }>("/parametros", {
        query: { chaves: chaves.join(","), pageSize: 100 },
      }),
  });

  if (error) {
    return (
      <Card>
        <CardContent className="text-sm text-destructive">
          Não foi possível ler os parâmetros. Recarregue a página.
        </CardContent>
      </Card>
    );
  }
  if (isLoading || !data) {
    return (
      <Card>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    );
  }
  return <Formulario key={data.data.map((p) => `${p.id}:${p.updatedAt}`).join("|")} secoes={secoes} lista={data.data} />;
}

function Formulario({ secoes, lista }: { secoes: SecaoParametros[]; lista: ParametroEmpresa[] }) {
  const queryClient = useQueryClient();
  const podeEditar = useAuthStore((s) => s.hasPermission("parametros", "editar"));
  const porChave = new Map(lista.map((p) => [p.parametro, p]));
  const inicial = () =>
    Object.fromEntries(lista.map((p) => [p.parametro, p.tipo === "senha" ? "" : (p.conteudo ?? "")]));
  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const muda = (chave: string, valor: string) => setValores((v) => ({ ...v, [chave]: valor }));

  const alterados = lista.filter((p) =>
    p.tipo === "senha" ? valores[p.parametro] !== "" : (valores[p.parametro] ?? "") !== (p.conteudo ?? ""),
  );

  const salvar = useMutation({
    mutationFn: async () => {
      for (const p of alterados) {
        await apiFetch(`/parametros/${p.id}`, {
          method: "PATCH",
          body: { conteudo: valores[p.parametro] === "" ? null : valores[p.parametro] },
        });
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["parametros"] });
      toast.success("Configuração salva");
    },
    onError: (err) => {
      void queryClient.invalidateQueries({ queryKey: ["parametros"] });
      toast.error(err instanceof ApiError ? err.message : "Não foi possível salvar");
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        salvar.mutate();
      }}
    >
      {secoes.map((secao) => (
        <Card key={secao.titulo}>
          <CardContent className="space-y-4">
            <div>
              <p className="font-medium">{secao.titulo}</p>
              {secao.descricao && <p className="text-sm text-muted-foreground">{secao.descricao}</p>}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {secao.campos.map((campo) => {
                const p = porChave.get(campo.chave);
                if (!p) {
                  return (
                    <p key={campo.chave} className="text-sm text-muted-foreground">
                      {campo.rotulo}: parâmetro {campo.chave} não existe nesta empresa.
                    </p>
                  );
                }
                return (
                  <Campo
                    key={campo.chave}
                    campo={campo}
                    p={p}
                    valor={valores[campo.chave] ?? ""}
                    onChange={(v) => muda(campo.chave, v)}
                    desabilitado={!podeEditar}
                  />
                );
              })}
            </div>
            {secao.rodape}
          </CardContent>
        </Card>
      ))}
      {podeEditar && (
        <div className="flex justify-end">
          <Button type="submit" disabled={salvar.isPending || alterados.length === 0}>
            {salvar.isPending ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      )}
    </form>
  );
}

function Campo({
  campo,
  p,
  valor,
  onChange,
  desabilitado,
}: {
  campo: CampoParametro;
  p: ParametroEmpresa;
  valor: string;
  onChange: (v: string) => void;
  desabilitado: boolean;
}) {
  const id = `param-${campo.chave}`;
  const ajuda = campo.ajuda ?? p.descricao ?? undefined;

  if (p.tipo === "booleano") {
    return (
      <div className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 md:col-span-2">
        <div className="space-y-0.5">
          <FieldLabel htmlFor={id}>{campo.rotulo}</FieldLabel>
          {ajuda && <FieldDescription>{ajuda}</FieldDescription>}
        </div>
        <Switch
          id={id}
          checked={valor === "true"}
          onCheckedChange={(v) => onChange(v ? "true" : "false")}
          disabled={desabilitado}
        />
      </div>
    );
  }

  let controle: React.ReactNode;
  if (campo.opcoes) {
    controle = (
      <Select value={valor === "" ? VAZIO : valor} onValueChange={(v) => onChange(v === VAZIO ? "" : v)} disabled={desabilitado}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {campo.opcoes.map((o) => (
            <SelectItem key={o.valor || VAZIO} value={o.valor || VAZIO}>
              {o.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (campo.longo) {
    controle = (
      <Textarea
        id={id}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        maxLength={p.tamanho ?? undefined}
        placeholder={campo.placeholder}
        disabled={desabilitado}
      />
    );
  } else {
    controle = (
      <Input
        id={id}
        type={p.tipo === "senha" ? "password" : p.tipo === "data" ? "date" : p.tipo === "numero" ? "number" : "text"}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        maxLength={p.tamanho ?? undefined}
        autoComplete={p.tipo === "senha" ? "new-password" : "off"}
        placeholder={
          p.tipo === "senha" ? (p.preenchido ? "Preenchida — em branco mantém a atual" : "Não preenchida") : campo.placeholder
        }
        disabled={desabilitado}
      />
    );
  }

  return (
    <div className={campo.longo ? "space-y-1.5 md:col-span-2" : "space-y-1.5"}>
      <div className="flex items-center gap-2">
        <FieldLabel htmlFor={id}>{campo.rotulo}</FieldLabel>
        {p.tipo === "senha" && p.preenchido && <Badge variant="secondary">Preenchida</Badge>}
      </div>
      {controle}
      {ajuda && <FieldDescription>{ajuda}</FieldDescription>}
    </div>
  );
}
