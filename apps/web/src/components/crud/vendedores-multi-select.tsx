"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, Lock, Users } from "lucide-react";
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

/** O mínimo para listar: o escopo do usuário ou uma lista da própria tela. */
export interface OpcaoVendedor {
  id: string;
  nome: string;
  nomeReduzido?: string | null;
  /** Clientes na carteira; mostrado entre parênteses quando vem. */
  totalClientes?: number;
  ativo?: boolean;
}

const rotuloVendedor = (v: OpcaoVendedor) =>
  `${v.nomeReduzido || v.nome}${v.totalClientes !== undefined ? ` (${v.totalClientes})` : ""}`;

/**
 * Filtro de vendedor com seleção múltipla, sobre o escopo hierárquico do
 * usuário (o hook já devolve só quem ele alcança).
 *
 * Diferenças em relação aos comboboxes de cliente/produto, e o porquê:
 *
 * - a lista não é buscada no servidor a cada tecla — o escopo cabe todo em
 *   memória (uma equipe, não 6 mil clientes), então o filtro do Command basta;
 * - clicar num item **não fecha** o popover: em seleção múltipla, fechar a
 *   cada clique obrigaria a reabrir para cada vendedor;
 * - lista vazia significa "todos do escopo", que é o padrão das consultas —
 *   por isso "Todos os vendedores" é uma opção de verdade no topo, e não um
 *   estado que se alcança desmarcando um por um.
 */
export function VendedoresMultiSelect({
  value,
  onChange,
  placeholder = "Todos",
  opcoes: opcoesDaTela,
  extras = [],
  compacto = false,
}: {
  /** Ids selecionados; vazio = todos do escopo. */
  value: string[];
  onChange: (ids: string[]) => void;
  placeholder?: string;
  /**
   * Lista própria da tela (ex.: os vendedores da UF escolhida, com os
   * bloqueados). Sem ela, o escopo padrão do usuário.
   */
  opcoes?: OpcaoVendedor[];
  /** Opções que não são vendedor, no topo (ex.: "Sem vendedor (na fila)"). */
  extras?: { id: string; rotulo: string }[];
  /** Barra de filtros em linha (mapas): botão baixo e lista acima do mapa. */
  compacto?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Mesma chave de cache do resto do app: com lista da tela, não custa nada.
  const { data } = useVendedoresEscopo();
  const opcoes: OpcaoVendedor[] = opcoesDaTela ?? data?.data ?? [];

  const alternar = (id: string) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  const rotulos = [
    ...extras.filter((e) => value.includes(e.id)).map((e) => e.rotulo),
    ...opcoes.filter((v) => value.includes(v.id)).map(rotuloVendedor),
  ];
  const rotulo =
    value.length === 0
      ? placeholder
      : rotulos.length === 1
        ? rotulos[0]
        : `${value.length} selecionados`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            "w-full justify-between font-normal",
            compacto && "h-8 text-xs",
            value.length === 0 && "text-muted-foreground",
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Users className="size-4 shrink-0 opacity-60" />
            <span className="truncate">{rotulo}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className={cn("w-(--radix-popover-trigger-width) p-0", compacto && "z-[1100] min-w-56")}
        align="start"
      >
        <Command>
          <CommandInput placeholder="Buscar vendedor..." />
          <CommandList>
            <CommandEmpty>Nenhum vendedor encontrado.</CommandEmpty>
            <CommandItem
              value="todos os vendedores"
              onSelect={() => {
                onChange([]);
                setOpen(false);
              }}
            >
              <Check className={cn("size-4", value.length === 0 ? "opacity-100" : "opacity-0")} />
              Todos os vendedores
            </CommandItem>
            {extras.map((e) => (
              <CommandItem key={e.id} value={e.rotulo} onSelect={() => alternar(e.id)}>
                <Check
                  className={cn("size-4", value.includes(e.id) ? "opacity-100" : "opacity-0")}
                />
                {e.rotulo}
              </CommandItem>
            ))}
            <CommandSeparator />
            {opcoes.map((v) => {
              const rotuloItem = rotuloVendedor(v);
              return (
                <CommandItem
                  // O id entra no value para nomes repetidos não se
                  // canibalizarem no filtro do Command; a busca continua
                  // casando pelo nome, que vem antes.
                  key={v.id}
                  value={`${rotuloItem} ${v.id}`}
                  onSelect={() => alternar(v.id)}
                >
                  <Check
                    className={cn(
                      "size-4",
                      value.includes(v.id) ? "opacity-100" : "opacity-0",
                    )}
                  />
                  {rotuloItem}
                  {v.ativo === false && (
                    <span className="ml-auto flex items-center gap-0.5 text-xs text-muted-foreground">
                      <Lock className="size-3" />
                      bloqueado
                    </span>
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
