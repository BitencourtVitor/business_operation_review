"use client"

import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  CalendarDays, ChevronDown, ChevronLeft, FileBarChart, Info, ListFilter, Map as MapIcon, MapPin, Search, Tractor, Warehouse,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageSkeleton } from "@/components/common/page-skeleton"
import { FieldInput, IconSelect } from "@/components/common/form-fields"
import { machinesService, type Machine, type MachineStatus } from "@/services/machines.service"
import { MachinesMap, type SitePin } from "./_components/machines-map"
import { MachineCalendar } from "./_components/machine-calendar"
import { ReportsDialog } from "./_components/reports-dialog"
import { Block } from "./_components/block"
import { MachineDialog } from "./_components/machine-dialog"
import { iso, short, STATUS } from "./_lib/status"

// Machine Management (MA-1): a visão do Premium Machines dentro do BOR. Por ora
// com amostra fictícia no formato da API pedida ao Machines.


const FLOAT = "rounded-xl border bg-card/95 shadow-md backdrop-blur"
const MAP_LEGEND = [
  { label: "Machine over plan", hex: "#ef4444" },
  { label: "In use", hex: STATUS.allocated.hex },
  { label: "Arriving in 14 days", hex: STATUS.scheduled.hex },
  { label: "Empty", hex: STATUS.available.hex },
  { label: "Headquarters", hex: "#0f172a", square: true },
]

export default function MachinesPage() {
  const { data, isLoading } = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const [view, setView] = useState<"map" | "calendar" | "machines">("map")
  const [site, setSite] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [siteQuery, setSiteQuery] = useState("")
  const [listOpen, setListOpen] = useState(true)
  const [onlyActive, setOnlyActive] = useState(false)
  const [open, setOpen] = useState<Machine | null>(null)
  const [status, setStatus] = useState<MachineStatus | "">("")
  const [type, setType] = useState("")
  const [query, setQuery] = useState("")
  const [month, setMonth] = useState(() => new Date())
  const [calId, setCalId] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [reports, setReports] = useState(false)
  const today = iso(new Date())

  const sites = useMemo(() => new Map((data?.sites ?? []).map(s => [s.id, s])), [data])
  const machines = useMemo(() => (data?.machines ?? []).filter(m =>
    (!status || m.currentStatus === status) && (!type || m.machineType.id === type)
    && (!onlyActive || (!!m.currentSiteId && !sites.get(m.currentSiteId)?.isHeadquarters))
    && (!query || `${m.unitNumber} ${m.machineType.name} ${sites.get(m.currentSiteId ?? "")?.title ?? ""}`.toLowerCase().includes(query.toLowerCase()))
  ), [data, status, type, query, sites, onlyActive])

  // A cor da obra é o pior estado de hoje: passou do planejado, em uso, chega em breve, vazia.
  // Com uma métrica escolhida, o pino conta só as máquinas daquele estado, e a
  // obra sem nenhuma some (a sede fica sempre).
  const allPins = useMemo<SitePin[]>(() => (data?.sites ?? []).filter(s => s.active).map(s => {
    const now = (data?.periods ?? []).filter(p => p.siteId === s.id && p.kind !== "transit" && p.start <= today && !p.actualEnd)
    const soon = (data?.periods ?? []).some(p => p.siteId === s.id && p.status === "scheduled" && p.start <= iso(new Date(Date.now() + 14 * 864e5)))
    const hex = now.some(p => p.status === "exceeded") ? "#ef4444" : now.length ? STATUS.allocated.hex : soon ? STATUS.scheduled.hex : STATUS.available.hex
    return { site: s, count: (data?.machines ?? []).filter(m => m.currentSiteId === s.id && (!status || m.currentStatus === status)).length, hex }
  }), [data, today, status])
  const pins = useMemo(() => allPins.filter(p => p.site.isHeadquarters || p.count > 0 || (!status && !onlyActive)), [allPins, status, onlyActive])

  if (isLoading || !data) return <PageSkeleton />

  const count = (s: MachineStatus) => data.machines.filter(m => m.currentStatus === s).length
  // Cada métrica é um filtro (de novo no mesmo, desliga). "Machines" limpa tudo.
  const kpis = [
    { label: "Machines", value: data.machines.length, dot: "", on: !status && !onlyActive, pick: () => { setStatus(""); setOnlyActive(false) } },
    ...(["allocated", "exceeded", "available", "maintenance", "in_transit"] as MachineStatus[]).map(s => ({
      label: STATUS[s].label, value: count(s), dot: STATUS[s].dot, on: status === s, pick: () => setStatus(status === s ? "" : s),
    })),
    {
      label: "Active sites", value: data.sites.filter(s => !s.isHeadquarters && data.machines.some(m => m.currentSiteId === s.id)).length, dot: "",
      on: onlyActive, pick: () => setOnlyActive(!onlyActive),
    },
  ]
  // A sede só entra na lista quando tem máquina do filtro escolhido (as em manutenção ficam lá).
  const listed = pins.filter(p => (!p.site.isHeadquarters || (status && p.count > 0)) && p.site.title.toLowerCase().includes(siteQuery.toLowerCase()))
    .sort((a, b) => b.count - a.count)
  const picked = site ? sites.get(site) : null
  const atSite = site ? data.machines.filter(m => m.currentSiteId === site) : []
  const upcoming = site ? data.periods.filter(p => p.siteId === site && p.kind === "allocation" && p.status === "scheduled").sort((a, b) => a.start.localeCompare(b.start)) : []
  const byId = new Map(data.machines.map(m => [m.id, m]))
  const calMachine = (calId ? byId.get(calId) : undefined) ?? machines[0]
  // Na coluna do calendário os filtros empilham na largura toda; no cabeçalho da lista, ficam em linha.
  const filters = (wide: boolean) => (
    <>
      <div className={wide ? "w-full" : "w-56"}><FieldInput icon={Search} value={query} onChange={setQuery} placeholder="Unit, type or site" /></div>
      <IconSelect icon={ListFilter} value={status} onChange={v => setStatus(v as MachineStatus | "")} className={wide ? "" : "w-40"}
        options={[{ value: "", label: "All statuses" }, ...(Object.keys(STATUS) as MachineStatus[]).map(s => ({ value: s, label: STATUS[s].label }))]} />
      <IconSelect icon={Tractor} value={type} onChange={setType} className={wide ? "" : "w-40"}
        options={[{ value: "", label: "All types" }, ...[...new Map(data.machines.map(m => [m.machineType.id, m.machineType.name]))].map(([value, label]) => ({ value, label }))]} />
    </>
  )

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="text-lg font-semibold">Machine Management</h1>
          <p className="text-xs text-muted-foreground">Where every machine is, what it is doing and what it costs.</p>
        </div>
        <Tabs value={view} onValueChange={v => setView(v as typeof view)}>
          <TabsList>
            <TabsTrigger value="map"><MapIcon className="h-4 w-4" /> Map</TabsTrigger>
            <TabsTrigger value="calendar"><CalendarDays className="h-4 w-4" /> Calendar</TabsTrigger>
            <TabsTrigger value="machines"><Tractor className="h-4 w-4" /> Machines</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button variant="outline" onClick={() => setReports(true)}><FileBarChart className="h-4 w-4" /> Reports</Button>
      </div>

      {view !== "map" && (
        <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {kpis.map(k => (
            <button key={k.label} type="button" disabled={k.value === 0} onClick={k.pick} aria-pressed={k.on}
              className={`rounded-xl border bg-card px-3 py-2 text-left transition-colors enabled:hover:bg-muted disabled:opacity-45 ${k.on ? "border-primary ring-1 ring-primary" : ""}`}>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">{k.dot && <span className={`h-2 w-2 rounded-full ${k.dot}`} />}{k.label}</p>
              <p className="text-xl font-semibold tabular-nums">{k.value}</p>
            </button>
          ))}
        </div>
      )}

      {/* O mapa ocupa todo o espaço; métricas, obras e legenda flutuam dentro dele. */}
      {view === "map" && (
        <div className="min-h-0 flex-1">
          <MachinesMap pins={pins} selected={site} hovered={hover} onSelect={id => { setSite(id); setListOpen(true) }} onHover={setHover}>
            <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100%-22rem)] flex-wrap gap-2">
              {kpis.map(k => (
                <button key={k.label} type="button" disabled={k.value === 0} onClick={k.pick} aria-pressed={k.on}
                  className={`${FLOAT} pointer-events-auto min-w-24 px-3 py-1.5 text-left transition-colors enabled:hover:bg-muted disabled:opacity-45 ${k.on ? "border-primary ring-1 ring-primary" : ""}`}>
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">{k.dot && <span className={`h-2 w-2 rounded-full ${k.dot}`} />}{k.label}</p>
                  <p className="text-lg leading-tight font-semibold tabular-nums">{k.value}</p>
                </button>
              ))}
            </div>

            {/* Do tamanho do que tem, até a altura do mapa. Passar o mouse numa obra
                acende o pino dela, e o pino sob o mouse acende a linha. */}
            <aside className={`${FLOAT} absolute top-3 right-3 flex max-h-[calc(100%-9.5rem)] w-80 flex-col overflow-hidden`}>
              <div className="flex shrink-0 items-center gap-2 border-b bg-muted/60 px-3 py-2">
                {picked
                  ? <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Back to all sites" onClick={() => setSite(null)}><ChevronLeft className="h-4 w-4" /></Button>
                  : <MapPin className="mx-1.5 h-4 w-4 text-muted-foreground" />}
                <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{picked ? picked.title : `Sites`}</h2>
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={listOpen ? "Collapse" : "Expand"} onClick={() => setListOpen(!listOpen)}>
                  <ChevronDown className={`h-4 w-4 transition-transform ${listOpen ? "" : "-rotate-90"}`} />
                </Button>
              </div>
              {listOpen && !picked && (
                <div className="shrink-0 border-b p-2"><FieldInput icon={Search} value={siteQuery} onChange={setSiteQuery} placeholder="Find a site" /></div>
              )}
              {listOpen && (
                <div className="grid min-h-0 content-start gap-0.5 overflow-y-auto p-2">
                  {!picked && listed.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No site matches.</p>}
                  {!picked && listed.map(p => (
                    <button key={p.site.id} type="button" onClick={() => setSite(p.site.id)} onMouseEnter={() => setHover(p.site.id)} onMouseLeave={() => setHover(null)}
                      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted ${hover === p.site.id ? "bg-muted" : ""} ${p.count === 0 ? "text-muted-foreground" : ""}`}>
                      {p.site.isHeadquarters
                        ? <Warehouse className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        : <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.hex }} />}
                      <span className="min-w-0 flex-1 truncate">{p.site.title}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{p.count ? `${p.count} ${p.count === 1 ? "machine" : "machines"}` : "Empty"}</span>
                    </button>
                  ))}
                  {picked && (
                    <>
                      <p className="px-2 pt-1 text-[11px] text-muted-foreground">{picked.address}</p>
                      <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">On site today</p>
                      {atSite.length === 0 && <p className="px-2 text-sm text-muted-foreground">No machine here today.</p>}
                      {atSite.map(m => <MachineRow key={m.id} m={m} onOpen={() => setOpen(m)} />)}
                      {upcoming.length > 0 && <p className="px-2 pt-3 text-xs font-medium text-muted-foreground">Coming up</p>}
                      {upcoming.map(p => {
                        const m = byId.get(p.machineId)!
                        return (
                          <button key={p.id} type="button" onClick={() => setOpen(m)} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS.scheduled.dot}`} />
                            <span className="min-w-0 flex-1 truncate font-medium">{m.unitNumber} <span className="text-xs font-normal text-muted-foreground">{m.machineType.name}</span></span>
                            <span className="text-xs tabular-nums text-muted-foreground">{short(p.start)}</span>
                          </button>
                        )
                      })}
                    </>
                  )}
                </div>
              )}
            </aside>

            <div className={`${FLOAT} absolute bottom-8 left-3 grid gap-1 px-3 py-2 text-[11px]`}>
              <p className="font-medium text-muted-foreground">Sites today</p>
              {MAP_LEGEND.map(l => (
                <span key={l.label} className="flex items-center gap-2">
                  {l.square
                    ? <Warehouse className="h-3.5 w-3.5 text-muted-foreground" />
                    : <span className="mx-0.5 h-2.5 w-2.5 rounded-full" style={{ background: l.hex }} />}
                  {l.label}
                </span>
              ))}
            </div>
          </MachinesMap>
        </div>
      )}

      {view === "calendar" && (
        <div className="grid min-h-0 flex-1 gap-4 max-lg:overflow-y-auto lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Block icon={Tractor} title="Machines" count={machines.length} className="max-lg:max-h-96">
            <div className="grid shrink-0 gap-2 border-b p-2">{filters(true)}</div>
            <div className="grid min-h-0 content-start gap-0.5 overflow-y-auto p-2">
              {machines.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No machine matches.</p>}
              {machines.map(m => (
                <MachineRow key={m.id} m={m} site={sites.get(m.currentSiteId ?? "")?.title} on={m.id === calMachine?.id} onOpen={() => { setCalId(m.id); setDay(null) }} />
              ))}
            </div>
          </Block>
          {calMachine ? (
            <Block icon={CalendarDays} title={<>{calMachine.unitNumber} <span className="font-normal text-muted-foreground">{calMachine.machineType.name}</span></>}
              actions={<Button size="sm" variant="outline" onClick={() => setOpen(calMachine)}><Info className="h-3.5 w-3.5" /> Details</Button>}>
              <MachineCalendar machine={calMachine} periods={data.periods} sites={sites} month={month} setMonth={setMonth} day={day} setDay={setDay} />
            </Block>
          ) : (
            <Block icon={CalendarDays} title="Calendar"><p className="p-4 text-sm text-muted-foreground">Choose a machine to see its calendar.</p></Block>
          )}
        </div>
      )}

      {view === "machines" && (
        <Block icon={Tractor} title="Machines" count={machines.length} className="flex-1"
          actions={<div className="hidden items-center gap-2 md:flex">{filters(false)}</div>}>
          <div className="grid shrink-0 gap-2 border-b p-2 md:hidden">{filters(true)}</div>
          <div className="min-h-0 flex-1 divide-y overflow-y-auto">
            {machines.length === 0 && <p className="p-4 text-sm text-muted-foreground">No machine matches.</p>}
            {machines.map(m => {
              const st = STATUS[m.currentStatus]
              return (
                <button key={m.id} type="button" onClick={() => setOpen(m)}
                  className="grid w-full grid-cols-[minmax(0,12rem)_minmax(0,1fr)_minmax(0,9rem)] items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/60">
                  <span className="truncate text-sm font-medium">{m.unitNumber} <span className="text-xs font-normal text-muted-foreground">{m.machineType.name}</span></span>
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                    <span className="truncate">{st.label}{m.currentSiteId ? `: ${sites.get(m.currentSiteId)?.title}` : ""}</span>
                    {m.currentSince && <span className="shrink-0 text-xs text-muted-foreground">since {short(m.currentSince)}</span>}
                  </span>
                  <span className="truncate text-right text-xs text-muted-foreground">{m.ownershipType === "rented" ? m.supplier?.name : "Owned"}</span>
                </button>
              )
            })}
          </div>
        </Block>
      )}

      {reports && <ReportsDialog machines={data.machines} sites={data.sites} onClose={() => setReports(false)} />}
      {open && <MachineDialog machine={open} periods={data.periods} sites={sites} onClose={() => setOpen(null)} />}
    </div>
  )
}

function MachineRow({ m, site, on, onOpen }: { m: Machine; site?: string; on?: boolean; onOpen: () => void }) {
  const st = STATUS[m.currentStatus]
  return (
    <button type="button" onClick={onOpen} aria-pressed={on}
      className={`flex items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted ${on ? "bg-primary/10 ring-1 ring-primary" : ""}`}>
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{m.unitNumber} <span className="text-xs font-normal text-muted-foreground">{m.machineType.name}</span></span>
        {site !== undefined && <span className="block truncate text-xs text-muted-foreground">{st.label}{site ? `: ${site}` : ""}</span>}
      </span>
    </button>
  )
}
