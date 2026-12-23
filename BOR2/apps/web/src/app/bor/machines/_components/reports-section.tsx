"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Building2, CalendarCheck, CalendarX, ChevronDown, FileBarChart, FileSpreadsheet, FileText, KeyRound, Loader2, Tractor, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DateInput, Field, IconMultiSelect, IconSelect } from "@/components/common/form-fields"
import { api } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"
import type { Machine, MachineSite } from "@/services/machines.service"
import * as X from "../_lib/reports-export"
import { Block } from "./block"

// Os relatórios do Premium Machines, como seção da página e não modal (MA-34) (app/reports), com os mesmos filtros de lá: período (ou o
// período todo) e o filtro próprio de cada um. Abastecimento saiu: foi descontinuado.
type Extra = "ownership" | "machine" | "maintenance" | "sites"
type Out = { pdf: (d: never, period: string) => void; excel: (d: never) => void; empty: (d: never) => boolean }
const list = (d: unknown[]) => d.length === 0
const REPORTS: ({ id: string; title: string; hint: string; extra?: Extra } & Out)[] = [
  { id: "allocations", title: "Allocations", hint: "Machines out at the end of the period, with due date and cost.", extra: "ownership",
    pdf: X.allocationsPdf, excel: X.allocationsExcel, empty: list },
  { id: "machine-history", title: "Machine History", hint: "Every event of one machine, with the cost of each allocation.", extra: "machine",
    pdf: X.historyPdf, excel: X.historyExcel, empty: (h: X.MachineHistory) => h.events.length === 0 },
  { id: "maintenance-time", title: "Maintenance Time", hint: "Days each machine spent in maintenance.", extra: "maintenance",
    pdf: X.maintenancePdf, excel: X.maintenanceExcel, empty: list },
  { id: "allocation-credits", title: "Allocation Credits", hint: "Active and maintenance days of rented machines, with cost and credit.",
    pdf: X.creditsPdf, excel: X.creditsExcel, empty: list },
  { id: "backcharges", title: "Backcharges", hint: "Corrective maintenance charged to subcontractors.",
    pdf: X.backchargesPdf, excel: X.backchargesExcel, empty: list },
  { id: "events-by-site", title: "Events by Site", hint: "Everything that happened at each site.", extra: "sites",
    pdf: X.eventsBySitePdf, excel: X.eventsBySiteExcel, empty: list },
]

const usDay = (s: string) => `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}`

export function ReportsSection({ machines, sites, query }: { machines: Machine[]; sites: MachineSite[]; query: string }) {
  const [report, setReport] = useState<string | null>(null)
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [ownership, setOwnership] = useState("all")
  const [machine, setMachine] = useState("")
  const [category, setCategory] = useState("all")
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState<"pdf" | "excel" | null>(null)
  const r = REPORTS.find(x => x.id === report)
  const shownReports = REPORTS.filter(x => `${x.title} ${x.hint}`.toLowerCase().includes(query.toLowerCase()))
  const ready = !!r && (all || (!!from && !!to && from <= to)) && (r.extra !== "machine" || !!machine) && (r.extra !== "sites" || picked.length > 0)

  async function run(kind: "pdf" | "excel") {
    if (!r) return
    const q = new URLSearchParams(all ? { all: "true" } : { from: from!, to: to! })
    if (r.extra === "ownership") q.set("ownership", ownership)
    if (r.extra === "machine") q.set("machine", machine)
    if (r.extra === "maintenance") q.set("category", category)
    if (r.extra === "sites") q.set("sites", picked.join(","))
    setBusy(kind)
    try {
      const data = await api.get<never>(`/api/v1/machines/reports/${r.id}?${q}`, useAuthStore.getState().token ?? "")
      if (r.empty(data)) return void toast.info("Nothing to export for these filters.")
      const period = all ? "Whole period" : r.id === "allocations" ? `Up to ${usDay(to!)}` : `From ${usDay(from!)} to ${usDay(to!)}`
      if (kind === "pdf") r.pdf(data, period)
      else r.excel(data)
    } catch {
      toast.error("Could not build the report. Try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Block icon={FileBarChart} title="Reports" count={shownReports.length} className="min-h-0 flex-1">
      {/* Só a lista; o relatório escolhido abre os filtros dentro do próprio cartão. */}
      <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto p-4">
        {shownReports.length === 0 && <p className="text-sm text-muted-foreground">No report matches.</p>}
        {shownReports.map(x => {
          const on = x.id === report
          return (
            <div key={x.id} className={`rounded-lg border bg-background/40 transition-colors ${on ? "border-primary ring-1 ring-primary" : "hover:bg-muted"}`}>
              <button type="button" aria-expanded={on} onClick={() => setReport(on ? null : x.id)} className="flex w-full items-start gap-3 p-3 text-left">
                <FileBarChart className={`mt-0.5 h-4 w-4 shrink-0 ${on ? "text-primary" : "text-muted-foreground"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{x.title}</span>
                  <span className="block text-xs text-muted-foreground">{x.hint}</span>
                </span>
                <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${on ? "rotate-180" : ""}`} />
              </button>
              {on && r && (
                <div className="grid gap-3 border-t p-3 sm:px-10">
              <div className="grid grid-cols-2 gap-2">
                <Field label="From">{all ? <Disabled /> : <DateInput icon={CalendarCheck} value={from} onChange={setFrom} />}</Field>
                <Field label="To">{all ? <Disabled /> : <DateInput icon={CalendarX} value={to} onChange={setTo} />}</Field>
              </div>
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={all} onCheckedChange={v => setAll(!!v)} /> Whole period</label>
              {from && to && from > to && !all && <p className="text-xs text-red-500">The start comes after the end.</p>}

              {r.extra === "ownership" && (
                <Field label="Machines">
                  <IconSelect icon={KeyRound} value={ownership} onChange={setOwnership}
                    options={[{ value: "all", label: "Owned and rented" }, { value: "owned", label: "Owned only" }, { value: "rented", label: "Rented only" }]} />
                </Field>
              )}
              {r.extra === "machine" && (
                <Field label="Machine">
                  <IconSelect icon={Tractor} value={machine} onChange={setMachine} empty="No machines."
                    options={[{ value: "", label: "Choose a machine" }, ...machines.map(m => ({ value: m.id, label: `${m.unitNumber}, ${m.machineType.name}` }))]} />
                </Field>
              )}
              {r.extra === "maintenance" && (
                <Field label="Maintenance">
                  <IconSelect icon={Wrench} value={category} onChange={setCategory}
                    options={[{ value: "all", label: "Preventive and corrective" }, { value: "preventive", label: "Preventive only" }, { value: "corrective", label: "Corrective only" }]} />
                </Field>
              )}
              {r.extra === "sites" && (
                <Field label="Sites">
                  <IconMultiSelect icon={Building2} value={picked} onChange={setPicked} placeholder="Choose sites"
                    options={sites.filter(s => !s.isHeadquarters).map(s => ({ value: s.id, label: s.title }))} />
                </Field>
              )}
              <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <p className="mr-auto text-xs text-muted-foreground">{ready ? "The PDF opens in a new window, ready to print or save." : "Choose the period and the filters to export."}</p>
                <Button variant="outline" disabled={!ready || !!busy} onClick={() => run("pdf")}>
                  {busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} PDF
                </Button>
                <Button disabled={!ready || !!busy} onClick={() => run("excel")}>
                  {busy === "excel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />} Excel
                </Button>
              </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Block>
  )
}

function Disabled() {
  return <div className="flex h-8 items-center rounded-lg border bg-muted/50 px-2.5 text-sm text-muted-foreground">Whole period</div>
}
