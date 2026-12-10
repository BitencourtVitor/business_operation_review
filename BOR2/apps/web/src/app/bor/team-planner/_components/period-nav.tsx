"use client"

import { CalendarRange, ChevronLeft, ChevronRight } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { GRAINS, type Grain } from "../_lib/plan"

// Mesma casca do Calendar/Board (TabsList): fundo muted, peças de dentro com o
// raio e a altura das abas. Dentro, a grandeza (o "ativo", com fundo) e o
// período entre as duas setas; clicar no período volta para o atual.
const PIECE = "inline-flex h-full items-center justify-center rounded-md text-sm font-medium transition-colors"
const ACTIVE = "bg-background text-foreground shadow-sm dark:border dark:border-input dark:bg-input/30"

export function PeriodNav({ grain, label, isCurrent, onGrain, onShift, onCurrent }: {
  grain: Grain; label: string; isCurrent: boolean
  onGrain: (g: Grain) => void; onShift: (dir: 1 | -1) => void; onCurrent: () => void
}) {
  return (
    <div className="inline-flex h-8 items-center gap-0.5 rounded-lg bg-muted p-[3px] text-muted-foreground">
      <Select value={grain} onValueChange={v => v && onGrain(v as Grain)}>
        <SelectTrigger aria-label="Period" className={`${PIECE} ${ACTIVE} h-[calc(100%-1px)]! gap-1.5 px-2 py-0`}>
          <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" />
          {GRAINS.find(g => g.value === grain)?.label}
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start" className="w-auto min-w-(--anchor-width)">
          {GRAINS.map(g => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <button type="button" aria-label="Previous" onClick={() => onShift(-1)} className={`${PIECE} aspect-square hover:text-foreground`}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button" onClick={onCurrent} title={isCurrent ? "Current period" : "Back to the current period"}
        className={`${PIECE} min-w-24 px-2 tabular-nums ${isCurrent ? "text-foreground" : "hover:text-foreground"}`}
      >
        {label}
      </button>
      <button type="button" aria-label="Next" onClick={() => onShift(1)} className={`${PIECE} aspect-square hover:text-foreground`}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  )
}
