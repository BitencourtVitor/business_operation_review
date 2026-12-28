"use client"

import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Archive, ArchiveRestore, Building, Link2, LocateFixed, MapPin, NotebookPen, Pencil, Plus, Save, Warehouse, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { Field, FieldInput, FieldTextarea } from "@/components/common/form-fields"
import { SearchableSelect } from "@/components/common/searchable-select"
import { clientsCatalogService } from "@/services/clients.service"
import { machinesService, type Machine, type MachineEvent, type SiteRow } from "@/services/machines.service"
import { SiteName } from "./site-name"
import { Block, GLASS, MODAL, MODAL_BODY, MODAL_FOOT, MODAL_HEAD } from "./block"
import { LocationPicker } from "./location-picker"
import { Tip } from "./tip"
import { SiteDetailsButton } from "./site-details"

// Jobsites (MA-7): as obras onde as máquinas ficam. Cada uma se liga a um job site do Forecast (MA-8): um
// jobsite reúne várias obras, e a máquina fica no jobsite, não numa obra só.
export function JobsitesSection({ machines, onPick, query }: { machines: Machine[]; onPick: (id: string) => void; query: string }) {
  const qc = useQueryClient()
  const sites = useQuery({ queryKey: ["machines", "sites"], queryFn: () => machinesService.table<SiteRow>("sites") })
  const engine = useQuery({ queryKey: ["machines"], queryFn: machinesService.load })
  const events = useQuery({ queryKey: ["machines", "allocation_events"], queryFn: () => machinesService.table<MachineEvent>("allocation_events") })
  const [archived, setArchived] = useState(false)
  const [form, setForm] = useState<Partial<SiteRow> | null>(null)
  const hoje = useMemo(() => machines.reduce((m, x) => x.currentSiteId ? m.set(x.currentSiteId, (m.get(x.currentSiteId) ?? 0) + 1) : m, new Map<string, number>()), [machines])
  // A sede é a mesma da API (flag ou o nome da empresa), não só a flag da tabela.
  const hq = new Set((engine.data?.sites ?? []).filter(s => s.isHeadquarters).map(s => s.id))
  const list = (sites.data ?? []).filter(s => s.ativo !== archived && `${s.title} ${s.address} ${s.forecast_job_site ?? ""}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(hq.has(b.id)) - Number(hq.has(a.id)) || (hoje.get(b.id) ?? 0) - (hoje.get(a.id) ?? 0) || a.title.localeCompare(b.title))
  const arquivar = useMutation({
    mutationFn: (s: SiteRow) => machinesService.save("sites", { ativo: !s.ativo }, s.id),
    onSuccess: (_, s) => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success(s.ativo ? "Jobsite archived" : "Jobsite restored") },
    onError: (e: Error) => toast.error(e.message),
  })

  // Métricas das obras (F-23), como no Machines; o total de obras já está no contador da lista.
  const onSite = machines.filter(m => m.currentSiteId && !hq.has(m.currentSiteId))
  const kpis = [
    { label: "Jobsites in use", value: new Set(onSite.map(m => m.currentSiteId)).size, tone: "" },
    { label: "Machines on jobsites", value: onSite.filter(m => !m.machineType.isAttachment).length, tone: "" },
    { label: "Extensions on jobsites", value: onSite.filter(m => m.machineType.isAttachment).length, tone: "" },
    { label: "Over plan", value: machines.filter(m => m.currentStatus === "exceeded").length, tone: "text-red-600 dark:text-red-400" },
    { label: "Pending requests", value: (events.data ?? []).filter(e => e.event_type === "request_allocation" && e.status === "pending").length, tone: "text-amber-600 dark:text-amber-400" },
  ]

  return (
    <>
    <div className="flex shrink-0 gap-1.5 lg:gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:basis-0">
      {kpis.map(k => (
        <div key={k.label} className={`rounded-xl border px-2 py-2 lg:px-3 ${GLASS}`}>
          <p className="truncate text-[11px] text-muted-foreground">{k.label}</p>
          <p className={`text-xl font-semibold tabular-nums ${k.value ? k.tone : ""}`}>{k.value}</p>
        </div>
      ))}
    </div>
    <Block icon={MapPin} title="Jobsites" count={list.length} className="min-h-0 flex-1 max-sm:min-h-96"
      actions={<div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-muted-foreground"><Switch checked={archived} onCheckedChange={setArchived} />Archived</label>
        <Button size="sm" onClick={() => setForm({ ativo: true })} aria-label="New jobsite"><Plus className="h-4 w-4" /><span className="max-sm:hidden">New jobsite</span></Button>
      </div>}>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto">
        {sites.isLoading && <p className="p-4 text-sm text-muted-foreground">Loading jobsites...</p>}
        {!sites.isLoading && list.length === 0 && <p className="p-4 text-sm text-muted-foreground">No jobsite matches.</p>}
        {list.map(s => (
          <div key={s.id} className="group flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/60">
            {hq.has(s.id) ? <Warehouse className="h-4 w-4 shrink-0 text-muted-foreground" /> : <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />}
            <button type="button" onClick={() => onPick(s.id)} className="min-w-0 flex-1 text-left" disabled={!s.ativo}>
              <SiteName title={s.title} className="font-medium" />
              <span className="block truncate text-xs text-muted-foreground">{s.address}</span>
            </button>
            {hq.has(s.id)
              ? <span className="hidden w-64 truncate text-xs text-muted-foreground md:block"><Warehouse className="mr-1 inline h-3 w-3" />Headquarters</span>
              : <span className={`hidden w-64 truncate text-xs md:block ${s.forecast_job_site ? "text-muted-foreground" : "text-amber-500"}`}>
                  <Link2 className="mr-1 inline h-3 w-3" />{s.forecast_job_site ?? "Not linked to Forecast"}
                </span>}
            <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:w-24">{hoje.get(s.id) ?? 0}<span className="max-sm:hidden"> machines</span></span>
            <SiteDetailsButton siteId={s.id} />
            <Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label={`Edit ${s.title}`} onClick={() => setForm(s)}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Tip label={s.ativo && hoje.get(s.id) ? "Machines are on this jobsite" : s.ativo ? "Archive" : "Restore"}><span>
            <Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label={s.ativo ? `Archive ${s.title}` : `Restore ${s.title}`}
              disabled={arquivar.isPending || (s.ativo && (hoje.get(s.id) ?? 0) > 0)}
              onClick={() => arquivar.mutate(s)}>
              {s.ativo ? <Archive className="h-3.5 w-3.5" /> : <ArchiveRestore className="h-3.5 w-3.5" />}
            </Button>
            </span></Tip>
          </div>
        ))}
      </div>
      {form && <JobsiteForm site={form} onClose={() => setForm(null)} />}
    </Block>
    </>
  )
}

function JobsiteForm({ site, onClose }: { site: Partial<SiteRow>; onClose: () => void }) {
  const qc = useQueryClient()
  const jobSites = useQuery({ queryKey: ["forecast", "job-sites"], queryFn: clientsCatalogService.listJobSites })
  const [s, setS] = useState(site)
  const set = (k: keyof SiteRow, v: unknown) => setS(x => ({ ...x, [k]: v }))
  // Endereço de onde saiu a coordenada atual: mudou o endereço, localiza de novo ao salvar.
  const [geoFor, setGeoFor] = useState(site.latitude && site.longitude ? site.address : undefined)
  // Endereço vira coordenada pelo geocoding do Mapbox (o mesmo token do mapa).
  const geocode = async () => {
    const r = await fetch(`https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(s.address ?? "")}&country=us&limit=1&access_token=${process.env.NEXT_PUBLIC_MAPBOX_TOKEN}`)
    const f = (await r.json()).features?.[0]
    if (!f) throw new Error("Address not found on the map. Check it and try again.")
    const [longitude, latitude] = f.geometry.coordinates as [number, number]
    return { latitude, longitude, city: f.properties.context?.place?.name ?? s.city, state: f.properties.context?.region?.region_code ?? s.state }
  }
  const locate = useMutation({
    mutationFn: geocode,
    onSuccess: g => { setS(x => ({ ...x, ...g })); setGeoFor(s.address) },
    onError: (e: Error) => toast.error(e.message),
  })
  const save = useMutation({
    mutationFn: async () => {
      const { latitude, longitude, city, state } = !s.latitude || !s.longitude || s.address !== geoFor ? await geocode() : s
      return machinesService.save("sites", {
        title: s.title?.trim(), address: s.address?.trim(), latitude, longitude, city, state, country: "USA",
        notas: s.notas || null, forecast_job_site: s.forecast_job_site || null, ativo: s.ativo ?? true,
      }, site.id)
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success(site.id ? "Jobsite updated" : "Jobsite created"); onClose() },
    onError: (e: Error) => toast.error(e.message),
  })
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className={`${MODAL} sm:max-w-lg`}>
        <DialogHeader className={MODAL_HEAD}>
          <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
          <DialogTitle className="min-w-0 text-base">{site.id ? `Edit ${site.title}` : "New Jobsite"}</DialogTitle>
        </DialogHeader>
        <div className={`${MODAL_BODY} grid content-start gap-3`}>
          <Field label="Name"><FieldInput icon={Building} value={s.title ?? ""} onChange={v => set("title", v)} placeholder="Pulte Homes - Chauncy Lake at Westborough" /></Field>
          <Field label="Address">
            <div className="flex gap-2">
              <div className="min-w-0 flex-1"><FieldInput icon={MapPin} value={s.address ?? ""} onChange={v => set("address", v)} placeholder="8 Peters Farm Way, Westborough, MA 01581" /></div>
              <Button variant="outline" onClick={() => locate.mutate()} disabled={!s.address?.trim() || locate.isPending}>
                <LocateFixed className="h-4 w-4" /> {locate.isPending ? "Locating..." : "Locate"}
              </Button>
            </div>
          </Field>
          {s.latitude && s.longitude ? (
            <div className="grid gap-1">
              <LocationPicker lat={s.latitude} lng={s.longitude} onChange={(latitude, longitude) => setS(x => ({ ...x, latitude, longitude }))} />
              <p className="text-[11px] text-muted-foreground">
                {s.address !== geoFor ? "Address changed: press Locate to move the pin. " : "Drag the pin to fix the exact spot. "}
                <span className="tabular-nums">{s.latitude.toFixed(5)}, {s.longitude.toFixed(5)}</span>
              </p>
            </div>
          ) : null}
          <Field label="Forecast job site">
            <SearchableSelect icon={Link2} value={s.forecast_job_site || "All"} onValueChange={v => set("forecast_job_site", v === "All" ? null : v)}
              allLabel="Not linked" placeholder="Not linked" options={[...new Set((jobSites.data ?? []).map(j => j.name))].sort().map(n => ({ value: n, label: n }))} />
          </Field>
          <Field label="Notes"><FieldTextarea icon={NotebookPen} rows={2} value={s.notas ?? ""} onChange={v => set("notas", v)} /></Field>
        </div>
        <DialogFooter className={MODAL_FOOT}>
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={!s.title?.trim() || !s.address?.trim() || save.isPending}><Save className="h-4 w-4" /> {save.isPending ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
