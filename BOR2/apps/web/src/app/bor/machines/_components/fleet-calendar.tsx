"use client"

import type { AllocationPeriod, Machine, MachineSite } from "@/services/machines.service"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { CALENDAR_LEGEND, dayTone, iso, short } from "../_lib/status"
import { periodOn } from "./machine-calendar"
import { LegendItem, MonthCalendar } from "./month-calendar"
import { SiteName } from "./site-name"
import { TypeImage } from "./type-image"

// Calendário da frota (Vitor, 28/12/2026): o calendário é o protagonista. Cada dia mostra quantas
// máquinas estão em cada situação; o mouse numa quantidade abre a janela no padrão da do mapa
// (foto, unidade, tipo e obra), e clicar numa máquina abre os detalhes dela. Navegação por mês e por ano.
type Group = { label: string; cls: string; items: { m: Machine; p: AllocationPeriod }[] }

/** A legenda vai na barra dos filtros, à direita, e não embaixo do calendário. */
export function FleetLegend() {
  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      {CALENDAR_LEGEND.map(l => <LegendItem key={l.label} label={l.label} mark={<span className={`h-2.5 w-2.5 rounded-sm ${l.cls}`} />} />)}
    </div>
  )
}

export function FleetCalendar({ machines, periods, sites, month, setMonth, onOpen }: {
  machines: Machine[]; periods: AllocationPeriod[]; sites: Map<string, MachineSite>
  month: Date; setMonth: (d: Date) => void; onOpen: (m: Machine) => void
}) {
  const today = iso(new Date())
  const byMachine = new Map<string, AllocationPeriod[]>()
  for (const p of periods) byMachine.set(p.machineId, [...(byMachine.get(p.machineId) ?? []), p])

  const groupsOn = (d: string): Group[] => {
    const by = new Map<string, Group["items"]>()
    for (const m of machines) {
      const p = periodOn(d, byMachine.get(m.id) ?? [], today)
      if (!p) continue
      const label = dayTone(p, d).label
      by.set(label, [...(by.get(label) ?? []), { m, p }])
    }
    return CALENDAR_LEGEND.filter(l => by.has(l.label)).map(l => ({ ...l, items: by.get(l.label)! }))
  }

  const marks = periods.flatMap(p => [p.start, p.actualEnd ?? p.plannedEnd ?? p.start])
  const min = marks.reduce((a, b) => (b < a ? b : a), today)
  const max = marks.reduce((a, b) => (b > a ? b : a), today)

  return (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <MonthCalendar month={month} setMonth={setMonth} min={min} max={max} yearNav ruled legend={null}
        day={(d, n) => {
          const groups = groupsOn(d)
          const wd = new Date(`${d}T12:00:00`).getDay()
          return (
            <div key={d} className={`flex h-full flex-col justify-between gap-1 p-1.5 text-xs tabular-nums
              ${wd === 0 || wd === 6 ? "bg-muted/60" : "bg-card"} ${groups.length ? "" : "text-muted-foreground"}
              ${d === today ? "relative z-10 outline-2 -outline-offset-2 outline-amber-400" : ""}`}>
              <span className="font-medium">{n}</span>
              {/* Os status do dia dividem a largura em partes iguais, quantos forem. */}
              <span className="flex w-full gap-1">
                {groups.map(g => (
                  <Popover key={g.label}>
                    <PopoverTrigger openOnHover delay={120} render={
                      <button type="button" className={`min-w-0 flex-1 rounded py-0.5 text-center text-[11px] font-semibold text-white ${g.cls}`} />
                    }>
                      {g.items.length}
                    </PopoverTrigger>
                    <PopoverContent side="top" className="w-[23rem] max-w-[calc(100vw-3rem)] gap-0 overflow-hidden p-0">
                      <div className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${g.cls}`} />
                        <p className="flex-1 text-sm font-semibold">{g.label}</p>
                        <span className="text-[11px] text-muted-foreground">{short(d)} · {g.items.length}</span>
                      </div>
                      <div className="grid max-h-72 content-start gap-0.5 overflow-y-auto p-2">
                        {g.items.map(({ m, p }) => (
                          <button key={m.id} type="button" onClick={() => onOpen(m)}
                            className="flex w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted">
                            <TypeImage typeId={m.machineType.id} attachment={m.machineType.isAttachment} className="h-9 w-11" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{m.unitNumber} <span className="text-xs font-normal text-muted-foreground">{m.machineType.name}</span></span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {p.kind === "allocation" ? <SiteName title={sites.get(p.siteId)?.title} /> : g.label}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                ))}
              </span>
            </div>
          )
        }} />
    </div>
  )
}
