"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronsUpDown, Check } from "lucide-react";
import type { Produto } from "@plataforma/contracts";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

const saldoBr = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Select de produto com busca no servidor — mesmo padrão de ClienteCombobox.
 *
 * `mostrarSaldo` (orçamento, 17/11/2026): cada opção traz o saldo em estoque
 * depois da descrição — "DESCRIÇÃO (8,00)" —, o mesmo número da coluna Estoque.
 * As opções quebram linha conforme a largura da tela, em vez de cortar.
 *
 * `apenasCategoriaAtiva` (orçamento, 17/11/2026): só produto de categoria ativa
 * e marcada como usada — o mesmo catálogo de Comercial › Produtos.
 *
 * `exigirPreco` + `tabelaPreco` (orçamento, 01/12/2026): só produto com preço
 * maior que zero na tabela de preço do orçamento — produto sem preço não entra
 * em orçamento. Sem tabela, a lista fica vazia com o aviso.
 */
export function ProdutoCombobox({
  value,
  onChange,
  placeholder = "Selecionar produto",
  mostrarSaldo = false,
  apenasCategoriaAtiva = false,
  exigirPreco = false,
  tabelaPreco = null,
}: {
  value: string | null;
  onChange: (produto: Produto | null) => void;
  placeholder?: string;
  mostrarSaldo?: boolean;
  apenasCategoriaAtiva?: boolean;
  exigirPreco?: boolean;
  tabelaPreco?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const { data } = useQuery({
    queryKey: ["produtos", "combobox", search, mostrarSaldo, apenasCategoriaAtiva, exigirPreco, tabelaPreco],
    queryFn: () =>
      apiFetch<{ data: Array<Produto & { saldoEstoque?: number }> }>("/produtos", {
        query: {
          pageSize: 50,
          search: search || undefined,
          ativo: true,
          ...(mostrarSaldo ? { comSaldo: true } : {}),
          ...(apenasCategoriaAtiva ? { categoriaAtiva: true } : {}),
          ...(exigirPreco && tabelaPreco ? { comPrecoNaTabela: tabelaPreco } : {}),
        },
      }),
    enabled: open && (!exigirPreco || !!tabelaPreco),
  });
  const semTabela = exigirPreco && !tabelaPreco;
  const opcoesBusca = semTabela ? [] : (data?.data ?? []);

  // Mantém o rótulo do valor selecionado mesmo quando ele não está na página
  // atual de resultados da busca.
  const selecionadoQuery = useQuery({
    queryKey: ["produtos", value],
    queryFn: () => apiFetch<Produto>(`/produtos/${value}`),
    enabled: !!value,
  });
  const rotulo = value
    ? (selecionadoQuery.data
        ? `${selecionadoQuery.data.codigoErp} — ${selecionadoQuery.data.descricao}`
        : "...")
    : placeholder;

  // Ao abrir sem busca digitada, garante que o produto já selecionado apareça
  // na lista (com o check marcado) mesmo que não esteja entre os 50 primeiros
  // resultados padrão — senão o combobox abre "vazio" pra quem já escolheu
  // um produto fora dessa primeira página.
  const opcoes: Array<Produto & { saldoEstoque?: number }> =
    !search && !exigirPreco && value && selecionadoQuery.data && !opcoesBusca.some((p) => p.id === value)
      ? [selecionadoQuery.data, ...opcoesBusca]
      : ordenarPelaBusca(opcoesBusca, search);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between font-normal", !value && "text-muted-foreground")}
        >
          <span className="truncate">{rotulo}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      {/* Pelo menos a largura do botão; com espaço, até 36rem — e nunca além da
          tela, onde o texto quebra linha. */}
      <PopoverContent
        className="w-[max(var(--radix-popover-trigger-width),min(36rem,calc(100vw-2rem)))] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar produto..." value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>
              {semTabela
                ? "O orçamento ainda não tem tabela de preço."
                : exigirPreco
                  ? "Nenhum produto com preço na tabela do orçamento."
                  : "Nenhum produto encontrado."}
            </CommandEmpty>
            {opcoes.map((p) => (
              <CommandItem
                key={p.id}
                value={p.id}
                onSelect={() => {
                  onChange(p);
                  setOpen(false);
                }}
              >
                <Check
                  className={cn("size-4 shrink-0 self-start mt-0.5", value === p.id ? "opacity-100" : "opacity-0")}
                />
                <span className="min-w-0 break-words whitespace-normal">
                  {p.codigoErp} — {p.descricao}
                  {(() => {
                    const motivo = motivoDaBusca(p, search);
                    return motivo ? (
                      <span className="block text-xs text-muted-foreground">{motivo}</span>
                    ) : null;
                  })()}
                  {mostrarSaldo && p.saldoEstoque != null && (
                    <span
                      className={cn(
                        "ml-1 tabular-nums",
                        p.saldoEstoque > 0 ? "text-muted-foreground" : "text-destructive",
                      )}
                    >
                      ({saldoBr(p.saldoEstoque)})
                    </span>
                  )}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A busca do servidor também acha o produto pelo código de barras, marca e
 * pelos códigos do fornecedor e do fabricante (B1_XFOR, B1_XCOD). A lista só
 * mostra código e descrição, então um "366" que só existe no código do
 * fabricante parecia resultado errado (relato de 2026-12-04). Quando o termo
 * não está no código nem na descrição, a linha diz onde ele foi encontrado.
 */
function motivoDaBusca(p: Produto, search: string): string | null {
  const termo = search.trim().toLowerCase();
  if (!termo) return null;
  const tem = (v: string | null | undefined) => !!v && v.toLowerCase().includes(termo);
  if (tem(p.codigoErp) || tem(p.descricao)) return null;
  const campos: Array<[string, string | null | undefined]> = [
    ["Cód. fabricante", p.codigoFabricante],
    ["Cód. no fabricante", p.codigoNoFabricante],
    ["Cód. de barras", p.codigoBarras],
    ["Marca", p.marca],
  ];
  const achado = campos.find(([, v]) => tem(v));
  return achado ? `${achado[0]}: ${achado[1]}` : null;
}

/**
 * Primeiro o que tem o termo no código ou na descrição, depois o que só foi
 * achado em outro campo. Dentro de cada grupo, fica a ordem do servidor.
 */
function ordenarPelaBusca<T extends Produto>(lista: T[], search: string): T[] {
  const termo = search.trim().toLowerCase();
  if (!termo) return lista;
  const direto = (p: T) =>
    p.codigoErp.toLowerCase().includes(termo) || p.descricao.toLowerCase().includes(termo);
  return [...lista.filter(direto), ...lista.filter((p) => !direto(p))];
}
