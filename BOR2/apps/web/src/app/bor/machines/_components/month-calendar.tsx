"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { iso } from "../_lib/status"

const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const ym = (s: string) => s.slice(0, 7)
const first = (s: string) => new Date(`${ym(s)}-01T12:00:00`)

// Casca dos calendários do Machine Management (MA-27): o mês numa barra própria, os dias da semana numa
// faixa separada, a grade ocupando a altura que sobra e a legenda em colunas iguais. A navegação fica
// presa ao intervalo [min, max] (MA-25): não existe mês para trás da primeira alocação nem depois da última.
export function MonthCalendar({ month, setMonth, min, max, day, legend, footer }: {
  month: Date; setMonth: (d: Date) => void; min: string; max: string
  day: (d: string, n: number) => React.ReactNode; legend: React.ReactNode; footer?: React.ReactNode
}) {
  const cur = iso(month).slice(0, 7)
  const shown = cur < ym(min) ? first(min) : cur > ym(max) ? first(max) : month
  const y = shown.getFullYear(), m = shown.getMonth()
  const key = iso(shown).slice(0, 7)
  const blank = new Date(y, m, 1).getDay()
  const days = new Date(y, m + 1, 0).getDate()

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2 rounded-lg border bg-muted/40 p-1.5">
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Previous month" disabled={key <= ym(min)} onClick={() => setMonth(new Date(y, m - 1, 1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="flex-1 text-center text-sm font-semibold">{shown.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Next month" disabled={key >= ym(max)} onClick={() => setMonth(new Date(y, m + 1, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
        <div className="grid shrink-0 grid-cols-7 gap-1.5 border-b pb-1.5">
          {WEEK.map(w => <div key={w} className="text-center text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{w}</div>)}
        </div>
        <div className="grid min-h-0 flex-1 auto-rows-[minmax(2.75rem,1fr)] grid-cols-7 gap-1.5">
          {Array.from({ length: blank }, (_, i) => <div key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => day(iso(new Date(y, m, i + 1, 12)), i + 1))}
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-muted-foreground sm:grid-cols-4">{legend}</div>
      {footer}
    </div>
  )
}

/** Uma entrada da legenda: marca à esquerda, texto à direita. */
export function LegendItem({ mark, label }: { mark: React.ReactNode; label: string }) {
  return <span className="flex items-center gap-1.5">{mark}{label}</span>
}
