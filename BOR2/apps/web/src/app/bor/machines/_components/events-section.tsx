"use client"

import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarClock, History, ListFilter, Mail, MapPin, Pencil, Plus, Trash2, Share2, CalendarDays, CircleCheck, CircleX, KeyRound, TriangleAlert, Activity, ChevronLeft, ChevronRight, FileText, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DateInput, FieldInput, IconSelect } from "@/components/common/form-fields"
import { HoldButton } from "@/components/common/hold-button"
import {
  machinesService, type AllocationPeriod, type EmailRecipient, type MachineEvent, type MachineRow, type MachineTypeRow,
  type MachineUser, type SiteRow, type SupplierRow,
} from "@/services/machines.service"
import { Block, FilterBar, HEADER_TABS, MODAL, MODAL_BODY, MODAL_FOOT, MODAL_HEAD } from "./block"
import { TypeImage } from "./type-image"
import { EventForm } from "./event-form"
import { EventShare, type ShareInfo } from "./event-share"
import { EventFilesButton, FileViewer, filePath, PickFiles, uploadEventFile } from "./event-documents"
import { EVENT_TYPES } from "../_lib/event-types"
import { SiteName } from "./site-name"
import { short, STATUS } from "../_lib/status"

// Tipos de evento do Machines. Abastecimento (refueling) não vem para o BOR (decisão de 18/12/2026).
// Listas de e-mail do Machines: quem recebe cada aviso.
const LISTAS: Record<string, string> = { geral: "All events", manutencao_corretiva: "Corrective maintenance" }
const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })

const POR_PAGINA = 25

// A busca vem do topo da página (MA-20); aqui ficam só os filtros próprios de eventos.
export function EventsSection({ periods, query }: { periods: AllocationPeriod[]; query: string }) {
  const qc = useQueryClient()
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<MachineEvent>("allocation_events") })
  const machines = useQuery({ queryKey: ["machines", "machines"], queryFn: () => machinesService.table<MachineRow>("machines") })
  const types = useQuery({ queryKey: ["machines", "machine_types"], queryFn: () => machinesService.table<MachineTypeRow>("machine_types") })
  const sitesQ = useQuery({ queryKey: ["machines", "sites"], queryFn: () => machinesService.table<SiteRow>("sites") })
  const users = useQuery({ queryKey: ["machines", "users"], queryFn: () => machinesService.table<MachineUser>("users") })
  const [tab, setTab] = useState<"active" | "history" | "email">("active")
  const [type, setType] = useState("")
  const [site, setSite] = useState("")
  const [de, setDe] = useState<string | null>(null)
  const [soPendentes, setSoPendentes] = useState(false)
  const [confirmar, setConfirmar] = useState<string | null>(null)
  const [ver, setVer] = useState<{ name: string; path: string } | null>(null)
  const confs = useQuery({ queryKey: ["machines", "allocation_event_confirmations"], queryFn: () => machinesService.table<Confirmacao>("allocation_event_confirmations") })
  const conf = useMemo(() => new Map((confs.data ?? []).map(x => [x.event_id, x])), [confs.data])
  const [ate, setAte] = useState<string | null>(null)
  const [pagina, setPagina] = useState({ filtro: "", n: 0 })
  const engine = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const estado = useMemo(() => new Map((engine.data?.machines ?? []).map(m => [m.id, m])), [engine.data])
  const novo = (ev: Partial<MachineEvent> & Record<string, unknown>) => setForm(ev as Partial<MachineEvent>)
  const [form, setForm] = useState<Partial<MachineEvent> | null>(null)
  const [share, setShare] = useState<ShareInfo | null>(null)
  const suppliers = useQuery({ queryKey: ["machines", "suppliers"], queryFn: () => machinesService.table<SupplierRow>("suppliers") })
  const compartilhar = (e: MachineEvent) => {
    const m = machines.data?.find(x => x.id === e.machine_id)
    const obra = [e.construction_type === "building" ? "Building" : e.construction_type === "house" ? "House" : "", e.lot_building_number && `Lot ${e.lot_building_number}`].filter(Boolean).join(", ")
    setShare({
      eventType: e.event_type, unit: m?.unit_number ?? "", machineType: types.data?.find(t => t.id === m?.machine_type_id)?.nome ?? "",
      supplier: suppliers.data?.find(x => x.id === m?.supplier_id)?.nome ?? "", site: sites.get(e.site_id ?? "")?.title ?? "",
      date: short(e.event_date.slice(0, 10)), endDate: e.end_date ? short(e.end_date.slice(0, 10)) : "", construction: obra,
      createdBy: who.get(e.created_by ?? "") ?? "", recordedBy: e.requested_by_name ?? "", validatedBy: e.validated_by_name ?? "",
      notes: [e.notas, e.downtime_description].filter(Boolean).join("\n"),
    })
  }

  const unit = useMemo(() => new Map((machines.data ?? []).map(m => [m.id, m.unit_number])), [machines.data])
  const sites = new Map((sitesQ.data ?? []).map(s => [s.id, s]))
  const who = new Map((users.data ?? []).map(u => [u.id, u.nome]))
  const agora = (id: string) => estado.get(id)?.currentStatus
  const tipoDe = (id: string) => types.data?.find(t => t.id === machines.data?.find(m => m.id === id)?.machine_type_id)
  const tipoNome = (id: string) => tipoDe(id)?.nome
  const dono = (id: string) => { const o = machines.data?.find(m => m.id === id)?.ownership_type; return o === "owned" ? "Owned" : o === "rented" ? "Rented" : "" }
  const extras = (e: MachineEvent) => ((e as { additional_maintenance_interventions?: unknown[] }).additional_maintenance_interventions ?? []).length
  const usoTxt = (e: MachineEvent) => {
    const x = e as { used_by?: string[]; allocation_subcontractors?: string[] }
    return [(x.used_by ?? []).includes("premium") && "Premium", ...(x.allocation_subcontractors ?? [])].filter(Boolean).join(", ")
  }
  const busca = (txt: string) => !query || txt.toLowerCase().includes(query.toLowerCase())

  const history = (events.data ?? [])
    .filter(e => EVENT_TYPES[e.event_type] && (!type || e.event_type === type) && (!site || e.site_id === site))
    .filter(e => !soPendentes || !conf.has(e.id))
    .filter(e => (!de || e.event_date.slice(0, 10) >= de) && (!ate || e.event_date.slice(0, 10) <= ate))
    .filter(e => busca([unit.get(e.machine_id ?? ""), sites.get(e.site_id ?? "")?.title, e.notas, e.downtime_description, EVENT_TYPES[e.event_type].label,
      who.get(e.created_by ?? ""), e.requested_by_name, e.validated_by_name, ...((e as { allocation_subcontractors?: string[] }).allocation_subcontractors ?? [])].filter(Boolean).join(" ")))
    .sort((a, b) => b.event_date.localeCompare(a.event_date))
  // ponytail: paginação no cliente; o histórico inteiro já vem numa consulta. Paginar no servidor se a lista crescer muito.
  const filtro = [type, site, de, ate, soPendentes, query].join("|")
  const paginas = Math.max(1, Math.ceil(history.length / POR_PAGINA))
  const n = pagina.filtro === filtro ? Math.min(pagina.n, paginas - 1) : 0
  const irPara = (x: number) => setPagina({ filtro, n: x })
  // Alocações que valem hoje: período de alocação ainda sem fim real (o mesmo critério do mapa).
  const active = periods
    .filter(p => p.kind === "allocation" && !p.actualEnd && p.status !== "scheduled" && (!site || p.siteId === site))
    .filter(p => busca(`${unit.get(p.machineId) ?? ""} ${sites.get(p.siteId)?.title ?? ""}`))
    .sort((a, b) => b.daysExceeded - a.daysExceeded || a.start.localeCompare(b.start))

  const remove = useMutation({
    mutationFn: (id: string) => machinesService.remove("allocation_events", id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success("Event deleted") },
    onError: (err: Error) => toast.error(err.message),
  })
  const count = tab === "active" ? active.length : tab === "history" ? history.length : undefined

  return (
    <Block icon={CalendarClock} title="Events" count={count} className="min-h-0 flex-1"
      actions={<>
        <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)} className="max-sm:w-full max-sm:overflow-x-auto">
          <TabsList className={HEADER_TABS}>
            <TabsTrigger value="active"><Activity className="h-3.5 w-3.5" /> Active allocations</TabsTrigger>
            <TabsTrigger value="history"><History className="h-3.5 w-3.5" /> History</TabsTrigger>
            <TabsTrigger value="email"><Mail className="h-3.5 w-3.5" /> Email notifications</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button size="sm" onClick={() => setForm({})}><Plus className="h-4 w-4" /> New event</Button>
      </>}>
      {tab !== "email" && (
        <FilterBar>
          <IconSelect icon={MapPin} value={site} onChange={setSite} className="sm:w-56"
            options={[{ value: "", label: "All sites" }, ...[...sites.values()].filter(s => s.ativo).map(s => ({ value: s.id, label: s.title }))]} />
          {tab === "history" && <IconSelect icon={ListFilter} value={type} onChange={setType} className="sm:w-48"
            options={[{ value: "", label: "All events" }, ...Object.entries(EVENT_TYPES).map(([value, t]) => ({ value, label: t.label, Icon: t.icon }))]} />}
          {tab === "history" && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <div className="w-36"><DateInput icon={CalendarDays} value={de} onChange={setDe} /></div>
              to <div className="w-36"><DateInput icon={CalendarDays} value={ate} onChange={setAte} /></div>
            </div>
          )}
          {tab === "history" && (
            <label className="flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground sm:ml-auto">
              <Switch checked={soPendentes} onCheckedChange={setSoPendentes} /> Unconfirmed
              <span className="rounded-full bg-muted px-1.5 tabular-nums">{(events.data ?? []).filter(e => EVENT_TYPES[e.event_type] && !conf.has(e.id)).length}</span>
            </label>
          )}
        </FilterBar>
      )}

      {tab === "active" && (
        <div className="min-h-0 flex-1 divide-y overflow-y-auto">
          {active.length === 0 && <p className="p-4 text-sm text-muted-foreground">No active allocation.</p>}
          {active.map(p => {
            const st = STATUS[p.daysExceeded > 0 ? "exceeded" : "allocated"]
            return (
              <div key={p.id} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm lg:grid-cols-[minmax(0,13rem)_minmax(12rem,1fr)_minmax(0,11rem)_5rem_9rem] lg:gap-4">
                <span className="flex min-w-0 items-center gap-3">
                  {tipoDe(p.machineId) ? <TypeImage typeId={tipoDe(p.machineId)!.id} attachment={tipoDe(p.machineId)!.is_attachment} className="h-10 w-12" /> : <span className="h-10 w-12 shrink-0" />}
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 font-medium"><span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />{unit.get(p.machineId) ?? "-"}</span>
                    <span className="block text-xs text-muted-foreground">{[tipoNome(p.machineId), dono(p.machineId)].filter(Boolean).join(" · ")}</span>
                    {agora(p.machineId) === "maintenance" && <span className="mt-0.5 inline-flex rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] font-medium text-orange-600 dark:text-orange-400">In maintenance</span>}
                    {agora(p.machineId) === "in_transit" && <span className="mt-0.5 inline-flex rounded-full bg-purple-500/15 px-2 py-0.5 text-[11px] font-medium text-purple-600 dark:text-purple-400">In transit</span>}
                  </span>
                </span>
                <SiteName title={sites.get(p.siteId)?.title} className="max-lg:order-3 max-lg:col-span-2" />
                <span className="text-xs text-muted-foreground tabular-nums max-lg:order-4 max-lg:col-span-2">
                  {short(p.start)}{p.plannedEnd ? ` to ${short(p.plannedEnd)}` : ""}
                  <span className={`block whitespace-nowrap ${p.daysExceeded ? "font-medium text-red-500" : ""}`}>
                    {p.daysUsed} days used{p.daysExceeded ? `, ${p.daysExceeded} over plan` : ""}
                  </span>
                </span>
                <span className="text-right font-medium tabular-nums max-lg:order-2">{p.cost ? usd(p.cost) : "-"}</span>
                <span className="flex flex-wrap justify-end gap-1.5 max-lg:order-5 max-lg:col-span-2 lg:flex-col lg:[&>*]:justify-start">
                  {agora(p.machineId) === "maintenance"
                    ? <Button size="sm" variant="outline" className="h-7" onClick={() => novo({ event_type: "downtime_end", machine_id: p.machineId })}><CircleCheck className="h-3.5 w-3.5 text-green-600" /> End maintenance</Button>
                    : <Button size="sm" variant="outline" className="h-7" onClick={() => novo({ event_type: "downtime_start", machine_id: p.machineId })}><TriangleAlert className="h-3.5 w-3.5 text-orange-600" /> Maintenance</Button>}
                  <Button size="sm" variant="outline" className="h-7" onClick={() => novo({ event_type: "end_allocation", machine_id: p.machineId, site_id: p.siteId })}><CircleX className="h-3.5 w-3.5 text-red-600" /> End allocation</Button>
                </span>
              </div>
            )
          })}
        </div>
      )}

      {tab === "history" && (
        <div className="min-h-0 flex-1 divide-y overflow-y-auto">
          {events.isLoading && <p className="p-4 text-sm text-muted-foreground">Loading events...</p>}
          {!events.isLoading && history.length === 0 && <p className="p-4 text-sm text-muted-foreground">No event matches.</p>}
          {history.slice(n * POR_PAGINA, (n + 1) * POR_PAGINA).map(e => {
            const t = EVENT_TYPES[e.event_type]
            const by = [e.requested_by_name && `Recorded by ${e.requested_by_name}`, e.validated_by_name && `validated by ${e.validated_by_name}`].filter(Boolean).join(", ")
            return (
              <div key={e.id} className="group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-2.5 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,6rem)_minmax(0,1fr)_minmax(0,8rem)_auto] sm:gap-3">
                <span className="flex items-center gap-2 font-medium"><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${t.box} ${t.text}`}><t.icon className="h-3.5 w-3.5" /></span>{t.label}</span>
                <span className="truncate font-medium max-sm:order-3 max-sm:col-span-2">{unit.get(e.machine_id ?? "") ?? "-"}</span>
                <span className="min-w-0 max-sm:order-4 max-sm:col-span-2">
                  <SiteName title={sites.get(e.site_id ?? "")?.title} />
                  {(e.construction_type || e.lot_building_number) && <span className="block text-xs">{[e.construction_type === "building" ? "Building" : e.construction_type === "house" ? "House" : "", e.lot_building_number && `Lot ${e.lot_building_number}`].filter(Boolean).join(", ")}</span>}
                  {e.downtime_reason && <span className="block text-xs">{e.downtime_reason === "preventive" ? "Preventive" : "Corrective"} maintenance{e.gera_backcharge ? ", backcharge" : ""}</span>}
                  {extras(e) > 0 && <span className="block text-xs">{extras(e)} extra maintenance{extras(e) > 1 ? "s" : ""}</span>}
                  {usoTxt(e) && <span className="block text-xs text-muted-foreground">Used by {usoTxt(e)}</span>}
                  {(e.notas || e.downtime_description) && <span className="block break-words text-xs text-muted-foreground">{e.notas || e.downtime_description}</span>}
                  {by && <span className="block text-xs text-muted-foreground">{by}</span>}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums max-sm:order-5 max-sm:col-span-2 sm:text-right">
                  {short(e.event_date.slice(0, 10))}{e.end_date ? ` to ${short(e.end_date.slice(0, 10))}` : ""}
                  <span className="block">{who.get(e.created_by ?? "") ?? ""}</span>
                </span>
                <span className="flex items-center justify-end gap-1 max-sm:order-2">
                  <EventFilesButton eventId={e.id} />
                  {e.event_type === "request_allocation" && (
                    <Acao label="Start allocation from this request" onClick={() => novo({ event_type: "start_allocation", site_id: e.site_id, machine_type_id: (e as { machine_type_id?: string }).machine_type_id, construction_type: e.construction_type, lot_building_number: e.lot_building_number, end_date: e.end_date, notas: e.notas })}><KeyRound className="h-3.5 w-3.5 text-blue-600" /></Acao>
                  )}
                  {conf.has(e.id)
                    ? <Acao label={`Confirmed on ${short(conf.get(e.id)!.confirmed_at.slice(0, 10))}, open document`} onClick={() => { const x = conf.get(e.id)!; setVer({ name: x.attachment_name ?? "Confirmation", path: filePath(x.attachment_url) }) }}><CircleCheck className="h-3.5 w-3.5 text-green-600" /></Acao>
                    : <Acao label="Confirm with document" onClick={() => setConfirmar(e.id)}><CircleCheck className="h-3.5 w-3.5 text-muted-foreground" /></Acao>}
                  <Acao label="Share event" onClick={() => compartilhar(e)}><Share2 className="h-3.5 w-3.5" /></Acao>
                  <Acao label="Edit event" onClick={() => setForm(e)}><Pencil className="h-3.5 w-3.5" /></Acao>
                  <HoldButton tone="danger" aria-label="Hold to delete event" onConfirmar={() => remove.mutate(e.id)} className="h-7 w-7">
                    <Trash2 className="h-3.5 w-3.5" />
                  </HoldButton>
                </span>
              </div>
            )
          })}
        </div>
      )}
      {tab === "history" && paginas > 1 && (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{n * POR_PAGINA + 1}-{Math.min((n + 1) * POR_PAGINA, history.length)} of {history.length}</span>
          <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Previous page" disabled={n === 0} onClick={() => irPara(n - 1)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="tabular-nums">{n + 1} / {paginas}</span>
          <Button size="icon" variant="outline" className="h-7 w-7" aria-label="Next page" disabled={n >= paginas - 1} onClick={() => irPara(n + 1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      )}

      {tab === "email" && <EmailRecipients />}
      {share && <EventShare info={share} onClose={() => setShare(null)} />}
      {ver && <FileViewer file={ver} onClose={() => setVer(null)} />}
      {confirmar && <ConfirmDialog eventId={confirmar} onClose={() => setConfirmar(null)} />}

      {form && machines.data && types.data && sitesQ.data && (
        <EventForm event={form} machines={machines.data} types={types.data} sites={sitesQ.data} onClose={() => setForm(null)} />
      )}
    </Block>
  )
}

// Quem recebe os e-mails automáticos, por lista (MA-14).
function EmailRecipients() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ["machines", "email_recipients"], queryFn: () => machinesService.table<EmailRecipient>("email_recipients") })
  const [email, setEmail] = useState("")
  const [lista, setLista] = useState("geral")
  const done = () => qc.invalidateQueries({ queryKey: ["machines", "email_recipients"] })
  const add = useMutation({
    mutationFn: () => machinesService.save("email_recipients", { email: email.trim(), nome: email.trim(), lista, active: true }),
    onSuccess: () => { setEmail(""); done(); toast.success("Recipient added") }, onError: (e: Error) => toast.error(e.message),
  })
  const toggle = useMutation({ mutationFn: (r: EmailRecipient) => machinesService.save("email_recipients", { active: !r.active }, r.id), onSuccess: done })
  const del = useMutation({ mutationFn: (id: string) => machinesService.remove("email_recipients", id), onSuccess: done })
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <form className="flex flex-wrap items-center gap-2 border-b p-3" onSubmit={e => { e.preventDefault(); if (email.includes("@")) add.mutate() }}>
        <div className="w-72"><FieldInput icon={Mail} value={email} onChange={setEmail} placeholder="name@premiumgrpinc.com" type="email" /></div>
        <IconSelect icon={ListFilter} value={lista} onChange={setLista} className="w-56" options={Object.entries(LISTAS).map(([value, label]) => ({ value, label }))} />
        <Button type="submit" size="sm" disabled={!email.includes("@") || add.isPending}><Plus className="h-4 w-4" /> Add</Button>
      </form>
      <div className="divide-y">
        {(list.data ?? []).sort((a, b) => a.lista.localeCompare(b.lista) || a.email.localeCompare(b.email)).map(r => (
          <div key={r.id} className="flex items-center gap-3 px-4 py-2 text-sm">
            <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{r.email}</span>
            <span className="w-48 text-xs text-muted-foreground">{LISTAS[r.lista] ?? r.lista}</span>
            <Switch checked={r.active} onCheckedChange={() => toggle.mutate(r)} aria-label="Active" />
            <HoldButton tone="danger" aria-label="Hold to remove recipient" onConfirmar={() => del.mutate(r.id)} className="h-7 w-7"><Trash2 className="h-3.5 w-3.5" /></HoldButton>
          </div>
        ))}
      </div>
    </div>
  )
}

// Botão de ícone com o nome num tooltip, para as ações das linhas.
function Acao({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button size="icon" variant="ghost" className="h-7 w-7" aria-label={label} onClick={onClick} />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

type Confirmacao = { id: string; event_id: string; confirmed_at: string; attachment_url: string; attachment_name: string | null }

// Confirmar o evento com o documento que comprova (F-62): o arquivo vai para event-confirmations/<evento>/.
function ConfirmDialog({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const save = useMutation({
    mutationFn: async () => {
      const up = await uploadEventFile(eventId, file!, "confirmation")
      await machinesService.save("allocation_event_confirmations", { event_id: eventId, attachment_url: up.path, attachment_name: up.name })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines", "allocation_event_confirmations"] }); toast.success("Event confirmed"); onClose() },
    onError: (err: Error) => toast.error(err.message),
  })
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className={`${MODAL} sm:max-w-md`}>
        <DialogHeader className={MODAL_HEAD}>
          <CircleCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <DialogTitle className="text-base">Confirm Event</DialogTitle>
            <DialogDescription>Attach the document that proves it happened.</DialogDescription>
          </div>
        </DialogHeader>
        <div className={`${MODAL_BODY} grid gap-2`}>
          {file && <p className="flex items-center gap-2 break-words rounded-md border px-3 py-2 text-sm"><FileText className="h-4 w-4 shrink-0 text-muted-foreground" />{file.name}</p>}
          <PickFiles label={file ? "Choose another file" : "Choose file"} onPick={f => setFile(f[0] ?? null)} />
        </div>
        <DialogFooter className={MODAL_FOOT}>
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={!file || save.isPending}><CircleCheck className="h-4 w-4" /> {save.isPending ? "Confirming..." : "Confirm"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
