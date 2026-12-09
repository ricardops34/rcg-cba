"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, User } from "lucide-react";
import { useVendedoresEscopo } from "@/hooks/use-vendedores-escopo";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";

/**
 * Escolha de **um** vendedor, com busca — o irmão de `VendedoresMultiSelect`
 * para quando se entrega algo a alguém (lead, orçamento), e não para filtrar
 * (docs/padrao-telas.md, 09/12/2026).
 *
 * A lista é o escopo padrão do usuário (`useVendedoresEscopo`): só vendedores
 * ativos, ordenados pelo nome que aparece. Nome reduzido repetido mostra o
 * nome completo ao lado, para não entregar ao FABIO errado.
 *
 * `extras`: opções que não são vendedor, no topo (ex.: "Sem vendedor (na
 * fila)"), com id próprio — `onChange` recebe esse id.
 */
export function VendedorSelect({
  value,
  onChange,
  placeholder = "Escolher vendedor",
  extras = [],
  disabled = false,
  className,
  nomeAtual,
}: {
  value: string | null;
  onChange: (id: string) => void;
  placeholder?: string;
  extras?: { id: string; rotulo: string }[];
  disabled?: boolean;
  className?: string;
  /** Nome do vendedor atual, se ele não está na lista (inativo, fora do escopo). */
  nomeAtual?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const { data } = useVendedoresEscopo();
  const opcoes = data?.data ?? [];

  const rotulo = (v: { nome: string; nomeReduzido?: string | null }) => v.nomeReduzido || v.nome;
  const contagem = new Map<string, number>();
  for (const v of opcoes) contagem.set(rotulo(v), (contagem.get(rotulo(v)) ?? 0) + 1);

  const atual =
    extras.find((e) => e.id === value)?.rotulo ??
    (() => {
      const v = opcoes.find((o) => o.id === value);
      return v ? rotulo(v) : value ? (nomeAtual ?? null) : null;
    })();

  const escolher = (id: string) => {
    setOpen(false);
    if (id !== value) onChange(id);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("w-56 justify-between font-normal", !atual && "text-muted-foreground", className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            <User className="size-4 shrink-0 opacity-60" />
            <span className="truncate">{atual ?? placeholder}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Buscar vendedor..." />
          <CommandList>
            <CommandEmpty>Nenhum vendedor encontrado.</CommandEmpty>
            {extras.map((e) => (
              <CommandItem key={e.id} value={e.rotulo} onSelect={() => escolher(e.id)}>
                <Check className={cn("size-4", value === e.id ? "opacity-100" : "opacity-0")} />
                {e.rotulo}
              </CommandItem>
            ))}
            {extras.length > 0 && <CommandSeparator />}
            {opcoes.map((v) => {
              const r = rotulo(v);
              const repetido = (contagem.get(r) ?? 0) > 1 && v.nome !== r;
              return (
                <CommandItem
                  key={v.id}
                  // Nome completo e id no value: a busca acha pelos dois nomes
                  // e os repetidos não se confundem.
                  value={`${r} ${v.nome} ${v.id}`}
                  onSelect={() => escolher(v.id)}
                >
                  <Check className={cn("size-4", value === v.id ? "opacity-100" : "opacity-0")} />
                  <span className="truncate">{r}</span>
                  {repetido && (
                    <span className="ml-auto truncate text-xs text-muted-foreground">{v.nome}</span>
                  )}
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
