"use client";

import { useMemo } from "react";
import { useMenu } from "@/hooks/use-menu";

/**
 * Telas fora do cadastro de menu. As do menu tiram título e caminho dele, para
 * toda tela ter o nome na barra do topo (docs/padrao-telas.md) sem uma lista
 * escrita à mão que esquece as novas.
 */
const FORA_DO_MENU: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Mural de atalhos", subtitle: "Acesso rápido e comunicados" },
  "/perfil": { title: "Meu perfil", subtitle: "Dados da conta" },
  "/cadastros/clientes-alteracoes": {
    title: "Alterações de Cliente",
    subtitle: "Aprove ou recuse mudanças no cadastro",
  },
};

/**
 * Título da barra do topo: o nome do menu da rota (a mais longa que casa, para
 * `/cadastros/clientes/123` ficar em Clientes) e, embaixo, módulo e grupo.
 */
export function useTituloDaTela(pathname: string) {
  const { data: modulos } = useMenu();
  return useMemo(() => {
    const exata = FORA_DO_MENU[pathname];
    if (exata) return exata;
    let melhor: { title: string; subtitle: string; tamanho: number } | null = null;
    for (const modulo of modulos ?? []) {
      for (const menu of modulo.menus) {
        const itens = [
          { item: menu, caminho: [modulo.nome] },
          ...(menu.submenus ?? []).map((sub) => ({
            item: sub,
            caminho: [modulo.nome, menu.nome],
          })),
        ];
        for (const { item, caminho } of itens) {
          const rota = item.rota?.replace(/\/+$/, "");
          if (!rota || (pathname !== rota && !pathname.startsWith(`${rota}/`))) continue;
          if (melhor && melhor.tamanho >= rota.length) continue;
          melhor = { title: item.nome, subtitle: caminho.join(" · "), tamanho: rota.length };
        }
      }
    }
    if (melhor) return { title: melhor.title, subtitle: melhor.subtitle };
    const prefixo = Object.keys(FORA_DO_MENU)
      .filter((rota) => rota !== "/" && pathname.startsWith(`${rota}/`))
      .sort((a, b) => b.length - a.length)[0];
    return prefixo ? FORA_DO_MENU[prefixo] : undefined;
  }, [modulos, pathname]);
}
