"use client"

import { Building2, CalendarDays, Truck, Wrench } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { AllocationPeriod, Machine, MachineSite } from "@/services/machines.service"
import { iso, money, periodTone, short, STATUS } from "../_lib/status"

const KIND_ICON = { allocation: Building2, maintenance: Wrench, transit: Truck }
const Sep = () => <span className="h-3 w-px bg-border" aria-hidden />

// Detalhe de uma máquina: o que ela é, onde está, quanto custou e o histórico
// de períodos, do mais recente ao mais antigo.
export function MachineDialog({ machine, periods, sites, onClose }: {
  machine: Machine; periods: AllocationPeriod[]; sites: Map<string, MachineSite>; onClose: () => void
}) {
  const today = iso(new Date())
  const mine = periods.filter(p => p.machineId === machine.id).sort((a, b) => b.start.localeCompare(a.start))
  const used = mine.filter(p => p.kind === "allocation")
  const cost = used.reduce((s, p) => s + p.cost, 0)
  const over = used.reduce((s, p) => s + p.daysExceeded, 0)
  const st = STATUS[machine.currentStatus]
  const here = machine.currentSiteId ? sites.get(machine.currentSiteId) : null
  const rate = machine.billingType && { daily: machine.dailyRate, weekly: machine.weeklyRate, monthly: machine.monthlyRate }[machine.billingType]

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {machine.unitNumber}
            <span className="text-sm font-normal text-muted-foreground">{machine.machineType.name}</span>
            <Badge variant="outline" className="ml-1 gap-1.5"><span className={`h-2 w-2 rounded-full ${st.dot}`} />{st.label}</Badge>
          </DialogTitle>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-3">
          <Info label="Where" value={here ? here.title : "Yard"} hint={machine.currentSince ? `Since ${short(machine.currentSince)}` : undefined} />
          <Info label={machine.ownershipType === "rented" ? `Rented from ${machine.supplier?.name}` : "Owned"} value={machine.billingType ? `${money(rate || 0)} / ${({ daily: "day", weekly: "week", monthly: "month" })[machine.billingType]}` : "No rate"} />
          <Info label="Allocation cost" value={money(cost)} hint={over ? `${over} days over plan` : "No days over plan"} />
        </div>

        <div className="-mx-1 grid min-h-0 flex-1 content-start gap-1 overflow-y-auto px-1">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" /> History</p>
          {mine.map(p => {
            const Icon = KIND_ICON[p.kind]
            const tone = periodTone(p)
            return (
              <div key={p.id} className="flex items-center gap-3 rounded-md border bg-background px-3 py-2">
                <span className={`h-8 w-1 shrink-0 rounded-full ${tone.cls}`} aria-hidden />
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{p.kind === "allocation" ? sites.get(p.siteId)?.title : tone.label}{p.lotBuildingNumber ? `, Lot ${p.lotBuildingNumber}` : ""}</p>
                  <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                    {p.actualEnd || p.start > today ? `${short(p.start)} to ${short(p.actualEnd ?? p.plannedEnd ?? p.start)}` : `Since ${short(p.start)}, planned until ${short(p.plannedEnd ?? p.start)}`}<Sep />{tone.label}
                    {p.kind === "allocation" && <><Sep />{p.daysUsed} of {p.daysPlanned} days</>}
                  </p>
                </div>
                {p.cost > 0 && <span className="text-sm font-medium tabular-nums">{money(p.cost)}</span>}
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Info({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 px-3 py-2">
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-semibold">{value}</p>
      {hint && <p className="truncate text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}
