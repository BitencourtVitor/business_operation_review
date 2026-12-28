"use client"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

// Tooltip da casa no lugar do `title` nativo do navegador (pedido do Vitor, 28/12/2026).
export function Tip({ label, side = "top", children }: {
  label: string
  side?: "top" | "bottom" | "left" | "right"
  children: React.ReactElement
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}
