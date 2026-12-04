"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Onde os popovers abertos dentro de uma janela flutuante são renderizados.
 *
 * O `PopoverContent` não usa portal, por causa do foco dentro dos diálogos
 * (ver components/ui/popover.tsx). Dentro da janela flutuante (o orçamento,
 * desde 2026-12-04), sem portal, o seletor de cliente abria longe do campo, no
 * canto da tela. Os menus que já usam portal (Select, DropdownMenu) abriam no
 * lugar certo. Por isso, dentro da janela, o popover vai para o contêiner da
 * janela: fora da moldura dela, por cima e sem trava de foco.
 *
 * Diálogo e cortina zeram o valor (`SemPortalJanela`): um popover dentro deles
 * volta ao comportamento sem portal, que é o que mantém o foco funcionando.
 */
const PortalJanelaContext = createContext<HTMLElement | null>(null);

export function PortalJanelaProvider({
  destino,
  children,
}: {
  destino: HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <PortalJanelaContext.Provider value={destino}>
      {children}
    </PortalJanelaContext.Provider>
  );
}

export function SemPortalJanela({ children }: { children: ReactNode }) {
  return (
    <PortalJanelaContext.Provider value={null}>
      {children}
    </PortalJanelaContext.Provider>
  );
}

export function usePortalJanela() {
  return useContext(PortalJanelaContext);
}
