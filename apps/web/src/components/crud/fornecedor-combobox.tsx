"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronsUpDown, Check } from "lucide-react";
import type { Fornecedor } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

/**
 * Select de fornecedor com busca no servidor — mesmo padrão de
 * ProdutoCombobox. Só ativos; mostra código e razão social.
 */
export function FornecedorCombobox({
  value,
  onChange,
  placeholder = "Selecionar fornecedor",
  disabled = false,
}: {
  value: string | null;
  onChange: (fornecedor: Fornecedor | null) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const { data } = useQuery({
    queryKey: ["fornecedores", "combobox", search],
    queryFn: () =>
      apiFetch<{ data: Fornecedor[] }>("/fornecedores", {
        query: { pageSize: 50, search: search || undefined, ativo: true },
      }),
    enabled: open,
  });
  const selecionado = useQuery({
    queryKey: ["fornecedores", value],
    queryFn: () => apiFetch<Fornecedor>(`/fornecedores/${value}`),
    enabled: !!value,
  });
  const rotulo = value
    ? selecionado.data
      ? `${selecionado.data.codigoErp ?? ""} — ${selecionado.data.razaoSocial}`
      : "..."
    : placeholder;
  const opcoes = data?.data ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn("w-full justify-between font-normal", !value && "text-muted-foreground")}
        >
          <span className="truncate">{rotulo}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[max(var(--radix-popover-trigger-width),min(36rem,calc(100vw-2rem)))] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar fornecedor..." value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>Nenhum fornecedor encontrado.</CommandEmpty>
            {opcoes.map((f) => (
              <CommandItem
                key={f.id}
                value={f.id}
                onSelect={() => {
                  onChange(f);
                  setOpen(false);
                }}
              >
                <Check className={cn("size-4 shrink-0 self-start mt-0.5", value === f.id ? "opacity-100" : "opacity-0")} />
                <span className="min-w-0 break-words whitespace-normal">
                  {f.codigoErp} — {f.razaoSocial}
                  {f.nomeFantasia && <span className="ml-1 text-muted-foreground">({f.nomeFantasia})</span>}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
