"use client";

import { useMemo, useState } from "react";
import { useTamanhoPagina } from "@/hooks/use-tamanho-pagina";

type Valor = string | number | boolean | null | undefined;

/**
 * Paginação e ordenação no navegador para listas que a API devolve inteiras
 * (docs/padrao-telas.md): o retorno se espalha direto no `EntityTable`.
 *
 *   const lista = useListaLocal(dados, { tela: "sms", ordenacao: { enviadoEm: (r) => r.enviadoEm } });
 *   <EntityTable rows={lista.rows} {...lista.tabela} ... />
 *
 * `ordenacao` diz, por `sortKey` de coluna, o valor usado para ordenar.
 * Coluna sem entrada aqui não ordena.
 */
export function useListaLocal<T>(
  linhas: T[] | undefined,
  opcoes: {
    tela: string;
    tamanhoPadrao?: number;
    ordenacao?: Record<string, (linha: T) => Valor>;
    ordemInicial?: { sortBy: string; sortOrder: "asc" | "desc" };
  },
) {
  const [pageSize, setPageSize] = useTamanhoPagina(opcoes.tamanhoPadrao ?? 20, opcoes.tela);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState(opcoes.ordemInicial?.sortBy);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">(
    opcoes.ordemInicial?.sortOrder ?? "asc",
  );

  const ordenacao = opcoes.ordenacao;
  const ordenadas = useMemo(() => {
    const base = linhas ?? [];
    const valor = sortBy ? ordenacao?.[sortBy] : undefined;
    if (!valor) return base;
    const sinal = sortOrder === "asc" ? 1 : -1;
    return [...base].sort((a, b) => {
      const va = valor(a);
      const vb = valor(b);
      // Vazio vai sempre para o fim, nas duas direções.
      if (va == null || va === "") return vb == null || vb === "" ? 0 : 1;
      if (vb == null || vb === "") return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * sinal;
      return String(va).localeCompare(String(vb), "pt-BR", { numeric: true }) * sinal;
    });
  }, [linhas, ordenacao, sortBy, sortOrder]);

  const total = ordenadas.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Lista que encolheu (filtro, exclusão) não deixa a página no vazio.
  const atual = Math.min(page, totalPages);
  const rows = ordenadas.slice((atual - 1) * pageSize, atual * pageSize);

  return {
    rows,
    tabela: {
      page: atual,
      pageSize,
      total,
      totalPages,
      onPageChange: setPage,
      onPageSizeChange: (n: number) => {
        setPageSize(n);
        setPage(1);
      },
      sortBy,
      sortOrder,
      onSortChange: (by: string, order: "asc" | "desc") => {
        setSortBy(by);
        setSortOrder(order);
        setPage(1);
      },
    },
  };
}
