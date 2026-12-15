"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { toast } from "sonner";
import {
  VINCULO_ANIVERSARIANTE_LABEL,
  aniversarianteSalvarSchema,
  type AniversarianteCadastro,
  type AniversariantePessoa,
} from "@plataforma/contracts";
import { ApiError, apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MESES } from "@/lib/aniversariantes";

type Pessoa = Pick<AniversariantePessoa, "vinculo" | "id" | "nome">;

const pessoaDe = (a: AniversarianteCadastro | null): Pessoa | null => {
  const id = a?.usuarioId ?? a?.vendedorId;
  return a && id && a.vinculo !== "nenhum" ? { vinculo: a.vinculo, id, nome: a.nome } : null;
};

/** Novo ou edição. Monte com `key` para recomeçar a cada registro. */
export function AniversarianteDialog({
  atual,
  onFechar,
}: {
  atual: AniversarianteCadastro | null;
  onFechar: () => void;
}) {
  const queryClient = useQueryClient();
  const [pessoa, setPessoa] = useState<Pessoa | null>(pessoaDe(atual));
  const [nome, setNome] = useState(atual?.vinculo === "nenhum" ? atual.nome : "");
  const [dia, setDia] = useState(atual ? String(atual.dia) : "");
  const [mes, setMes] = useState(atual ? String(atual.mes) : "");
  const [setor, setSetor] = useState(atual?.setor ?? "");
  const [aberto, setAberto] = useState(false);
  // Trocar a pessoa de um registro ligado é outro cadastro, não correção.
  const podeEscolher = !atual || atual.vinculo === "nenhum";

  const pessoas = useQuery({
    queryKey: ["aniversariantes", "pessoas"],
    queryFn: () => apiFetch<AniversariantePessoa[]>("/aniversariantes/pessoas"),
    enabled: podeEscolher,
  });

  const dados = aniversarianteSalvarSchema.safeParse({
    nome: pessoa ? null : nome,
    usuarioId: pessoa?.vinculo === "usuario" ? pessoa.id : null,
    vendedorId: pessoa?.vinculo === "vendedor" ? pessoa.id : null,
    setor: setor || null,
    dia: Number(dia),
    mes: Number(mes),
  });
  const erroData =
    !dados.success && dia && mes ? dados.error.issues.find((i) => i.path[0] === "dia")?.message : undefined;

  const salvar = useMutation({
    mutationFn: () =>
      apiFetch<AniversarianteCadastro>(atual ? `/aniversariantes/${atual.id}` : "/aniversariantes", {
        method: atual ? "PATCH" : "POST",
        body: dados.data,
      }),
    onSuccess: () => {
      toast.success("Aniversariante salvo");
      void queryClient.invalidateQueries({ queryKey: ["aniversariantes"] });
      void queryClient.invalidateQueries({ queryKey: ["inicio", "aniversariantes"] });
      onFechar();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Erro ao salvar o aniversariante"),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && !salvar.isPending && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{atual ? "Editar aniversariante" : "Novo aniversariante"}</DialogTitle>
          <DialogDescription>
            Só dia e mês. Quem usa o sistema ou é vendedor fica ligado ao próprio cadastro.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (dados.success && !salvar.isPending) salvar.mutate();
          }}
        >
          <div className="space-y-2">
            <FieldLabel htmlFor="aniv-pessoa">Usuário ou vendedor</FieldLabel>
            <Popover open={aberto} onOpenChange={setAberto}>
              <PopoverTrigger asChild>
                <Button
                  id="aniv-pessoa"
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={aberto}
                  disabled={!podeEscolher}
                  className={cn("w-full justify-between font-normal", !pessoa && "text-muted-foreground")}
                >
                  <span className="truncate">
                    {pessoa
                      ? `${pessoa.nome} (${VINCULO_ANIVERSARIANTE_LABEL[pessoa.vinculo]})`
                      : "Não usa o sistema"}
                  </span>
                  <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar pessoa..." />
                  <CommandList>
                    <CommandEmpty>Ninguém encontrado sem aniversário cadastrado.</CommandEmpty>
                    <CommandItem
                      value="Não usa o sistema"
                      onSelect={() => {
                        setPessoa(null);
                        setAberto(false);
                      }}
                    >
                      <Check className={cn("size-4", pessoa ? "opacity-0" : "opacity-100")} />
                      Não usa o sistema
                    </CommandItem>
                    {(pessoas.data ?? []).map((p) => (
                      <CommandItem
                        key={p.id}
                        value={`${p.nome} ${p.id}`}
                        onSelect={() => {
                          setPessoa(p);
                          setAberto(false);
                        }}
                      >
                        <Check className={cn("size-4", pessoa?.id === p.id ? "opacity-100" : "opacity-0")} />
                        <span className="truncate">{p.nome}</span>
                        <span className="ml-auto text-xs text-muted-foreground">
                          {VINCULO_ANIVERSARIANTE_LABEL[p.vinculo]}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>
          {!pessoa && (
            <div className="space-y-2">
              <FieldLabel htmlFor="aniv-nome">Nome</FieldLabel>
              <Input id="aniv-nome" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
            </div>
          )}
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <div className="space-y-2">
              <FieldLabel htmlFor="aniv-dia">Dia</FieldLabel>
              <Input
                id="aniv-dia"
                inputMode="numeric"
                maxLength={2}
                value={dia}
                onChange={(e) => setDia(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <div className="space-y-2">
              <FieldLabel htmlFor="aniv-mes">Mês</FieldLabel>
              <Select value={mes} onValueChange={setMes}>
                <SelectTrigger id="aniv-mes" className="w-full">
                  <SelectValue placeholder="Escolher mês" />
                </SelectTrigger>
                <SelectContent>
                  {MESES.map((m, i) => (
                    <SelectItem key={m} value={String(i + 1)}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {erroData && <FieldDescription className="text-destructive">{erroData}</FieldDescription>}
          <div className="space-y-2">
            <FieldLabel htmlFor="aniv-setor">Setor</FieldLabel>
            <Input
              id="aniv-setor"
              maxLength={60}
              placeholder="Ex.: Depósito"
              value={setor}
              onChange={(e) => setSetor(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={salvar.isPending} onClick={onFechar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!dados.success || salvar.isPending}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
