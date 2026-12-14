"use client";

import { useState, type ReactNode } from "react";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResizableSheetContent } from "@/components/ui/resizable-sheet-content";
import { Sheet, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * Botão **Filtros** que abre uma cortina com Limpar e Aplicar. É a versão do
 * `FiltersPopover` para telas com muitos filtros: os campos editam um rascunho
 * da tela, e só o Aplicar consulta de novo.
 */
export function FiltersSheet({
  active,
  onOpen,
  onApply,
  onClear,
  children,
}: {
  active: boolean;
  /** Ao abrir: o rascunho volta a ser o que está valendo. */
  onOpen: () => void;
  onApply: () => void;
  onClear: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        data-tour="crud-filtros"
        variant="outline"
        className="relative"
        onClick={() => {
          onOpen();
          setOpen(true);
        }}
      >
        <Filter className="size-4" />
        Filtros
        {active && <span className="absolute -top-1 -right-1 size-2 rounded-full bg-primary" />}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <ResizableSheetContent defaultWidth={420}>
          <SheetHeader>
            <SheetTitle>Filtros</SheetTitle>
            <SheetDescription className="sr-only">Escolha os filtros e clique em Aplicar.</SheetDescription>
          </SheetHeader>
          <form
            className="flex flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              onApply();
              setOpen(false);
            }}
          >
            <div className="space-y-4 px-4 pb-4">{children}</div>
            <SheetFooter className="sticky bottom-0 flex-row justify-end border-t bg-popover">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onClear();
                  setOpen(false);
                }}
              >
                Limpar filtros
              </Button>
              <Button type="submit">Aplicar</Button>
            </SheetFooter>
          </form>
        </ResizableSheetContent>
      </Sheet>
    </>
  );
}
