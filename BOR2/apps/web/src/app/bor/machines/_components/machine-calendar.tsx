"use client"

import { Building2, CalendarCheck, CalendarClock, CalendarX, ChevronLeft, ChevronRight, Truck, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { AllocationPeriod, Machine, MachineSite } from "@/services/machines.service"
import { CALENDAR_LEGEND, dayTone, iso, money, periodTone, short } from "../_lib/status"

const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const KIND_ICON = { allocation: Building2, maintenance: Wrench, transit: Truck }

/** O período que cobre o dia: o aberto vale até hoje, o agendado até o fim planejado. */
export function periodOn(day: string, periods: AllocationPeriod[], today: string) {
  return periods.find(p => p.start <= day && day <= (p.actualEnd ?? (p.status === "scheduled" ? p.plannedEnd : today) ?? p.start))
}

// Calendário de uma máquina, no modelo do Machines (MachineHistoryCalendar e a aba
// "Calendário de Uso"): o mês em grade, cada dia com a cor do que a máquina fez, e o
// dia escolhido detalhado embaixo.
export function MachineCalendar({ machine, periods, sites, month, setMonth, day, setDay }: {
  machine: Machine; periods: AllocationPeriod[]; sites: Map<string, MachineSite>
  month: Date; setMonth: (d: Date) => void; day: string | null; setDay: (d: string | null) => void
}) {
  const today = iso(new Date())
  const mine = periods.filter(p => p.machineId === machine.id)
  const y = month.getFullYear(), m = month.getMonth()
  const blank = new Date(y, m, 1).getDay()
  const days = new Date(y, m + 1, 0).getDate()
  const picked = day ? periodOn(day, mine, today) : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center gap-2">
        <Button size="icon" variant="outline" aria-label="Previous month" onClick={() => setMonth(new Date(y, m - 1, 1))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="flex-1 text-center text-sm font-semibold">{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
        <Button size="icon" variant="outline" aria-label="Next month" onClick={() => setMonth(new Date(y, m + 1, 1))}><ChevronRight className="h-4 w-4" /></Button>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {WEEK.map(w => <div key={w} className="pb-1 text-center text-[11px] font-medium text-muted-foreground">{w}</div>)}
        {Array.from({ length: blank }, (_, i) => <div key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = iso(new Date(y, m, i + 1, 12))
          const p = periodOn(d, mine, today)
          const tone = p ? dayTone(p, d) : null
          const on = d === day
          return (
            <button key={d} type="button" onClick={() => setDay(on ? null : d)} aria-pressed={on}
              className={`flex aspect-[5/3] min-h-9 flex-col items-start justify-between rounded-md border p-1.5 text-left text-xs tabular-nums transition-colors
                ${tone ? `${tone.cls} border-transparent font-semibold text-white` : "bg-muted/30 text-muted-foreground hover:bg-muted"}
                ${on ? "ring-2 ring-foreground ring-offset-1 ring-offset-card" : ""} ${d === today ? "outline-2 outline-amber-400" : ""}`}>
              {i + 1}
              {p && p.start === d && <CalendarCheck className="h-3 w-3 opacity-80" />}
              {p && p.plannedEnd === d && p.kind === "allocation" && <CalendarX className="h-3 w-3 opacity-80" />}
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        {CALENDAR_LEGEND.map(l => <span key={l.label} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${l.cls}`} />{l.label}</span>)}
        <span className="flex items-center gap-1.5"><CalendarCheck className="h-3 w-3" /> Start</span>
        <span className="flex items-center gap-1.5"><CalendarX className="h-3 w-3" /> Planned end</span>
      </div>

      {day && (
        <div className="rounded-lg border bg-background p-3">
          <p className="text-xs font-medium text-muted-foreground">{new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
          {!picked && <p className="mt-1 text-sm text-muted-foreground">Nothing on this day: the machine was free.</p>}
          {picked && (() => {
            const Icon = KIND_ICON[picked.kind]
            const tone = periodTone(picked)
            const site = sites.get(picked.siteId)
            return (
              <div className="mt-2 flex items-start gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white ${tone.cls}`}><Icon className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{picked.kind === "allocation" ? site?.title : tone.label}{picked.lotBuildingNumber ? `, Lot ${picked.lotBuildingNumber}` : ""}</p>
                  <p className="text-xs text-muted-foreground">{tone.label}{site && picked.kind !== "allocation" ? `, ${site.title}` : ""}</p>
                  <div className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                    <span className="flex items-center gap-1.5"><CalendarCheck className="h-3.5 w-3.5 text-muted-foreground" /> Started {short(picked.start)}</span>
                    {picked.plannedEnd && <span className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-muted-foreground" /> Planned end {short(picked.plannedEnd)}</span>}
                    {picked.actualEnd && <span className="flex items-center gap-1.5"><CalendarX className="h-3.5 w-3.5 text-muted-foreground" /> Ended {short(picked.actualEnd)}</span>}
                    {picked.kind === "allocation" && <span>{picked.daysUsed} of {picked.daysPlanned} days{picked.daysExceeded ? `, ${picked.daysExceeded} over` : ""}</span>}
                    {picked.cost > 0 && <span className="font-medium">{money(picked.cost)}</span>}
                  </div>
                </div>
              </div>
            )
          })()}
        </div>
      )}
    </div>
  )
}
