"use client"

import * as React from "react"
import { Popover as PopoverPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { usePortalJanela } from "@/components/ui/portal-janela"

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  // Sem Portal, de propósito: quando este Popover abre dentro de um Dialog
  // (Radix), conteúdo portalizado pra fora da subárvore do Dialog fica
  // fora do FocusScope dele — o Dialog puxa o foco de volta pra si e o
  // CommandInput (que ganha foco automático ao abrir) nunca consegue
  // manter o foco, travando a digitação/seleção. Sem Portal, o Popover
  // continua sendo descendente do Dialog no DOM e o conflito some. A
  // posição continua calculada via floating-ui (position: fixed), então
  // não depende de onde o nó fica no DOM.
  //
  // Dentro da janela flutuante (fora de diálogo e cortina), sem portal ele
  // abria longe do campo; lá vai para o contêiner da janela — ver
  // components/ui/portal-janela.tsx.
  const destino = usePortalJanela()
  const conteudo = (
    <PopoverPrimitive.Content
      data-slot="popover-content"
      align={align}
      sideOffset={sideOffset}
      className={cn(
        "z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-lg border border-border/70 bg-popover p-0 text-popover-foreground shadow-md outline-hidden duration-150 ease-suave data-closed:duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className
      )}
      {...props}
    />
  )
  return destino ? (
    <PopoverPrimitive.Portal container={destino}>{conteudo}</PopoverPrimitive.Portal>
  ) : (
    conteudo
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
