"use client";

import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";

export interface FilterMultiSelectOption {
  value: string;
  label: string;
  searchText?: string;
}

/** "Hotéis, Pensões" → "hoteis pensoes": sem acento, caixa ou pontuação. */
const normalizar = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Busca por palavras, e não a "aproximada" padrão do cmdk (letras espalhadas
 * casavam "HOTEIS" com "fabricação... HOspitalar" e não achavam "Hotéis"):
 * cada palavra digitada precisa aparecer, sem acento nem caixa. Código com
 * pontuação ("5510-8/01") casa com o código só de dígitos.
 */
function filtrarPorPalavras(valor: string, busca: string) {
  const alvo = normalizar(valor);
  const palavras = normalizar(busca).split(" ").filter(Boolean);
  if (!palavras.length) return 1;
  if (palavras.every((p) => alvo.includes(p))) return 1;
  const digitos = busca.replace(/\D/g, "");
  return digitos.length >= 2 && alvo.replace(/\D/g, "").includes(digitos) ? 1 : 0;
}

/** Multi-select compacto para filtros de listagem; vazio representa "todos". */
export function FilterMultiSelect({
  value,
  onChange,
  options,
  placeholder = "Todos",
  searchPlaceholder = "Buscar...",
  emptyMessage = "Nenhuma opção encontrada.",
}: {
  value: string[];
  onChange: (values: string[]) => void;
  options: FilterMultiSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
}) {
  const [open, setOpen] = useState(false);
  // Os marcados vão para o topo da lista, na ordem de quando ela abriu: com
  // centenas de opções (CNAEs, municípios), "4 selecionados" não diz quais
  // são, e reordenar a cada clique faria os itens pularem sob o cursor.
  const [noTopo, setNoTopo] = useState<string[]>([]);
  const abrir = (aberto: boolean) => {
    if (aberto) setNoTopo(value);
    setOpen(aberto);
  };

  const selecionada = value.length === 1
    ? options.find((option) => option.value === value[0])
    : undefined;
  const rotulo =
    value.length === 0
      ? placeholder
      : value.length === 1
        ? (selecionada?.label ?? "1 selecionado")
        : `${value.length} selecionados`;
  // Passar o mouse no campo mostra os escolhidos.
  const nomesSelecionados = value
    .map((v) => options.find((o) => o.value === v)?.label ?? v)
    .join("\n");

  const topo = new Set(noTopo);
  const marcadosNoTopo = options.filter((o) => topo.has(o.value));
  const demais = topo.size ? options.filter((o) => !topo.has(o.value)) : options;

  const alternar = (id: string) =>
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);

  const item = (option: FilterMultiSelectOption) => (
    <CommandItem
      key={option.value}
      value={`${option.label} ${option.searchText ?? ""} ${option.value}`}
      onSelect={() => alternar(option.value)}
    >
      <Check
        className={cn("size-4", value.includes(option.value) ? "opacity-100" : "opacity-0")}
      />
      <span className="truncate">{option.label}</span>
    </CommandItem>
  );

  return (
    <Popover open={open} onOpenChange={abrir}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          title={value.length > 1 ? nomesSelecionados : undefined}
          className={cn(
            "w-full justify-between font-normal",
            value.length === 0 && "text-muted-foreground",
          )}
        >
          <span className="truncate">{rotulo}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
        <Command filter={filtrarPorPalavras}>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyMessage}</CommandEmpty>
            <CommandItem
              value={placeholder}
              onSelect={() => {
                onChange([]);
                setOpen(false);
              }}
            >
              <Check className={cn("size-4", value.length === 0 ? "opacity-100" : "opacity-0")} />
              {placeholder}
            </CommandItem>
            <CommandSeparator />
            {marcadosNoTopo.length > 0 && (
              <>
                <CommandGroup heading="Selecionados">{marcadosNoTopo.map(item)}</CommandGroup>
                <CommandSeparator />
              </>
            )}
            <CommandGroup>{demais.map(item)}</CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
