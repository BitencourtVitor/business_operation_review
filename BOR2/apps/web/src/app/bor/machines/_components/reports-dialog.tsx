"use client"

import { useState } from "react"
import { Building2, CalendarCheck, CalendarX, FileBarChart, FileSpreadsheet, FileText, KeyRound, Tractor, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DateInput, Field, IconMultiSelect, IconSelect } from "@/components/common/form-fields"
import type { Machine, MachineSite } from "@/services/machines.service"

// Os 7 relatórios do Premium Machines (app/reports), com os mesmos filtros de lá:
// período (ou o período todo), e o filtro próprio de cada um.
type Extra = "ownership" | "machine" | "maintenance" | "sites"
const REPORTS: { id: string; title: string; hint: string; extra?: Extra; excel: boolean }[] = [
  { id: "allocations", title: "Allocations", hint: "Every allocation in the period, with days and cost.", extra: "ownership", excel: true },
  { id: "machine-history", title: "Machine History", hint: "Where one machine was, day by day.", extra: "machine", excel: true },
  { id: "refueling-control", title: "Refueling Control", hint: "Refuelings by machine and supplier.", excel: true },
  { id: "maintenance-time", title: "Maintenance Time", hint: "Days each machine spent in maintenance.", extra: "maintenance", excel: true },
  { id: "allocation-credits", title: "Allocation Credits", hint: "Credits from downtime on rented machines.", excel: true },
  { id: "backcharges", title: "Backcharges", hint: "Charges passed on to subcontractors.", excel: true },
  { id: "events-by-site", title: "Events by Site", hint: "Everything that happened at each site.", extra: "sites", excel: false },
]

export function ReportsDialog({ machines, sites, onClose }: { machines: Machine[]; sites: MachineSite[]; onClose: () => void }) {
  const [report, setReport] = useState(REPORTS[0].id)
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [ownership, setOwnership] = useState("all")
  const [machine, setMachine] = useState("")
  const [category, setCategory] = useState("all")
  const [picked, setPicked] = useState<string[]>([])
  const r = REPORTS.find(x => x.id === report)!
  const ready = (all || (!!from && !!to && from <= to)) && (r.extra !== "machine" || !!machine) && (r.extra !== "sites" || picked.length > 0)

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileBarChart className="h-4 w-4 text-muted-foreground" /> Reports</DialogTitle>
        </DialogHeader>
        <div className="grid min-h-0 gap-4 overflow-y-auto sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-1.5" role="radiogroup" aria-label="Report">
            {REPORTS.map(x => (
              <button key={x.id} type="button" role="radio" aria-checked={x.id === report} onClick={() => setReport(x.id)}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted ${x.id === report ? "border-primary ring-1 ring-primary" : ""}`}>
                <FileBarChart className={`mt-0.5 h-4 w-4 shrink-0 ${x.id === report ? "text-primary" : "text-muted-foreground"}`} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{x.title}</span>
                  <span className="block text-xs text-muted-foreground">{x.hint}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid content-start gap-3 self-start rounded-lg border bg-muted/30 p-3">
            <p className="text-sm font-semibold">{r.title}</p>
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
          </div>
        </div>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-xs text-muted-foreground">{ready ? "Export turns on when the Premium Machines API is live." : "Choose the period and the filters to export."}</p>
          <div className="flex gap-2">
            <Button variant="outline" disabled><FileText className="h-4 w-4" /> PDF</Button>
            {r.excel && <Button disabled><FileSpreadsheet className="h-4 w-4" /> Excel</Button>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Disabled() {
  return <div className="flex h-8 items-center rounded-lg border bg-muted/50 px-2.5 text-sm text-muted-foreground">Whole period</div>
}
