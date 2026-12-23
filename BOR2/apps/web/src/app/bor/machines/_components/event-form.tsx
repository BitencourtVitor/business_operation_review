"use client"

import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Building2, CalendarCheck, CalendarClock, CalendarDays, CalendarPlus, ExternalLink, FileText, Hash, House, Link2, ListChecks, Loader2, MapPin, NotebookPen, Plus, Save, ShieldCheck, Tag, Truck, UserCheck, UserPen, Users, Wrench, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DateInput, Field, FieldTextarea, IconSelect, NameDateInput } from "@/components/common/form-fields"
import { cn } from "@/lib/utils"
import { SearchableSelect } from "@/components/common/searchable-select"
import { useAddCatalogItem, useCatalogTable } from "@/hooks/use-catalog"
import { machinesService, type MachineEvent, type MachineRow, type MachineTypeRow, type SiteRow, type SupplierRow } from "@/services/machines.service"
import { EVENT_GROUPS, EVENT_TYPES } from "../_lib/event-types"
import { EventDocuments, FileViewer, filePath, PickFiles, uploadEventFile } from "./event-documents"
import { MachinePicker } from "./machine-picker"
import { HEADER_TABS, MODAL, MODAL_BODY, MODAL_FOOT, MODAL_HEAD } from "./block"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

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
const novoId = () => String(Date.now())
const CONSTRUCAO = [{ value: "", label: "Not set" }, { value: "building", label: "Building" }, { value: "house", label: "House" }]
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
  const workforce = useCatalogTable("workforce")
  const addSub = useAddCatalogItem("workforce")
  const subcontratados = (workforce.data ?? []).map(r => String(r.name ?? "")).filter(Boolean)
  const engine = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<Ev & MachineEvent>("allocation_events") })
  const suppliers = useQuery({ queryKey: ["machines", "suppliers"], queryFn: () => machinesService.table<SupplierRow>("suppliers") })
  const set = (k: keyof Ev, v: unknown) => setE(x => ({ ...x, [k]: v }))
  const [docs, setDocs] = useState<File[]>([])
  const [recibos, setRecibos] = useState<File[]>([])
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
  // Quem usa é um dos dois, sempre (Premium por padrão); evento antigo com os dois fica com o primeiro.
  const uso = [e.used_by?.[0] ?? "premium"]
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
    intervencoes.some(i => !i.title.trim() || !i.description.trim()) && "title and description of each extra maintenance",
    responsaveis && (!e.requested_by_name || !e.requested_at) && "recorded by and its date",
    responsaveis && (!e.validated_by_name || !e.validated_at) && "validated by and its date",
    DOC_OBRIGATORIO.has(tipo) && nDocs === 0 && !sp.some(l => l.url.trim()) && "a document or SharePoint link",
  ].filter(Boolean) as string[]
  const pronto = falta.length === 0
  // O que falta só aparece depois que a pessoa tenta salvar.
  const [tentou, setTentou] = useState(false)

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
      <DialogContent className={`${MODAL} sm:max-w-3xl`}>
        <DialogHeader className={MODAL_HEAD}>
          <ListChecks className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <DialogTitle className="text-base">New Event</DialogTitle>
            <DialogDescription>What happened?</DialogDescription>
          </div>
        </DialogHeader>
        <div className={`${MODAL_BODY} grid content-start gap-5`}>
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
      <DialogContent className={`${MODAL} sm:max-w-xl`}>
        <DialogHeader className={MODAL_HEAD}>
          <DialogTitle className="flex min-w-0 items-center gap-3 text-base">
            {!event?.id && (
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => set("event_type", undefined)} aria-label="Choose another event">
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", id.box, id.text)}><id.icon className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block">{event?.id ? `Edit ${id.label}` : id.label}</span>
              <span className="block text-xs font-normal text-muted-foreground">{id.hint}</span>
            </span>
          </DialogTitle>
        </DialogHeader>
        <div className={`${MODAL_BODY} grid content-start gap-3 sm:grid-cols-2`}>
          {tipo !== "request_allocation" && (
            <Field label={tipo === "extension_attach" ? "Extension" : "Machine"} className="sm:col-span-2">
              <MachinePicker value={e.machine_id ?? null} onChange={v => set("machine_id", v)}
                machines={maquinas.map(m => {
                  const st = estado.get(m.id)
                  return { id: m.id, unit: m.unit_number, typeId: m.machine_type_id, typeName: types.find(t => t.id === m.machine_type_id)?.nome ?? "",
                    attachment: anexo.has(m.machine_type_id), status: st?.currentStatus, site: siteTitle(st?.currentSiteId) }
                })} />
              {contexto && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3 w-3" />{contexto}</p>}
              {ESTADOS[tipo] && maquinas.length === 0 && <p className="text-xs text-amber-600 dark:text-amber-400">No machine is in a state that allows this event.</p>}
            </Field>
          )}
          {c.tipo && (
            <Field label="Machine type" className="sm:col-span-2">
              <MachinePicker value={e.machine_type_id ?? null} onChange={v => set("machine_type_id", v)}
                machines={types.filter(t => !t.is_attachment).map(t => ({ id: t.id, unit: t.nome, typeId: t.id, typeName: "", attachment: false }))} />
            </Field>
          )}
          {c.fornecedor && (
            <Field label="Supplier" className="sm:col-span-2">
              <SearchableSelect icon={Truck} value={e.supplier_id || "All"} onValueChange={v => set("supplier_id", v === "All" ? null : v)}
                allLabel="Choose" placeholder="Choose" className={CHEIO} options={(suppliers.data ?? []).map(x => ({ value: x.id, label: x.nome }))} />
            </Field>
          )}
          {c.site && (
            <Field label="Jobsite" className={c.obra ? "" : "sm:col-span-2"}>
              <SearchableSelect icon={MapPin} value={e.site_id || "All"} onValueChange={v => set("site_id", v === "All" ? null : v)}
                allLabel="Choose" placeholder="Choose" className={CHEIO} options={sites.filter(s => s.ativo).map(s => ({ value: s.id, label: s.title }))} />
            </Field>
          )}
          {c.obra && (
            // Tipo de construção e número num campo só, ao lado da obra.
            <Field label="Construction and number" className={c.site ? "" : "sm:col-span-2"}>
              <InputGroup>
                <InputGroupAddon><House /></InputGroupAddon>
                <Select value={e.construction_type ?? ""} onValueChange={v => set("construction_type", v || null)}>
                  <SelectTrigger className="h-full w-28 shrink-0 rounded-none border-0 bg-transparent px-1.5 shadow-none ring-0 focus-visible:ring-0 dark:bg-transparent">
                    <span className="truncate text-sm">{CONSTRUCAO.find(o => o.value === (e.construction_type ?? ""))?.label}</span>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    {CONSTRUCAO.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <span className="h-4 w-px shrink-0 bg-border" />
                <Hash className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
                <InputGroupInput value={e.lot_building_number ?? ""} onChange={x => set("lot_building_number", x.target.value)} placeholder="Number" />
              </InputGroup>
            </Field>
          )}
          {tipo === "request_allocation"
            ? <Field label="Date"><DateInput icon={CalendarDays} value={day(e.event_date)} onChange={v => set("event_date", v)} /></Field>
            : <Field label="Date and time"><DateInput icon={CalendarDays} value={day(e.event_date)} onChange={v => set("event_date", v)} time={time} onTime={setTime} /></Field>}
          {c.fim && <Field label={c.fim}><DateInput icon={CalendarClock} value={day(e.end_date)} onChange={v => set("end_date", v)} /></Field>}
          {c.manutencao && (
            <Painel icon={Wrench} title="Maintenance" actions={
              <Tabs value={e.downtime_reason ?? ""} onValueChange={v => set("downtime_reason", v)}>
                <TabsList className={HEADER_TABS}>
                  <TabsTrigger value="preventive"><CalendarCheck className="h-3.5 w-3.5" /> Preventive</TabsTrigger>
                  <TabsTrigger value="corrective"><Wrench className="h-3.5 w-3.5" /> Corrective</TabsTrigger>
                </TabsList>
              </Tabs>}>
              <Field label="Description">
                <FieldTextarea icon={NotebookPen} rows={2} value={e.downtime_description ?? ""} onChange={v => set("downtime_description", v)} placeholder="What broke, what was done" />
              </Field>
              {corretiva && (
                <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                  <span className="flex items-center gap-2"><FileText className="h-4 w-4 text-muted-foreground" /> Generates backcharge</span>
                  <Switch checked={!!e.gera_backcharge} onCheckedChange={v => set("gera_backcharge", !!v)} />
                </label>
              )}
              {corretiva && e.gera_backcharge && (
                <>
                  <Field label="Subcontractors charged">
                    {/* Mesma lista de subcontratados do Forecast; quem não está nela entra por "Add". */}
                    <SearchableSelect icon={UserPen} value="All" allLabel="Choose" placeholder="Choose" className={CHEIO}
                      onValueChange={v => v !== "All" && !fornecedores.some(x => x.nome === v) && set("backcharge_suppliers", [...fornecedores, { id: novoId(), nome: v }])}
                      onCreate={nome => addSub.mutate({ name: nome }, { onSuccess: () => set("backcharge_suppliers", [...fornecedores, { id: novoId(), nome }]), onError: err => toast.error(err.message) })}
                      options={subcontratados.filter(n => !fornecedores.some(x => x.nome === n)).sort().map(n => ({ value: n, label: n }))} />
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
                    <p className="flex items-center gap-1.5 text-xs font-medium"><FileText className="h-3.5 w-3.5 text-muted-foreground" /> Subcontractor Receipts</p>
                    {links.map((l, k) => (
                      <div key={l.url} className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left hover:underline" onClick={() => setView({ name: l.label, path: filePath(l.url) })}>
                          <FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 break-words">{l.label}</span>
                        </button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${l.label}`} onClick={() => set("subcontractor_receipt_links", links.filter((_, x) => x !== k))}><X className="h-4 w-4" /></Button>
                      </div>
                    ))}
                    {recibos.map((f, k) => (
                      <div key={k} className="flex items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-sm">
                        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 break-words">{f.name}</span>
                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${f.name}`} onClick={() => setRecibos(recibos.filter((_, x) => x !== k))}><X className="h-4 w-4" /></Button>
                      </div>
                    ))}
                    <PickFiles label="Attach receipts" onPick={f => setRecibos([...recibos, ...f])} />
                  </div>
                </>
              )}
            </Painel>
          )}
          {c.fimManutencao && (
            <>
              <Field label="Maintenance it closes" className="sm:col-span-2">
                <IconSelect icon={Link2} value={e.corrects_event_id ?? ""} onChange={v => set("corrects_event_id", v || null)}
                  options={[{ value: "", label: e.machine_id ? (abertas.length ? "Choose" : "No open maintenance") : "Choose the machine first" },
                    ...abertas.map(x => ({ value: x.id, label: `${day(x.event_date)}, ${x.downtime_reason === "preventive" ? "Preventive" : "Corrective"}${x.downtime_description ? `: ${x.downtime_description}` : ""}` }))]} />
              </Field>
              <Painel icon={Wrench} title="Extra Maintenance Done" actions={
                <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => set("additional_maintenance_interventions", [...intervencoes, { id: novoId(), type: "corrective", title: "", description: "" }])}>
                  <Plus className="h-3.5 w-3.5" /> Add
                </Button>}>
                {intervencoes.length === 0 && <p className="text-xs text-muted-foreground">None. Use Add if more was done while the machine was down.</p>}
                {intervencoes.map((it, k) => {
                  const muda = (campo: keyof Intervencao, v: string) => set("additional_maintenance_interventions", intervencoes.map((x, j) => j === k ? { ...x, [campo]: v } : x))
                  return (
                    <div key={it.id} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
                      <IconSelect icon={Wrench} value={it.type} onChange={v => muda("type", v)} options={INTERVENCAO} />
                      <InputGroup>
                        <InputGroupAddon><Tag /></InputGroupAddon>
                        <InputGroupInput value={it.title} onChange={x => muda("title", x.target.value)} placeholder="Title" />
                        <InputGroupAddon align="inline-end">
                          <InputGroupButton size="icon-xs" aria-label="Remove" onClick={() => set("additional_maintenance_interventions", intervencoes.filter((_, j) => j !== k))}><X /></InputGroupButton>
                        </InputGroupAddon>
                      </InputGroup>
                      <div className="sm:col-span-2"><FieldTextarea icon={NotebookPen} rows={2} value={it.description} onChange={v => muda("description", v)} placeholder="What was done" /></div>
                    </div>
                  )
                })}
              </Painel>
            </>
          )}
          {c.uso && (
            <Painel icon={Users} title="Who Will Use It" actions={
              <Tabs value={uso[0]} onValueChange={v => set("used_by", [v])}>
                <TabsList className={HEADER_TABS}>
                  <TabsTrigger value="premium"><Building2 className="h-3.5 w-3.5" /> Premium</TabsTrigger>
                  <TabsTrigger value="subcontractor"><Users className="h-3.5 w-3.5" /> Subcontractor</TabsTrigger>
                </TabsList>
              </Tabs>}>
              {uso.includes("subcontractor") && (
                // Um subcontratado, da mesma lista do Forecast (catálogo workforce); quem não está nela entra por
                // "Add" e passa a valer no Forecast também.
                <SearchableSelect icon={Users} value={subsUso[0] || "All"} allLabel="Choose" placeholder="Choose" className={CHEIO}
                  onValueChange={v => set("allocation_subcontractors", v === "All" ? [] : [v])}
                  onCreate={nome => addSub.mutate({ name: nome }, { onSuccess: () => set("allocation_subcontractors", [nome]), onError: err => toast.error(err.message) })}
                  options={[...new Set([...subcontratados, ...subsUso])].sort().map(n => ({ value: n, label: n }))} />
              )}
            </Painel>
          )}
          {responsaveis && (
            // Autoria do evento: quem registrou e quem validou, cada um com nome e data no mesmo campo.
            <Painel icon={ShieldCheck} title="Authorship">
              <Field label="Recorded by">
                <NameDateInput icon={UserPen} dateIcon={CalendarPlus} name={e.requested_by_name ?? ""} onName={v => set("requested_by_name", v)}
                  date={day(e.requested_at)} onDate={v => set("requested_at", v)} />
              </Field>
              <Field label="Validated by">
                <NameDateInput icon={UserCheck} dateIcon={CalendarCheck} name={e.validated_by_name ?? ""} onName={v => set("validated_by_name", v)}
                  date={day(e.validated_at)} onDate={v => set("validated_at", v)} />
              </Field>
            </Painel>
          )}
          <Field label="Notes" className="sm:col-span-2">
            <FieldTextarea icon={NotebookPen} value={e.notas ?? ""} onChange={v => set("notas", v)} rows={3} placeholder="Anything the team should know" />
          </Field>
          <EventDocuments eventId={event?.id} pending={docs} setPending={setDocs} onCount={setNDocs} />
          <div className="grid gap-1.5 sm:col-span-2">
            <p className="flex items-center gap-1.5 text-xs font-medium [&>svg]:h-3.5 [&>svg]:w-3.5"><Link2 className="h-4 w-4 text-muted-foreground" /> SharePoint Links</p>
            {sp.map((l, k) => (
              <InputGroup key={k}>
                <InputGroupAddon><Link2 /></InputGroupAddon>
                <InputGroupInput value={l.url} onChange={x => set("sharepoint_links", sp.map((y, j) => j === k ? { ...y, url: x.target.value } : y))} placeholder="https://..." />
                <InputGroupAddon align="inline-end">
                  {l.url.startsWith("http") && <a href={l.url} target="_blank" rel="noreferrer" aria-label="Open link" className="rounded p-0.5 hover:text-foreground"><ExternalLink className="h-3.5 w-3.5" /></a>}
                  <InputGroupButton size="icon-xs" aria-label="Remove link" onClick={() => set("sharepoint_links", sp.filter((_, j) => j !== k))}><X /></InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            ))}
            <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => set("sharepoint_links", [...sp, { label: "", url: "" }])}><Plus className="h-4 w-4" /> Add link</Button>
          </div>
          {view && <FileViewer file={view} onClose={() => setView(null)} />}
        </div>
        <DialogFooter className={`${MODAL_FOOT} items-center`}>
          {tentou && !pronto && <p className="mr-auto text-xs text-red-500">Missing: {falta.join(", ")}</p>}
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Cancel</Button>
          <Button onClick={() => (pronto ? save.mutate() : setTentou(true))} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {save.isPending ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Bloco do formulário: título à esquerda, controle do lado oposto e os campos embaixo, tudo num container só.
// Sem `overflow-hidden`: dentro da grade do corpo do modal ele deixaria a linha encolher até sumir.
function Painel({ icon: Icon, title, actions, children }: { icon: React.ElementType; title: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  const temCorpo = Array.isArray(children) ? children.some(Boolean) : !!children
  return (
    <div className="grid rounded-lg border sm:col-span-2">
      <div className={`flex min-h-11 items-center gap-2 bg-muted/40 px-3 py-2 ${temCorpo ? "rounded-t-lg border-b" : "rounded-lg"}`}>
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium"><Icon className="h-3.5 w-3.5 text-muted-foreground" /> {title}</p>
        {actions}
      </div>
      {temCorpo && <div className="grid gap-3 p-3">{children}</div>}
    </div>
  )
}
