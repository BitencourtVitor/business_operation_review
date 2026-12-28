"use client"

import { useMemo, useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  CalendarClock, CalendarDays, FileBarChart, Info, PanelLeftClose, PanelLeftOpen, ListFilter, Map as MapIcon, Puzzle, MapPin, Pencil, Plus, Search, Tractor, Warehouse, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageSkeleton } from "@/components/common/page-skeleton"
import { FieldInput, IconSelect } from "@/components/common/form-fields"
import { machinesService, type Machine, type MachineStatus } from "@/services/machines.service"
import { MachinesMap, type SitePin } from "./_components/machines-map"
import { MachineCalendar } from "./_components/machine-calendar"
import { ReportsSection } from "./_components/reports-section"
import { Block, FilterBar, GLASS, HEADER_TABS } from "./_components/block"
import { MachineDialog } from "./_components/machine-dialog"
import { EventsSection } from "./_components/events-section"
import { MachineForm } from "./_components/machine-form"
import { JobsitesSection } from "./_components/jobsites-section"
import { TypeImage } from "./_components/type-image"
import { TypesSection, type TypeDraft } from "./_components/types-section"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { HoldButton } from "@/components/common/hold-button"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import type { MachineRow, MachineTypeRow } from "@/services/machines.service"
import { SiteName } from "./_components/site-name"
import { SiteDetailsButton } from "./_components/site-details"
import { iso, short, STATUS } from "./_lib/status"
import { CircleX, Power, PowerOff } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { MachineEvent, SiteRow } from "@/services/machines.service"
import { EventForm } from "./_components/event-form"
import { Tip } from "./_components/tip"
import { money, statusOf } from "./_lib/status"

// Machine Management: o Premium Machines dentro do BOR (migração decidida em 18/12/2026, ver
// BOR2/docs/premium-machines-decisoes.md). A página tem a própria sidebar; o mapa é a tela inicial.
const SECOES = [
  { id: "map", label: "Map", icon: MapIcon },
  { id: "jobsites", label: "Jobsites", icon: MapPin },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "machines", label: "Machines", icon: Tractor },
  { id: "events", label: "Events", icon: CalendarClock },
  { id: "reports", label: "Reports", icon: FileBarChart },
] as const
// O que a busca do topo procura em cada seção (MA-20).
const BUSCA: Record<(typeof SECOES)[number]["id"], string> = {
  map: "Find a site", jobsites: "Name, address or Forecast", calendar: "Unit, type or site", machines: "Unit, type or site",
  events: "Unit, site, note or person", reports: "Find a report",
}


const FLOAT = "rounded-xl border bg-card/85 shadow-md backdrop-blur-md"
const MAP_LEGEND = [
  { label: "Machine over plan", hex: "#ef4444" },
  { label: "In use", hex: STATUS.allocated.hex },
  { label: "Arriving in 14 days", hex: STATUS.scheduled.hex },
  { label: "Empty", hex: STATUS.available.hex },
  { label: "Headquarters", hex: "#0f172a", square: true },
]

export default function MachinesPage() {
  const { data, isLoading } = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const [view, setView] = useState<(typeof SECOES)[number]["id"]>("map")
  const [site, setSite] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [onlyActive, setOnlyActive] = useState(false)
  const [open, setOpen] = useState<Machine | null>(null)
  const [status, setStatus] = useState<MachineStatus | "">("")
  const [type, setType] = useState("")
  const [query, setQuery] = useState("")
  const [month, setMonth] = useState(() => new Date())
  const [calId, setCalId] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [typeEdit, setTypeEdit] = useState<TypeDraft | null>(null)
  const [navOpen, setNavOpen] = useState(true)
  const [mTab, setMTab] = useState<"units" | "types">("units")
  const [mForm, setMForm] = useState<MachineRow | "new" | null>(null)
  const qc = useQueryClient()
  // Linhas cruas das tabelas para os formulários (a lista da página vem calculada pela API).
  const rows = useQuery({ queryKey: ["machines", "machines"], queryFn: () => machinesService.table<MachineRow>("machines") })
  const types = useQuery({ queryKey: ["machines", "machine_types"], queryFn: () => machinesService.table<MachineTypeRow>("machine_types") })
  // Máquina não se apaga, desativa (F-33/F-34): o histórico de eventos fica. Alocada não desativa
  // antes de encerrar a alocação, e o aviso já oferece o evento de encerramento.
  const setActive = useMutation({
    mutationFn: ({ id, ativo }: { id: string; ativo: boolean }) => machinesService.save("machines", { ativo }, id),
    onSuccess: (_, v) => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success(v.ativo ? "Machine reactivated" : "Machine deactivated") },
    onError: (e: Error) => toast.error(e.message),
  })
  const [blocked, setBlocked] = useState<Machine | null>(null)
  const [endForm, setEndForm] = useState<Partial<MachineEvent> | null>(null)
  const siteRows = useQuery({ queryKey: ["machines", "sites"], queryFn: () => machinesService.table<SiteRow>("sites") })
  const today = iso(new Date())

  const sites = useMemo(() => new Map((data?.sites ?? []).map(s => [s.id, s])), [data])
  const machines = useMemo(() => (data?.machines ?? []).filter(m =>
    (!status || m.currentStatus === status) && (!type || m.machineType.id === type)
    && (!onlyActive || (!!m.currentSiteId && !sites.get(m.currentSiteId)?.isHeadquarters))
    && (view === "map" || !query || `${m.unitNumber} ${m.machineType.name} ${sites.get(m.currentSiteId ?? "")?.title ?? ""}`.toLowerCase().includes(query.toLowerCase()))
  ), [data, status, type, query, sites, onlyActive, view])

  // A cor da obra é o pior estado de hoje: passou do planejado, em uso, chega em breve, vazia.
  // Com uma métrica escolhida, o pino conta só as máquinas daquele estado, e a
  // obra sem nenhuma some (a sede fica sempre).
  const allPins = useMemo<SitePin[]>(() => (data?.sites ?? []).filter(s => s.active).map(s => {
    const now = (data?.periods ?? []).filter(p => p.siteId === s.id && p.kind !== "transit" && p.start <= today && !p.actualEnd)
    const soon = (data?.periods ?? []).some(p => p.siteId === s.id && p.status === "scheduled" && p.start <= iso(new Date(Date.now() + 14 * 864e5)))
    const hex = now.some(p => p.status === "exceeded") ? "#ef4444" : now.length ? STATUS.allocated.hex : soon ? STATUS.scheduled.hex : STATUS.available.hex
    return { site: s, count: (data?.machines ?? []).filter(m => m.currentSiteId === s.id && (!status || m.currentStatus === status)).length, hex }
  }), [data, today, status])
  // Obra vazia não aparece no mapa; a sede, sempre.
  const pins = useMemo(() => allPins.filter(p => p.site.isHeadquarters || p.count > 0), [allPins])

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
  // Busca: obras no mapa cujo nome ou endereço tem o texto digitado.
  const found = view === "map" && query ? pins.filter(p => `${p.site.title} ${p.site.address}`.toLowerCase().includes(query.toLowerCase())) : []
  const picked = site ? sites.get(site) : null
  const atSite = site ? data.machines.filter(m => m.currentSiteId === site) : []
  const upcoming = site ? data.periods.filter(p => p.siteId === site && p.kind === "allocation" && p.status === "scheduled").sort((a, b) => a.start.localeCompare(b.start)) : []
  const byId = new Map(data.machines.map(m => [m.id, m]))
  const calMachine = (calId ? byId.get(calId) : undefined) ?? machines[0]
  // A busca é a do topo (MA-20); aqui ficam status e tipo, lado a lado.
  const filters = (
    <>
      <IconSelect icon={ListFilter} value={status} onChange={v => setStatus(v as MachineStatus | "")} className="min-w-0 flex-1 sm:max-w-52"
        options={[{ value: "", label: "All statuses" }, ...(Object.keys(STATUS) as MachineStatus[]).map(s => ({ value: s, label: STATUS[s].label }))]} />
      <IconSelect icon={Tractor} value={type} onChange={setType} className="min-w-0 flex-1 sm:max-w-60"
        options={[{ value: "", label: "All types" }, ...[...new Map(data.machines.map(m => [m.machineType.id, m.machineType.name]))].map(([value, label]) => ({ value, label }))]} />
    </>
  )
  // Métricas numa linha só, sem quebrar nem rolar (MA-21): cada uma leva a mesma fração da largura da tela,
  // e o rótulo encurta com reticências quando a tela aperta. No celular, duas linhas (MA-52).
  const kpiRow = (float: boolean) => (
    <div className={`grid shrink-0 grid-cols-4 gap-1.5 sm:flex lg:gap-2 ${float ? "pointer-events-none" : ""}`}>
      {kpis.map(k => (
        <button key={k.label} type="button" disabled={k.value === 0} onClick={k.pick} aria-pressed={k.on}
          className={`${float ? `${FLOAT} pointer-events-auto` : `rounded-xl border ${GLASS}`} min-w-0 flex-1 basis-0 px-2 py-1.5 text-left lg:px-3 transition-colors enabled:hover:bg-muted disabled:opacity-45 ${k.on ? "border-primary ring-1 ring-primary" : ""}`}>
          <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">{k.dot && <span className={`h-2 w-2 shrink-0 rounded-full ${k.dot}`} />}<span className="truncate">{k.label}</span></p>
          <p className="text-lg leading-tight font-semibold tabular-nums">{k.value}</p>
        </button>
      ))}
    </div>
  )

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="mr-auto">
          <h1 className="text-lg font-semibold">Machine Management</h1>
          <p className="text-xs text-muted-foreground">Where every machine is, what it is doing and what it costs.</p>
        </div>
        {/* Busca única da página (MA-20): filtra a seção aberta; no mapa, lista as obras e leva até a escolhida. */}
        {/* No celular as seções viram um seletor ao lado da busca, e o menu lateral some: sobra espaço para o mapa. */}
        <div className="flex w-full gap-2 sm:w-auto">
        <IconSelect icon={SECOES.find(s => s.id === view)?.icon ?? MapIcon} value={view} onChange={v => setView(v as typeof view)}
          className="w-36 shrink-0 sm:hidden" options={SECOES.map(s => ({ value: s.id, label: s.label }))} />
        <div className="relative z-40 min-w-0 flex-1 sm:w-80 sm:flex-none">
          <FieldInput icon={Search} value={query} onChange={setQuery} placeholder={BUSCA[view]} aria-label="Search" />
          {view === "map" && query && (
            <div className={`${FLOAT} absolute top-full right-0 left-0 mt-1.5 grid max-h-80 gap-0.5 overflow-y-auto p-1.5`}>
              {found.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No site matches.</p>}
              {found.map(p => (
                <button key={p.site.id} type="button" onClick={() => { setSite(p.site.id); setQuery("") }}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
                  {p.site.isHeadquarters ? <Warehouse className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.hex }} />}
                  <SiteName title={p.site.title} className="flex-1" />
                  <span className="text-xs tabular-nums text-muted-foreground">{p.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Duas sidebars: a do BOR por fora e esta, das máquinas, por dentro do conteúdo. */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 sm:flex-row sm:gap-4">
      <nav aria-label="Machine Management"
        className={`flex shrink-0 gap-1 overflow-hidden rounded-xl border bg-card/40 p-1.5 max-sm:hidden sm:flex-col sm:p-2 sm:transition-[width] sm:duration-200 sm:ease-out ${navOpen ? "sm:w-44" : "sm:w-[3.25rem]"}`}>
        {SECOES.map(s => ({ ...s, on: view === s.id, act: () => setView(s.id) })).map(s => {
          const btn = (
            <button key={s.id} type="button" onClick={s.act} aria-current={s.on ? "page" : undefined} aria-label={s.label}
              className={`flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors hover:bg-muted ${s.on ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground"}`}>
              <s.icon className="h-4 w-4 shrink-0" />
              <span className={`transition-opacity duration-150 ${navOpen ? "opacity-100" : "sm:opacity-0"}`}>{s.label}</span>
            </button>
          )
          // Menu recolhido mostra só o ícone: o nome aparece no tooltip.
          return navOpen ? btn : <Tip key={s.id} label={s.label} side="right">{btn}</Tip>
        })}
        <button type="button" onClick={() => setNavOpen(!navOpen)} aria-label={navOpen ? "Collapse menu" : "Expand menu"}
          className="mt-auto flex h-9 shrink-0 items-center gap-2.5 max-sm:hidden rounded-md px-2.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted">
          {navOpen ? <PanelLeftClose className="h-4 w-4 shrink-0" /> : <PanelLeftOpen className="h-4 w-4 shrink-0" />}
          <span className={`transition-opacity duration-150 ${navOpen ? "opacity-100" : "opacity-0"}`}>Collapse</span>
        </button>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 max-sm:overflow-y-auto">

      {(view === "calendar" || view === "machines") && kpiRow(false)}

      {/* O mapa ocupa todo o espaço; métricas, obras e legenda flutuam dentro dele. */}
      {view === "map" && (
        <div className="min-h-0 flex-1">
          <MachinesMap pins={pins} selected={site} hovered={hover} onSelect={setSite} onHover={setHover} popup={picked && (
            <div className="w-[23rem] max-w-[calc(100vw-3rem)] overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xl">
              <div className="flex items-start gap-2 border-b bg-muted/60 px-3 py-2">
                {picked.isHeadquarters ? <Warehouse className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /> : <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold"><SiteName title={picked.title} /></h2>
                  <p className="mt-0.5 break-words text-[11px] text-muted-foreground">{picked.address}</p>
                </div>
                <SiteDetailsButton siteId={picked.id} label="Details" />
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Close" onClick={() => setSite(null)}><X className="h-4 w-4" /></Button>
              </div>
              <div className="grid max-h-72 content-start gap-0.5 overflow-y-auto p-2">
                <p className="px-2 text-xs font-medium text-muted-foreground">On site today</p>
                {atSite.length === 0 && <p className="px-2 text-sm text-muted-foreground">No machine here today.</p>}
                {atSite.map(m => {
                  // Custo estimado da alocação em aberto nesta obra, calculado pela API.
                  const cost = data.periods.find(p => p.machineId === m.id && p.siteId === site && p.kind === "allocation" && !p.actualEnd && p.status !== "scheduled")?.cost
                  return (
                    <MachineRow key={m.id} m={m} onOpen={() => setOpen(m)}
                      aside={cost ? <Tip label="Estimated cost so far"><span className="shrink-0 text-xs font-medium tabular-nums">{money(cost)}</span></Tip> : null} />
                  )
                })}
                {upcoming.length > 0 && <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">Coming up</p>}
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
              </div>
            </div>
          )}>
            <div className="absolute top-3 right-3 left-3">{kpiRow(true)}</div>

            {/* Legenda acima do logo do Mapbox, que fica sozinho no canto de baixo. */}
            <div className={`${FLOAT} absolute bottom-12 left-3 gap-x-3 gap-y-1 px-3 py-2 text-[11px] max-sm:right-14 max-sm:flex max-sm:flex-wrap sm:grid`}>
              <p className="font-medium text-muted-foreground max-sm:hidden">Sites today</p>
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
        <div className="grid min-h-0 flex-1 gap-4 max-lg:overflow-y-auto max-sm:flex-none max-sm:overflow-visible lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Block icon={Tractor} title="Machines" count={machines.length} className="max-lg:max-h-96">
            <FilterBar>{filters}</FilterBar>
            <div className="flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto p-2">
              {machines.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No machine matches.</p>}
              {machines.map(m => (
                <MachineRow key={m.id} m={m} site={sites.get(m.currentSiteId ?? "")?.title ?? ""} on={m.id === calMachine?.id} onOpen={() => { setCalId(m.id); setDay(null) }} />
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
        <Block icon={Tractor} title={mTab === "units" ? "Machines" : "Types & extensions"} className="flex-1 max-sm:min-h-[80vh] max-sm:flex-none"
          count={mTab === "units" ? machines.length : (types.data ?? []).filter(t => !query || t.nome.toLowerCase().includes(query.toLowerCase())).length}
          actions={<>
            <Tabs value={mTab} onValueChange={v => setMTab(v as typeof mTab)}>
              <TabsList className={HEADER_TABS}><TabsTrigger value="units"><Tractor className="h-3.5 w-3.5" /> Machines</TabsTrigger><TabsTrigger value="types"><Puzzle className="h-3.5 w-3.5" /> Types & extensions</TabsTrigger></TabsList>
            </Tabs>
            {mTab === "units"
              ? <Button size="sm" onClick={() => setMForm("new")}><Plus className="h-4 w-4" /> New machine</Button>
              : <Button size="sm" onClick={() => setTypeEdit({ nome: "", is_attachment: false })}><Plus className="h-4 w-4" /> New type</Button>}
          </>}>
          {mTab === "types" ? <TypesSection types={types.data ?? []} machines={rows.data ?? []} query={query} edit={typeEdit} setEdit={setTypeEdit} /> : (
            <>
              <FilterBar>{filters}</FilterBar>
              <div className="min-h-0 flex-1 divide-y overflow-y-auto">
                {machines.length === 0 && <p className="p-4 text-sm text-muted-foreground">No machine matches.</p>}
                {machines.map(m => {
                  const st = m.active ? statusOf(m) : { label: "Inactive", dot: "bg-zinc-300 dark:bg-zinc-600" }
                  const row = rows.data?.find(r => r.id === m.id)
                  // Custo estimado da alocação em curso (MachinesTab do Machines), calculado pela API no período.
                  const cost = data.periods.find(p => p.machineId === m.id && p.kind === "allocation" && !p.actualEnd && p.start <= today)?.cost
                  return (
                    <div key={m.id} className={`group flex items-center gap-2 pr-3 hover:bg-muted/60 ${m.active ? "" : "opacity-60"}`}>
                      <button type="button" onClick={() => setOpen(m)}
                        className="grid min-w-0 flex-1 gap-1 px-4 py-2.5 text-left sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,9rem)] sm:items-center sm:gap-3">
                        <span className="flex min-w-0 items-center gap-3"><TypeImage typeId={m.machineType.id} className="h-9 w-12" />
                          <span className="truncate text-sm font-medium">{m.unitNumber} <span className="text-xs font-normal text-muted-foreground">{m.machineType.name}</span></span></span>
                        <span className="flex min-w-0 items-start gap-2 text-sm">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                          <span className="min-w-0">
                            <span className="block text-xs text-muted-foreground">{st.label}{m.currentSince ? ` since ${short(m.currentSince)}` : ""}</span>
                            {m.currentSiteId && <SiteName title={sites.get(m.currentSiteId)?.title} />}
                          </span>
                        </span>
                        <span className="min-w-0 text-xs text-muted-foreground sm:text-right">
                          <span className="block truncate">{m.ownershipType === "rented" ? m.supplier?.name : "Owned"}</span>
                          {cost ? <span className="block truncate tabular-nums">Allocation cost <span className="font-medium text-foreground">{money(cost)}</span></span> : null}
                        </span>
                      </button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label={`Edit ${m.unitNumber}`}
                        disabled={!row} onClick={() => row && setMForm(row)}><Pencil className="h-3.5 w-3.5" /></Button>
                      {!m.active ? (
                        <Tip label="Reactivate"><Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Reactivate ${m.unitNumber}`}
                          onClick={() => setActive.mutate({ id: m.id, ativo: true })}><Power className="h-3.5 w-3.5" /></Button></Tip>
                      ) : m.currentStatus === "allocated" || m.currentStatus === "exceeded" ? (
                        <Tip label="Deactivate"><Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label={`Deactivate ${m.unitNumber}`}
                          onClick={() => setBlocked(m)}><PowerOff className="h-3.5 w-3.5" /></Button></Tip>
                      ) : (
                        <HoldButton tone="danger" aria-label={`Hold to deactivate ${m.unitNumber}`} onConfirmar={() => setActive.mutate({ id: m.id, ativo: false })} className="h-7 w-7">
                          <PowerOff className="h-3.5 w-3.5" />
                        </HoldButton>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </Block>
      )}

      {view === "events" && <EventsSection periods={data.periods} query={query} />}
      {view === "jobsites" && <JobsitesSection machines={data.machines} query={query} onPick={id => { setView("map"); setSite(id); setQuery("") }} />}
      {view === "reports" && <ReportsSection machines={data.machines} sites={data.sites} query={query} />}
      </div>
      </div>

      {blocked && (
        <Dialog open onOpenChange={o => !o && setBlocked(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{blocked.unitNumber} is allocated</DialogTitle>
              <DialogDescription>
                It is at {sites.get(blocked.currentSiteId ?? "")?.title ?? "a jobsite"}. End the allocation before deactivating the machine.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setBlocked(null)}><X className="h-4 w-4" /> Cancel</Button>
              <Button onClick={() => { setEndForm({ machine_id: blocked.id, event_type: "end_allocation", event_date: today }); setBlocked(null) }}>
                <CircleX className="h-4 w-4" /> End allocation
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {endForm && rows.data && types.data && siteRows.data && (
        <EventForm event={endForm} machines={rows.data} types={types.data} sites={siteRows.data} onClose={() => setEndForm(null)} />
      )}
      {mForm && types.data && <MachineForm machine={mForm === "new" ? null : mForm} types={types.data} onClose={() => setMForm(null)} />}
      {open && <MachineDialog machine={open} periods={data.periods} sites={sites} onClose={() => setOpen(null)} />}
    </div>
  )
}

function MachineRow({ m, site, on, onOpen, aside }: { m: Machine; site?: string; on?: boolean; onOpen: () => void; aside?: ReactNode }) {
  const st = STATUS[m.currentStatus]
  return (
    <button type="button" onClick={onOpen} aria-pressed={on}
      className={`flex w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted ${on ? "bg-primary/10 ring-1 ring-primary ring-inset" : ""}`}>
      <TypeImage typeId={m.machineType.id} attachment={m.machineType.isAttachment} className="h-9 w-11" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{m.unitNumber} <span className="text-xs font-normal text-muted-foreground">{m.machineType.name}</span></span>
        {site !== undefined && (
          <span className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
            <span className="min-w-0">{st.label}{site && <SiteName title={site} className="text-foreground/80" />}</span>
          </span>
        )}
      </span>
      {aside}
    </button>
  )
}
