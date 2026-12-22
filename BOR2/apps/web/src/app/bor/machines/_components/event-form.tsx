"use client"

import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Building2, CalendarDays, Clock, FileText, Hash, Link2, MapPin, Plus, Tractor, Truck, UserCheck, UserPen, Users, Wrench, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { DateInput, Field, FieldInput, IconSelect } from "@/components/common/form-fields"
import { cn } from "@/lib/utils"
import { SearchableSelect } from "@/components/common/searchable-select"
import { machinesService, type MachineEvent, type MachineRow, type MachineTypeRow, type SiteRow, type SupplierRow } from "@/services/machines.service"
import { EVENT_GROUPS, EVENT_TYPES } from "../_lib/event-types"
import { EventDocuments, FileViewer, filePath, PickFiles, uploadEventFile } from "./event-documents"

// Quais campos cada tipo de evento mostra (os mesmos que o domínio exige, mais os opcionais do Machines).
type Campos = { site?: boolean; fim?: string; tipo?: boolean; manutencao?: boolean; fimManutencao?: boolean; obra?: boolean; pedido?: boolean; uso?: boolean; fornecedor?: boolean }
const CAMPOS: Record<string, Campos> = {
  request_allocation: { site: true, tipo: true, fim: "Planned end", obra: true, pedido: true, fornecedor: true },
  start_allocation: { site: true, fim: "Planned end", obra: true, pedido: true, uso: true },
  end_allocation: { obra: true, pedido: true },
  transport_start: { pedido: true },
  transport_arrival: { site: true, obra: true },
  downtime_start: { manutencao: true },
  downtime_end: { fimManutencao: true },
  extension_attach: { site: true, fim: "Planned end", obra: true, pedido: true },
}
// Regras do Machines (CreateEventModal): documento ou link do SharePoint obrigatório nestes tipos, e
// responsáveis com data em todos os outros.
const DOC_OBRIGATORIO = new Set(["start_allocation", "end_allocation", "extension_attach", "downtime_start", "downtime_end", "transport_arrival"])
// Que estado a máquina precisa ter para cada tipo (o mesmo filtro do Machines; a API barra o resto).
const ESTADOS: Record<string, string[]> = {
  start_allocation: ["available"], extension_attach: ["available"],
  end_allocation: ["allocated", "exceeded", "maintenance", "in_transit"],
  transport_start: ["allocated", "exceeded", "maintenance", "available"],
  transport_arrival: ["in_transit"],
  downtime_start: ["allocated", "exceeded"],
  downtime_end: ["maintenance"],
}
const INTERVENCAO = [{ value: "preventive", label: "Preventive" }, { value: "corrective", label: "Corrective" }, { value: "other", label: "Other" }]
type Intervencao = { id: string; type: string; title: string; description: string }
const CHEIO = "w-full min-w-0 max-w-none px-3"
const day = (v?: string | null) => (v ? v.slice(0, 10) : null)
// hora guardada como relógio de parede em UTC, igual ao que as telas já mostram
const hora = (v?: string | null) => (v && v.length > 10 ? v.slice(11, 16) : "")
type Link = { label: string; url: string }
type Ev = Partial<MachineEvent> & {
  used_by?: string[] | null; allocation_subcontractors?: string[] | null; additional_maintenance_interventions?: Intervencao[] | null
  sharepoint_links?: Link[] | null; corrects_event_id?: string | null; supplier_id?: string | null; requested_at?: string | null; validated_at?: string | null
  gera_backcharge?: boolean; backcharge_suppliers?: { id: string; nome: string }[] | null; subcontractor_receipt_links?: Link[] | null; construction_type?: string | null; lot_building_number?: string | null; machine_type_id?: string | null }

export function EventForm({ event, machines, types, sites, onClose }: {
  event: Ev | null; machines: MachineRow[]; types: MachineTypeRow[]; sites: SiteRow[]; onClose: () => void
}) {
  const qc = useQueryClient()
  const [e, setE] = useState<Ev>(() => ({ event_date: new Date().toISOString().slice(0, 10), ...event }))
  const [time, setTime] = useState(() => hora(event?.event_date) || "08:00")
  const [nDocs, setNDocs] = useState(0)
  const [subUso, setSubUso] = useState("")
  const engine = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<Ev & MachineEvent>("allocation_events") })
  const suppliers = useQuery({ queryKey: ["machines", "suppliers"], queryFn: () => machinesService.table<SupplierRow>("suppliers") })
  const set = (k: keyof Ev, v: unknown) => setE(x => ({ ...x, [k]: v }))
  const [docs, setDocs] = useState<File[]>([])
  const [recibos, setRecibos] = useState<File[]>([])
  const [sub, setSub] = useState("")
  const [view, setView] = useState<{ name: string; path: string } | null>(null)
  // recibo vai para subcontractor-receipts/<id>/; evento novo ainda não tem id, então reserva um (como o Machines)
  const [pasta] = useState(() => event?.id ?? crypto.randomUUID())
  const fornecedores = e.backcharge_suppliers ?? []
  const links = e.subcontractor_receipt_links ?? []
  const tipo = e.event_type ?? ""
  const c = CAMPOS[tipo] ?? {}
  const id = EVENT_TYPES[tipo]
  const anexo = new Set(types.filter(t => t.is_attachment).map(t => t.id))
  // Extensão: o evento é da própria extensão (máquina de tipo extensão); os outros tipos, das máquinas.
  const estado = useMemo(() => new Map((engine.data?.machines ?? []).map(m => [m.id, m])), [engine.data])
  const siteTitle = (sid?: string | null) => sites.find(s => s.id === sid)?.title ?? ""
  // Máquina ou extensão conforme o tipo; fim, transporte e manutenção valem para as duas (como no Machines).
  const ambos = ["end_allocation", "transport_start", "transport_arrival", "downtime_start", "downtime_end"].includes(tipo)
  const maquinas = machines.filter(m => m.ativo !== false
    && (ambos || (tipo === "extension_attach") === anexo.has(m.machine_type_id))
    && (tipo !== "start_allocation" || !e.machine_type_id || m.machine_type_id === e.machine_type_id)
    && (m.id === event?.machine_id || !ESTADOS[tipo] || ESTADOS[tipo].includes(estado.get(m.id)?.currentStatus ?? "available")))
  const atual = estado.get(e.machine_id ?? "")
  const contexto = !atual?.currentSiteId ? "" : tipo === "transport_start" ? `Leaving from ${siteTitle(atual.currentSiteId)}` : ["end_allocation", "downtime_start"].includes(tipo) ? `Currently at ${siteTitle(atual.currentSiteId)}` : ""
  // Fim de manutenção fecha um início de manutenção da máquina que ainda não tem fim apontando para ele.
  const abertas = useMemo(() => {
    const todos = events.data ?? []
    const fechadas = new Set(todos.filter(x => x.event_type === "downtime_end" && x.id !== event?.id).map(x => x.corrects_event_id))
    return todos.filter(x => x.event_type === "downtime_start" && x.machine_id === e.machine_id && !fechadas.has(x.id))
      .sort((a, b) => b.event_date.localeCompare(a.event_date))
  }, [events.data, e.machine_id, event?.id])
  const corretiva = tipo === "downtime_start" && (e.downtime_reason ?? "") === "corrective"
  const uso = e.used_by ?? []
  const subsUso = e.allocation_subcontractors ?? []
  const intervencoes = e.additional_maintenance_interventions ?? []
  const sp = e.sharepoint_links ?? []
  const responsaveis = !["downtime_start", "downtime_end", "transport_arrival"].includes(tipo)

  // mesmos obrigatórios do domínio da API (machine_event.go e machine_event_state.go)
  const falta = [
    !e.event_date && "date",
    tipo !== "request_allocation" && !e.machine_id && "machine",
    c.site && !e.site_id && "jobsite",
    c.tipo && !e.machine_type_id && "machine type",
    c.fornecedor && !e.supplier_id && "supplier",
    c.fim && !e.end_date && "planned end",
    c.obra && e.construction_type === "building" && !e.lot_building_number && "building number",
    c.manutencao && !e.downtime_reason && "maintenance reason",
    c.fimManutencao && !e.corrects_event_id && "which maintenance it closes",
    c.uso && uso.length === 0 && "who will use it",
    intervencoes.some(i => !i.title.trim() || !i.description.trim()) && "title and description of each extra maintenance",
    responsaveis && (!e.requested_by_name || !e.requested_at) && "recorded by and its date",
    responsaveis && (!e.validated_by_name || !e.validated_at) && "validated by and its date",
    DOC_OBRIGATORIO.has(tipo) && nDocs === 0 && !sp.some(l => l.url.trim()) && "a document or SharePoint link",
  ].filter(Boolean) as string[]
  const pronto = falta.length === 0

  const save = useMutation({
    mutationFn: async () => {
      const novos: Link[] = []
      if (corretiva && e.gera_backcharge) for (const f of recibos) {
        const up = await uploadEventFile(pasta, f, "receipt")
        novos.push({ label: up.name, url: up.path })
      }
      const row = await machinesService.save<{ id: string }>("allocation_events", {
      event_type: tipo, event_date: tipo === "request_allocation" ? day(e.event_date) : `${day(e.event_date)}T${time}:00Z`, end_date: c.fim ? day(e.end_date) : null,
      machine_id: tipo === "request_allocation" ? null : e.machine_id || null,
      site_id: c.site ? e.site_id || null : null, machine_type_id: c.tipo ? e.machine_type_id || null : null,
      downtime_reason: c.manutencao ? e.downtime_reason || null : null,
      supplier_id: c.fornecedor ? e.supplier_id || null : null,
      used_by: c.uso ? uso : [], allocation_subcontractors: c.uso && uso.includes("subcontractor") ? subsUso : [],
      corrects_event_id: c.fimManutencao ? e.corrects_event_id || null : null,
      additional_maintenance_interventions: c.fimManutencao ? intervencoes : [],
      sharepoint_links: sp.filter(l => l.url.trim()),
      requested_at: responsaveis ? day(e.requested_at) : null, validated_at: responsaveis ? day(e.validated_at) : null,
      downtime_description: c.manutencao ? e.downtime_description || null : null,
      construction_type: c.obra ? e.construction_type || null : null, lot_building_number: c.obra ? e.lot_building_number || null : null,
      requested_by_name: responsaveis ? e.requested_by_name || null : null, validated_by_name: responsaveis ? e.validated_by_name || null : null,
      notas: e.notas || null, gera_backcharge: corretiva && !!e.gera_backcharge,
      backcharge_suppliers: corretiva && e.gera_backcharge ? fornecedores : [],
      subcontractor_receipt_links: corretiva && e.gera_backcharge ? [...links, ...novos] : [],
    }, event?.id)
      const id = event?.id ?? row?.id
      if (id) for (const f of docs) await uploadEventFile(id, f)
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success(event?.id ? "Event updated" : "Event created"); onClose() },
    onError: (err: Error) => toast.error(err.message),
  })

  if (!id) return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>New event</DialogTitle>
          <DialogDescription>What happened?</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5">
          {EVENT_GROUPS.map(g => (
            <section key={g} className="grid gap-2">
              <h3 className="border-b pb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.entries(EVENT_TYPES).filter(([, t]) => t.group === g).map(([value, t]) => (
                  <button key={value} type="button" onClick={() => set("event_type", value)}
                    className={cn("flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors", t.card)}>
                    <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", t.box, t.text)}><t.icon className="h-5 w-5" /></span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{t.label}</span>
                      <span className="block text-xs text-muted-foreground">{t.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            {!event?.id && (
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => set("event_type", undefined)} aria-label="Choose another event">
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", id.box, id.text)}><id.icon className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block">{event?.id ? `Edit: ${id.label}` : id.label}</span>
              <span className="block text-xs font-normal text-muted-foreground">{id.hint}</span>
            </span>
          </DialogTitle>
        </DialogHeader>
        <div className={cn("h-0.5 rounded-full", id.dot)} />
        <div className="grid gap-3 sm:grid-cols-2">
          {tipo !== "request_allocation" && (
            <Field label={tipo === "extension_attach" ? "Extension" : "Machine"} className="sm:col-span-2">
              <SearchableSelect icon={Tractor} value={e.machine_id || "All"} onValueChange={v => set("machine_id", v === "All" ? null : v)}
                allLabel="Choose" placeholder="Choose" className={CHEIO} options={maquinas.map(m => ({ value: m.id, label: `${m.unit_number} · ${types.find(t => t.id === m.machine_type_id)?.nome ?? ""}` }))} />
              {contexto && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3 w-3" />{contexto}</p>}
              {ESTADOS[tipo] && maquinas.length === 0 && <p className="text-xs text-amber-600 dark:text-amber-400">No machine is in a state that allows this event.</p>}
            </Field>
          )}
          {c.tipo && (
            <Field label="Machine type" className="sm:col-span-2">
              <SearchableSelect icon={Tractor} value={e.machine_type_id || "All"} onValueChange={v => set("machine_type_id", v === "All" ? null : v)}
                allLabel="Choose" placeholder="Choose" className={CHEIO} options={types.filter(t => !t.is_attachment).map(t => ({ value: t.id, label: t.nome }))} />
            </Field>
          )}
          {c.fornecedor && (
            <Field label="Supplier" className="sm:col-span-2">
              <SearchableSelect icon={Truck} value={e.supplier_id || "All"} onValueChange={v => set("supplier_id", v === "All" ? null : v)}
                allLabel="Choose" placeholder="Choose" className={CHEIO} options={(suppliers.data ?? []).map(x => ({ value: x.id, label: x.nome }))} />
            </Field>
          )}
          {c.site && (
            <Field label="Jobsite" className="sm:col-span-2">
              <SearchableSelect icon={MapPin} value={e.site_id || "All"} onValueChange={v => set("site_id", v === "All" ? null : v)}
                allLabel="Choose" placeholder="Choose" className={CHEIO} options={sites.filter(s => s.ativo).map(s => ({ value: s.id, label: s.title }))} />
            </Field>
          )}
          {c.obra && (
            <>
              <Field label="Construction">
                <IconSelect icon={Hash} value={e.construction_type ?? ""} onChange={v => set("construction_type", v || null)}
                  options={[{ value: "", label: "Not set" }, { value: "building", label: "Building" }, { value: "house", label: "House" }]} />
              </Field>
              <Field label="Lot or building"><FieldInput icon={Hash} value={e.lot_building_number ?? ""} onChange={v => set("lot_building_number", v)} placeholder="Number" /></Field>
            </>
          )}
          <Field label="Date"><DateInput icon={CalendarDays} value={day(e.event_date)} onChange={v => set("event_date", v)} /></Field>
          {tipo !== "request_allocation" && <Field label="Time"><FieldInput icon={Clock} type="time" value={time} onChange={setTime} /></Field>}
          {c.fim && <Field label={c.fim}><DateInput icon={CalendarDays} value={day(e.end_date)} onChange={v => set("end_date", v)} /></Field>}
          {c.manutencao && (
            <Field label="Reason" className="sm:col-span-2">
              <IconSelect icon={Wrench} value={e.downtime_reason ?? ""} onChange={v => set("downtime_reason", v || null)}
                options={[{ value: "", label: "Choose" }, { value: "preventive", label: "Preventive" }, { value: "corrective", label: "Corrective" }]} />
            </Field>
          )}
          {c.manutencao && (
            <Field label="Description" className="sm:col-span-2">
              <FieldInput icon={Wrench} value={e.downtime_description ?? ""} onChange={v => set("downtime_description", v)} placeholder="What broke, what was done" />
            </Field>
          )}
          {c.fimManutencao && (
            <>
              <Field label="Maintenance it closes" className="sm:col-span-2">
                <IconSelect icon={Wrench} value={e.corrects_event_id ?? ""} onChange={v => set("corrects_event_id", v || null)}
                  options={[{ value: "", label: e.machine_id ? (abertas.length ? "Choose" : "No open maintenance") : "Choose the machine first" },
                    ...abertas.map(x => ({ value: x.id, label: `${day(x.event_date)} · ${x.downtime_reason === "preventive" ? "Preventive" : "Corrective"}${x.downtime_description ? `: ${x.downtime_description}` : ""}` }))]} />
              </Field>
              <div className="grid gap-2 sm:col-span-2">
                <p className="text-sm font-medium">Extra maintenance done</p>
                {intervencoes.map((it, k) => {
                  const muda = (campo: keyof Intervencao, v: string) => set("additional_maintenance_interventions", intervencoes.map((x, j) => j === k ? { ...x, [campo]: v } : x))
                  return (
                    <div key={it.id} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
                      <IconSelect icon={Wrench} value={it.type} onChange={v => muda("type", v)} options={INTERVENCAO} />
                      <FieldInput icon={Hash} value={it.title} onChange={v => muda("title", v)} placeholder="Title" />
                      <Button size="icon" variant="ghost" className="h-8 w-8 max-sm:hidden" aria-label="Remove" onClick={() => set("additional_maintenance_interventions", intervencoes.filter((_, j) => j !== k))}><X className="h-4 w-4" /></Button>
                      <Textarea className="sm:col-span-3" rows={2} value={it.description} onChange={x => muda("description", x.target.value)} placeholder="What was done" />
                    </div>
                  )
                })}
                <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => set("additional_maintenance_interventions", [...intervencoes, { id: String(Date.now()), type: "corrective", title: "", description: "" }])}>
                  <Plus className="h-4 w-4" /> Add extra maintenance
                </Button>
              </div>
            </>
          )}
          {c.uso && (
            <div className="grid gap-2 sm:col-span-2">
              <p className="text-sm font-medium">Who will use it</p>
              <div className="flex flex-wrap gap-4">
                {[{ v: "premium", l: "Premium", I: Building2 }, { v: "subcontractor", l: "Subcontractor", I: Users }].map(o => (
                  <label key={o.v} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={uso.includes(o.v)} onCheckedChange={on => set("used_by", on ? [...uso, o.v] : uso.filter(x => x !== o.v))} />
                    <o.I className="h-4 w-4 text-muted-foreground" />{o.l}
                  </label>
                ))}
              </div>
              {uso.includes("subcontractor") && (
                <>
                  <FieldInput icon={Users} value={subUso} onChange={setSubUso} placeholder="Subcontractor name, then Enter"
                    onKeyDown={k => { if (k.key === "Enter" && subUso.trim()) { k.preventDefault(); set("allocation_subcontractors", [...subsUso, subUso.trim()]); setSubUso("") } }} />
                  {subsUso.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {subsUso.map((n, k) => (
                        <span key={k} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pl-2.5 pr-1 text-xs font-medium">
                          {n}<button type="button" aria-label={`Remove ${n}`} className="rounded-full p-0.5 hover:bg-background" onClick={() => set("allocation_subcontractors", subsUso.filter((_, j) => j !== k))}><X className="h-3 w-3" /></button>
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          {responsaveis && (
            <>
              <Field label="Recorded by"><FieldInput icon={UserPen} value={e.requested_by_name ?? ""} onChange={v => set("requested_by_name", v)} placeholder="Name" /></Field>
              <Field label="Recorded on"><DateInput icon={CalendarDays} value={day(e.requested_at)} onChange={v => set("requested_at", v)} /></Field>
              <Field label="Validated by"><FieldInput icon={UserCheck} value={e.validated_by_name ?? ""} onChange={v => set("validated_by_name", v)} placeholder="Name" /></Field>
              <Field label="Validated on"><DateInput icon={CalendarDays} value={day(e.validated_at)} onChange={v => set("validated_at", v)} /></Field>
            </>
          )}
          <Field label="Notes" className="sm:col-span-2">
            <Textarea value={e.notas ?? ""} onChange={x => set("notas", x.target.value)} rows={3} placeholder="Anything the team should know" />
          </Field>
          <EventDocuments eventId={event?.id} pending={docs} setPending={setDocs} onCount={setNDocs} />
          <div className="grid gap-1.5 sm:col-span-2">
            <p className="flex items-center gap-1.5 text-sm font-medium"><Link2 className="h-4 w-4 text-muted-foreground" /> SharePoint links</p>
            {sp.map((l, k) => (
              <div key={k} className="flex items-center gap-2">
                <FieldInput icon={Link2} value={l.url} onChange={v => set("sharepoint_links", sp.map((x, j) => j === k ? { ...x, url: v } : x))} placeholder="https://..." />
                {l.url.startsWith("http") && <a href={l.url} target="_blank" rel="noreferrer" className="shrink-0 text-xs text-primary hover:underline">Open</a>}
                <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Remove link" onClick={() => set("sharepoint_links", sp.filter((_, j) => j !== k))}><X className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => set("sharepoint_links", [...sp, { label: "", url: "" }])}><Plus className="h-4 w-4" /> Add link</Button>
          </div>
          {corretiva && <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox checked={!!e.gera_backcharge} onCheckedChange={v => set("gera_backcharge", !!v)} />
            <FileText className="h-4 w-4 text-muted-foreground" /> Generates backcharge
          </label>}
          {corretiva && e.gera_backcharge && (
            <div className="grid gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 sm:col-span-2">
              <Field label="Subcontractors charged">
                <FieldInput icon={UserPen} value={sub} onChange={setSub} placeholder="Name, then Enter"
                  onKeyDown={k => { if (k.key === "Enter" && sub.trim()) { k.preventDefault(); set("backcharge_suppliers", [...fornecedores, { id: String(Date.now()), nome: sub.trim() }]); setSub("") } }} />
              </Field>
              {fornecedores.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {fornecedores.map(b => (
                    <span key={b.id} className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 py-0.5 pl-2.5 pr-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                      {b.nome}
                      <button type="button" aria-label={`Remove ${b.nome}`} className="rounded-full p-0.5 hover:bg-amber-500/20" onClick={() => set("backcharge_suppliers", fornecedores.filter(x => x.id !== b.id))}><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                </div>
              )}
              <div className="grid gap-1.5">
                <p className="text-sm font-medium">Subcontractor receipts</p>
                {links.map((l, k) => (
                  <div key={l.url} className="flex items-center gap-2 rounded-md border bg-card px-3 py-1.5 text-sm">
                    <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline" onClick={() => setView({ name: l.label, path: filePath(l.url) })}>
                      <FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{l.label}</span>
                    </button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${l.label}`} onClick={() => set("subcontractor_receipt_links", links.filter((_, x) => x !== k))}><X className="h-4 w-4" /></Button>
                  </div>
                ))}
                {recibos.map((f, k) => (
                  <div key={k} className="flex items-center gap-2 rounded-md border border-dashed bg-card px-3 py-1.5 text-sm">
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 break-words">{f.name}</span>
                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${f.name}`} onClick={() => setRecibos(recibos.filter((_, x) => x !== k))}><X className="h-4 w-4" /></Button>
                  </div>
                ))}
                <PickFiles label="Attach receipts" onPick={f => setRecibos([...recibos, ...f])} />
              </div>
            </div>
          )}
          {view && <FileViewer file={view} onClose={() => setView(null)} />}
        </div>
        <DialogFooter className="items-center">
          {!pronto && <p className="mr-auto text-xs text-muted-foreground">Missing: {falta.join(", ")}</p>}
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !pronto}>{save.isPending ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
