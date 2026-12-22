"use client"

import { useQuery } from "@tanstack/react-query"
import { Building2, CalendarCheck, CalendarClock, CalendarX, Truck, Wrench } from "lucide-react"
import { machinesService, type AllocationPeriod, type Machine, type MachineSite } from "@/services/machines.service"
import { CALENDAR_LEGEND, dayTone, iso, money, periodTone, short } from "../_lib/status"
import { EventCard, type EventDetail } from "./event-card"
import { LegendItem, MonthCalendar } from "./month-calendar"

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
  const picked = day ? periodOn(day, mine, today) : undefined
  // Eventos da máquina (ou da extensão) por dia, para o dia clicado listar o que aconteceu nele (F-40).
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<EventDetail>("allocation_events") })
  const onDay = new Map<string, EventDetail[]>()
  for (const e of events.data ?? []) {
    if (e.machine_id !== machine.id && e.extension_id !== machine.id) continue
    const d = e.event_date.slice(0, 10)
    onDay.set(d, [...(onDay.get(d) ?? []), e])
  }
  const dayEvents = day ? onDay.get(day) ?? [] : []
  // Só os meses em que a máquina teve alguma coisa: da primeira alocação (ou evento) até o fim da última.
  const marks = [...mine.flatMap(p => [p.start, p.actualEnd ?? p.plannedEnd ?? p.start]), ...onDay.keys(), today]
  const min = marks.reduce((a, b) => (b < a ? b : a), today)
  const max = marks.reduce((a, b) => (b > a ? b : a), today)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
      <MonthCalendar month={month} setMonth={setMonth} min={min} max={max}
        day={(d, n) => {
          const p = periodOn(d, mine, today)
          const tone = p ? dayTone(p, d) : null
          const on = d === day
          return (
            <button key={d} type="button" onClick={() => setDay(on ? null : d)} aria-pressed={on}
              className={`flex h-full min-h-11 flex-col items-start justify-between rounded-md border p-1.5 text-left text-xs tabular-nums transition-colors
                ${tone ? `${tone.cls} border-transparent font-semibold text-white` : "bg-muted/30 text-muted-foreground hover:bg-muted"}
                ${on ? "ring-2 ring-foreground ring-offset-1 ring-offset-card" : ""} ${d === today ? "outline-2 outline-amber-400" : ""}`}>
              <span className="flex w-full items-center justify-between">{n}{onDay.has(d) && <span className={`h-1.5 w-1.5 rounded-full ${tone ? "bg-white" : "bg-foreground/60"}`} aria-label="Has events" />}</span>
              <span className="flex gap-1">
                {p && p.start === d && <CalendarCheck className="h-3 w-3 opacity-80" />}
                {p && p.plannedEnd === d && p.kind === "allocation" && <CalendarX className="h-3 w-3 opacity-80" />}
              </span>
            </button>
          )
        }}
        legend={<>
          {CALENDAR_LEGEND.map(l => <LegendItem key={l.label} label={l.label} mark={<span className={`h-2.5 w-2.5 rounded-sm ${l.cls}`} />} />)}
          <LegendItem label="Start" mark={<CalendarCheck className="h-3 w-3" />} />
          <LegendItem label="Planned end" mark={<CalendarX className="h-3 w-3" />} />
        </>}
        footer={day && (
        <div className="rounded-lg border bg-background p-3">
          <p className="text-xs font-medium text-muted-foreground">{new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</p>
          {!picked && !dayEvents.length && <p className="mt-1 text-sm text-muted-foreground">Nothing on this day: the machine was free.</p>}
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
          {dayEvents.length > 0 && (
            <div className="mt-3 grid gap-2">
              <p className="text-xs font-medium text-muted-foreground">Events on this day</p>
              {dayEvents.map(e => <EventCard key={e.id} e={e} siteTitle={e.site_id ? sites.get(e.site_id)?.title : undefined} />)}
            </div>
          )}
        </div>
      )} />
    </div>
  )
}
