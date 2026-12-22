"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Building2, CalendarDays, History, Plus, Truck, Wrench } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  machinesService, type AllocationPeriod, type Machine, type MachineEvent, type MachineRow, type MachineSite, type MachineTypeRow,
  type MachineUser, type SiteRow,
} from "@/services/machines.service"
import { iso, money, periodTone, short, statusOf } from "../_lib/status"
import { EventCard, type EventDetail } from "./event-card"
import { EventForm } from "./event-form"
import { MachineCalendar } from "./machine-calendar"
import { SiteName } from "./site-name"
import { TypeImage } from "./type-image"

const KIND_ICON = { allocation: Building2, maintenance: Wrench, transit: Truck }
const Sep = () => <span className="h-3 w-px bg-border" aria-hidden />

// Detalhe de uma máquina, como o MachineDetailsModal do Machines: o que ela é, onde está, quanto custou,
// a linha do tempo (cada período com os eventos dele dentro, MA-30) e o calendário.
export function MachineDialog({ machine, periods, sites, onClose }: {
  machine: Machine; periods: AllocationPeriod[]; sites: Map<string, MachineSite>; onClose: () => void
}) {
  const today = iso(new Date())
  const [tab, setTab] = useState<"timeline" | "calendar">("timeline")
  const [month, setMonth] = useState(() => new Date())
  const [day, setDay] = useState<string | null>(null)
  const [form, setForm] = useState<Partial<MachineEvent> | null>(null)
  // Mesmas chaves da seção de eventos: o cache é um só.
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<EventDetail>("allocation_events") })
  const users = useQuery({ queryKey: ["machines", "users"], queryFn: () => machinesService.table<MachineUser>("users") })
  const rows = useQuery({ queryKey: ["machines", "machines"], queryFn: () => machinesService.table<MachineRow>("machines") })
  const types = useQuery({ queryKey: ["machines", "machine_types"], queryFn: () => machinesService.table<MachineTypeRow>("machine_types") })
  const siteRows = useQuery({ queryKey: ["machines", "sites"], queryFn: () => machinesService.table<SiteRow>("sites") })

  const mine = periods.filter(p => p.machineId === machine.id).sort((a, b) => b.start.localeCompare(a.start))
  const history = (events.data ?? []).filter(e => e.machine_id === machine.id || e.extension_id === machine.id)
    .sort((a, b) => b.event_date.localeCompare(a.event_date) || b.created_at.localeCompare(a.created_at))
  const used = mine.filter(p => p.kind === "allocation")
  const cost = used.reduce((s, p) => s + p.cost, 0)
  const over = used.reduce((s, p) => s + p.daysExceeded, 0)
  const st = statusOf(machine)
  const here = machine.currentSiteId ? sites.get(machine.currentSiteId) : null
  const rate = machine.billingType && { daily: machine.dailyRate, weekly: machine.weeklyRate, monthly: machine.monthlyRate }[machine.billingType]
  const who = (id: string | null) => users.data?.find(u => u.id === id)?.nome
  // Cada evento vai para o período que cobre a data dele (a alocação antes da manutenção que corre dentro
  // dela); o que não cai em período nenhum (pedido, manutenção na base) fica solto na linha do tempo.
  const until = (p: AllocationPeriod) => p.actualEnd ?? (p.status === "scheduled" ? p.plannedEnd ?? p.start : today)
  const inside = new Map<string, EventDetail[]>()
  const loose: EventDetail[] = []
  for (const e of history) {
    const d = e.event_date.slice(0, 10)
    const covering = mine.filter(p => p.start <= d && d <= until(p))
    const p = covering.find(x => x.kind !== "allocation") ?? covering[0]
    if (p) inside.set(p.id, [...(inside.get(p.id) ?? []), e])
    else loose.push(e)
  }
  const timeline = [...mine.map(p => ({ at: p.start, p })), ...loose.map(e => ({ at: e.event_date.slice(0, 10), e }))]
    .sort((a, b) => b.at.localeCompare(a.at))

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-4 pr-8">
            <TypeImage typeId={machine.machineType.id} attachment={machine.machineType.isAttachment} className="h-16 w-24 rounded-lg bg-muted/40 p-1" />
            <span className="grid min-w-0 gap-1">
              <span className="flex flex-wrap items-center gap-2">
                {machine.unitNumber}
                <Badge variant="outline" className="gap-1.5"><span className={`h-2 w-2 rounded-full ${st.dot}`} />{st.label}</Badge>
              </span>
              <span className="text-sm font-normal text-muted-foreground">{machine.machineType.name}</span>
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-3">
          <Info label="Where" value={here ? <SiteName title={here.title} /> : "Yard"} hint={machine.currentSince ? `Since ${short(machine.currentSince)}` : undefined} />
          <Info label={machine.ownershipType === "rented" ? `Rented from ${machine.supplier?.name}` : "Owned"} value={machine.billingType ? `${money(rate || 0)} / ${({ daily: "day", weekly: "week", monthly: "month" })[machine.billingType]}` : "No rate"} />
          <Info label="Total allocation cost" value={money(cost)} hint={over ? `${over} days over plan` : "No days over plan"} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)} className="max-sm:w-full max-sm:overflow-x-auto">
            <TabsList>
              <TabsTrigger value="timeline"><History className="h-3.5 w-3.5" /> Timeline</TabsTrigger>
              <TabsTrigger value="calendar"><CalendarDays className="h-3.5 w-3.5" /> Calendar</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button size="sm" className="ml-auto max-sm:w-full" onClick={() => setForm({ machine_id: machine.id, event_date: today })}>
            <Plus className="h-4 w-4" /> New event
          </Button>
        </div>

        <div className="-mx-1 grid min-h-0 flex-1 content-start gap-2 overflow-y-auto px-1">
          {tab === "timeline" && (
            <>
              {events.isLoading && <p className="text-sm text-muted-foreground">Loading events...</p>}
              {!events.isLoading && timeline.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded for this machine yet.</p>}
              {timeline.map(x => {
                if ("e" in x) return <EventCard key={x.e.id} e={x.e} siteTitle={x.e.site_id ? sites.get(x.e.site_id)?.title : undefined} createdBy={who(x.e.created_by)} />
                const p = x.p
                const Icon = KIND_ICON[p.kind]
                const tone = periodTone(p)
                const evs = (inside.get(p.id) ?? []).slice().reverse()
                return (
                  <section key={p.id} className="overflow-hidden rounded-lg border">
                    <header className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white ${tone.cls}`}><Icon className="h-4 w-4" /></span>
                      <div className="min-w-0 flex-1">
                        {p.kind === "allocation" ? <SiteName title={sites.get(p.siteId)?.title} className="text-sm font-medium" /> : <p className="text-sm font-medium">{tone.label}</p>}
                        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                          {p.actualEnd || p.start > today ? `${short(p.start)} to ${short(p.actualEnd ?? p.plannedEnd ?? p.start)}` : `Since ${short(p.start)}, planned until ${short(p.plannedEnd ?? p.start)}`}
                          {p.lotBuildingNumber && <><Sep />Lot {p.lotBuildingNumber}</>}<Sep />{tone.label}
                          {p.kind === "allocation" && <><Sep />{p.daysUsed} of {p.daysPlanned} days{p.daysExceeded ? `, ${p.daysExceeded} over` : ""}</>}
                        </p>
                      </div>
                      {p.cost > 0 && <span className="text-sm font-medium tabular-nums">{money(p.cost)}</span>}
                    </header>
                    {evs.length > 0 && <div className="grid gap-2 bg-background/40 p-2">{evs.map(e => <EventCard key={e.id} e={e} createdBy={who(e.created_by)} />)}</div>}
                  </section>
                )
              })}
            </>
          )}
          {tab === "calendar" && (
            <div className="flex h-[34rem] rounded-lg border">
              <MachineCalendar machine={machine} periods={periods} sites={sites} month={month} setMonth={setMonth} day={day} setDay={setDay} />
            </div>
          )}
        </div>

        {form && rows.data && types.data && siteRows.data && (
          <EventForm event={form} machines={rows.data} types={types.data} sites={siteRows.data} onClose={() => setForm(null)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Info({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <div className="text-sm font-semibold">{value}</div>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}
