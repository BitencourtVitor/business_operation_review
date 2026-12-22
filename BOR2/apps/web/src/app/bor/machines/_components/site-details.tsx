"use client"

import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { CalendarClock, CalendarDays, CircleCheck, CircleDot, History, Info, ListFilter, MapPin, Tractor, TriangleAlert, Truck, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { IconSelect } from "@/components/common/form-fields"
import { machinesService, type AllocationPeriod, type Machine, type MachineUser } from "@/services/machines.service"
import { EVENT_TYPES } from "../_lib/event-types"
import { CALENDAR_LEGEND, dayTone, iso, money, periodTone, short } from "../_lib/status"
import { SiteName } from "./site-name"
import { EventCard, type EventDetail } from "./event-card"
import { LegendItem, MonthCalendar } from "./month-calendar"
import { TypeImage } from "./type-image"

// Estados de uma alocação na obra; manutenção e trânsito não são ciclo de obra.
const CYCLE_LEGEND = CALENDAR_LEGEND.filter(l => !["Maintenance", "In transit"].includes(l.label))
const CYCLE_STATUS = CYCLE_LEGEND.map(l => l.label)
// Ícone de cada condição da alocação (MA-23), no filtro e na lista.
export const CYCLE_ICON: Record<string, React.ElementType> = { "In use": CircleDot, Exceeded: TriangleAlert, Scheduled: CalendarClock, Finished: CircleCheck }
const CYCLE_TEXT: Record<string, string> = {
  "In use": "text-emerald-600 dark:text-emerald-400", Exceeded: "text-red-600 dark:text-red-400",
  Scheduled: "text-blue-600 dark:text-blue-400", Finished: "text-indigo-600 dark:text-indigo-400",
}

/** Botão que abre os detalhes da obra; com `label`, botão com texto, senão só o ícone. */
export function SiteDetailsButton({ siteId, label }: { siteId: string; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {label
        ? <Button size="sm" variant="outline" className="h-7" onClick={() => setOpen(true)}><Info className="h-3.5 w-3.5" /> {label}</Button>
        : <Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label="Jobsite details" title="Jobsite details" onClick={() => setOpen(true)}>
            <CalendarDays className="h-3.5 w-3.5" />
          </Button>}
      {open && <SiteDetails siteId={siteId} onClose={() => setOpen(false)} />}
    </>
  )
}

// Detalhes da obra, no modelo do SiteDetailsModal do Machines (F-20 a F-22, F-24): as alocações (ciclos) da
// obra à esquerda; à direita, o calendário da máquina do ciclo escolhido, a linha do tempo do ciclo e o
// histórico de quais máquinas passaram pela obra.
function SiteDetails({ siteId, onClose }: { siteId: string; onClose: () => void }) {
  const { data } = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<EventDetail>("allocation_events") })
  const users = useQuery({ queryKey: ["machines", "users"], queryFn: () => machinesService.table<MachineUser>("users") })
  const [status, setStatus] = useState("")
  const [tab, setTab] = useState<"calendar" | "history" | "machines">("calendar")
  const [cycleId, setCycleId] = useState<string | null>(null)
  const [month, setMonth] = useState<Date | null>(null)
  const today = iso(new Date())

  const site = data?.sites.find(s => s.id === siteId)
  const machines = useMemo(() => new Map((data?.machines ?? []).map(m => [m.id, m])), [data])
  const cycles = useMemo(() => (data?.periods ?? [])
    .filter(p => p.siteId === siteId && p.kind === "allocation")
    .sort((a, b) => b.start.localeCompare(a.start)), [data, siteId])
  const shown = cycles.filter(p => !status || periodTone(p).label === status)
  const cycle = cycles.find(p => p.id === cycleId) ?? shown[0]
  const end = (p: AllocationPeriod) => p.actualEnd ?? (p.status === "scheduled" ? p.plannedEnd ?? p.start : today)

  const pick = (p: AllocationPeriod) => { setCycleId(p.id); setMonth(null) }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-3 p-4 sm:max-w-5xl sm:p-6 lg:h-[44rem]">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0"><SiteName title={site?.title} /><span className="mt-0.5 block text-xs font-normal text-muted-foreground">{site?.address}</span></span>
          </DialogTitle>
        </DialogHeader>

        {!data ? <p className="text-sm text-muted-foreground">Loading...</p> : (
          <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto lg:grid-cols-[20rem_minmax(0,1fr)] lg:overflow-hidden">
            <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border max-lg:max-h-80">
              <div className="flex shrink-0 items-center gap-2 border-b bg-muted p-2">
                <IconSelect icon={ListFilter} value={status} onChange={setStatus} className="flex-1"
                  options={[{ value: "", label: "All allocations", Icon: ListFilter }, ...CYCLE_STATUS.map(s => ({ value: s, label: s, Icon: CYCLE_ICON[s] }))]} />
                <span className="rounded-md bg-background px-1.5 text-xs tabular-nums text-muted-foreground">{shown.length}</span>
              </div>
              <div className="grid min-h-0 content-start gap-1 overflow-y-auto p-2">
                {shown.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">{cycles.length ? "No allocation with this status." : "No machine has been on this jobsite yet."}</p>}
                {shown.map(p => {
                  const m = machines.get(p.machineId)
                  const tone = periodTone(p)
                  const Cond = CYCLE_ICON[tone.label] ?? CircleDot
                  const on = p.id === cycle?.id
                  return (
                    <button key={p.id} type="button" onClick={() => pick(p)} aria-pressed={on}
                      className={`flex items-center gap-3 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-muted ${on ? "bg-primary/10 ring-1 ring-primary" : ""}`}>
                      {m ? <TypeImage typeId={m.machineType.id} attachment={m.machineType.isAttachment} className="h-10 w-12" /> : <span className="h-10 w-12" />}
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate font-medium">{m?.unitNumber ?? "Unknown"} <span className="text-xs font-normal text-muted-foreground">{m?.machineType.name}</span></span>
                          <span className={`flex shrink-0 items-center gap-1 text-xs font-medium ${CYCLE_TEXT[tone.label] ?? "text-muted-foreground"}`}><Cond className="h-3.5 w-3.5" />{tone.label}</span>
                        </span>
                        <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                          <span className="flex-1">{short(p.start)} to {p.actualEnd ? short(p.actualEnd) : p.status === "scheduled" ? "?" : "today"}{p.lotBuildingNumber ? `, Lot ${p.lotBuildingNumber}` : ""}</span>
                          <span>{p.daysUsed}/{p.daysPlanned} d</span>
                          {p.cost > 0 && <span className="font-medium text-foreground">{money(p.cost)}</span>}
                        </span>
                        {!p.actualEnd && m?.currentSiteId === siteId && (m.currentStatus === "maintenance" || m.currentStatus === "in_transit") && (
                          <span className={`flex items-center gap-1 text-[11px] font-medium ${m.currentStatus === "maintenance" ? "text-orange-600 dark:text-orange-400" : "text-purple-600 dark:text-purple-400"}`}>
                            {m.currentStatus === "maintenance" ? <Wrench className="h-3 w-3" /> : <Truck className="h-3 w-3" />}{m.currentStatus === "maintenance" ? "In maintenance" : "In transit"}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="flex min-h-0 flex-col gap-3 overflow-hidden">
              <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)}>
                <TabsList className="w-full sm:w-auto">
                  <TabsTrigger value="calendar"><CalendarDays className="h-3.5 w-3.5" /> Calendar</TabsTrigger>
                  <TabsTrigger value="history"><History className="h-3.5 w-3.5" /> Events</TabsTrigger>
                  <TabsTrigger value="machines"><Tractor className="h-3.5 w-3.5" /> Machines</TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                {tab === "machines" ? <MachineHistory cycles={cycles} machines={machines} end={end} onPick={p => { pick(p); setTab("calendar") }} />
                  : !cycle ? <p className="text-sm text-muted-foreground">Choose an allocation to see its {tab === "calendar" ? "calendar" : "events"}.</p>
                  : tab === "calendar" ? (
                    <SiteCalendar siteId={siteId} cycle={cycle} periods={data.periods} today={today}
                      end={end(cycle)} month={month ?? new Date(`${(cycle.actualEnd ? cycle.start : cycle.status === "scheduled" ? cycle.start : today).slice(0, 7)}-01T12:00:00`)} setMonth={setMonth} />
                  ) : (
                    <CycleEvents events={(events.data ?? []).filter(e => (e.machine_id === cycle.machineId || e.extension_id === cycle.machineId) && e.event_date.slice(0, 10) >= cycle.start && e.event_date.slice(0, 10) <= end(cycle))}
                      loading={events.isLoading} title={siteId => data.sites.find(x => x.id === siteId)?.title} who={id => users.data?.find(u => u.id === id)?.nome} />
                  )}
              </div>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Calendário de uso da obra (F-21): o dia pinta com o estado da máquina do ciclo nesta obra; contorno âmbar
// quando ela estava em outra obra naquele dia (como no Machines); o número no canto é quantas máquinas
// estavam na obra no dia.
function SiteCalendar({ siteId, cycle, periods, today, end, month, setMonth }: {
  siteId: string; cycle: AllocationPeriod; periods: AllocationPeriod[]; today: string; end: string; month: Date; setMonth: (d: Date) => void
}) {
  const mine = periods.filter(p => p.machineId === cycle.machineId)
  const here = periods.filter(p => p.siteId === siteId && p.kind === "allocation")
  const covers = (p: AllocationPeriod, d: string) => p.start <= d && d <= (p.actualEnd ?? (p.status === "scheduled" ? p.plannedEnd : today) ?? p.start)
  // Só os meses do ciclo escolhido (MA-25), até o fim planejado se ele vier depois.
  const max = [end, cycle.plannedEnd ?? end].reduce((a, b) => (b > a ? b : a))

  return (
    <MonthCalendar month={month} setMonth={setMonth} min={cycle.start} max={max}
      day={(d, n) => {
        // Manutenção na obra não tira a máquina dela: vale a alocação que cobre o dia.
        const p = mine.find(x => x.kind === "allocation" && x.siteId === siteId && covers(x, d))
        const away = !p && mine.some(x => x.kind === "allocation" && covers(x, d))
        const tone = p ? dayTone(p, d) : null
        const count = here.filter(x => covers(x, d)).length
        return (
          <div key={d} title={away ? "At another jobsite" : undefined}
            className={`relative flex h-full min-h-11 items-start rounded-md border p-1.5 text-xs tabular-nums
              ${p && tone ? `${tone.cls} border-transparent font-semibold text-white` : "bg-muted/30 text-muted-foreground"}
              ${away ? "border-2 border-amber-500 text-amber-700 dark:text-amber-400" : ""} ${d === today ? "ring-2 ring-foreground ring-offset-1 ring-offset-background" : ""}`}>
            {n}
            {count > 0 && <span className={`absolute right-1.5 bottom-1 text-[10px] ${p ? "text-white/90" : "text-muted-foreground"}`}>{count}</span>}
          </div>
        )
      }}
      legend={<>
        {CYCLE_LEGEND.map(l => <LegendItem key={l.label} label={l.label} mark={<span className={`h-2.5 w-2.5 rounded-sm ${l.cls}`} />} />)}
        <LegendItem label="Elsewhere" mark={<span className="h-2.5 w-2.5 rounded-sm border-2 border-amber-500" />} />
        <LegendItem label="Machines on site that day" mark={<span className="font-semibold text-foreground">n</span>} />
      </>} />
  )
}

// Linha do tempo do ciclo (F-22): os eventos da máquina entre o início e o fim da alocação, cada um com o
// cartão completo (quem registrou, quem validou, observações, anexos), como no histórico da máquina (MA-24).
function CycleEvents({ events, loading, title, who }: {
  events: EventDetail[]; loading: boolean; title: (siteId: string) => string | undefined; who: (id: string | null) => string | undefined
}) {
  if (loading) return <p className="text-sm text-muted-foreground">Loading events...</p>
  const list = events.filter(e => EVENT_TYPES[e.event_type]).sort((a, b) => a.event_date.localeCompare(b.event_date))
  if (!list.length) return <p className="text-sm text-muted-foreground">No event recorded in this allocation.</p>
  return (
    <div className="grid gap-2">
      {list.map(e => <EventCard key={e.id} e={e} siteTitle={e.site_id ? title(e.site_id) : undefined} createdBy={who(e.created_by)} />)}
    </div>
  )
}

// Histórico de máquinas da obra (F-24): cada máquina que passou por aqui, quando e quanto custou.
function MachineHistory({ cycles, machines, end, onPick }: {
  cycles: AllocationPeriod[]; machines: Map<string, Machine>
  end: (p: AllocationPeriod) => string; onPick: (p: AllocationPeriod) => void
}) {
  const groups = [...cycles.reduce((g, p) => g.set(p.machineId, [...(g.get(p.machineId) ?? []), p]), new Map<string, AllocationPeriod[]>())]
  if (!groups.length) return <p className="text-sm text-muted-foreground">No machine has been on this jobsite yet.</p>
  return (
    <div className="divide-y rounded-xl border">
      {groups.map(([id, ps]) => {
        const m = machines.get(id)
        const first = ps[ps.length - 1], last = ps[0]
        const open = ps.some(p => !p.actualEnd && p.status !== "scheduled")
        return (
          <button key={id} type="button" onClick={() => onPick(last)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60">
            {m ? <TypeImage typeId={m.machineType.id} attachment={m.machineType.isAttachment} className="h-10 w-12" /> : <span className="h-10 w-12" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{m?.unitNumber ?? "Unknown"} <span className="text-xs font-normal text-muted-foreground">{m?.machineType.name}</span></span>
              <span className="block text-xs tabular-nums text-muted-foreground">
                {short(first.start)} to {open ? "today" : short(end(last))}{ps.length > 1 ? `, ${ps.length} allocations` : ""}
              </span>
            </span>
            <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
              {ps.reduce((n, p) => n + p.daysUsed, 0)} days
              {ps.some(p => p.cost > 0) && <span className="block font-medium text-foreground">{money(ps.reduce((n, p) => n + p.cost, 0))}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
