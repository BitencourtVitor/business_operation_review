"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { CalendarCheck2, CalendarClock, Fan, Layers, Loader2, Plus, Snowflake, Thermometer, Trash2, Wrench } from "lucide-react"
import type { ForecastProject, ForecastPurchase, HVACPurchaseStage } from "@bor2/shared"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { IconSelect } from "@/components/common/form-fields"
import { usePermission } from "@/hooks/use-permission"
import { forecastService } from "@/services/forecast.service"

// Compras de material da obra da HVAC (HS-32): quantas forem precisas, cada uma com etapa
// (opcional), data estimada e data efetiva. Escolher a etapa sugere a data estimada pelo início
// dela; o e-mail diário de compras lê esta lista.
// Mesmos ícones de etapa do antigo Schedule and Materials.
export const STAGES: { value: HVACPurchaseStage; label: string; date: keyof ForecastProject; icon: React.ElementType }[] = [
  { value: "rough", label: "Rough", date: "hvacRoughDate", icon: Wrench },
  { value: "air_handler", label: "Air Handler", date: "hvacAirHandlerDate", icon: Fan },
  { value: "condenser", label: "Condenser", date: "hvacCondenserDate", icon: Thermometer },
  { value: "finish", label: "Finish", date: "hvacFinishDate", icon: Snowflake },
]

const toDate = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d) }
const toISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const fmt = (iso: string | null) => iso ? toDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null

function DatePick({ icon: Icon, label, value, onChange, disabled }: {
  icon: React.ElementType; label: string; value: string | null; onChange: (v: string | null) => void; disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={disabled} render={
        <button type="button" className="flex min-w-0 items-center gap-1.5 rounded-md border bg-background px-2 py-1 text-left text-[11px] enabled:hover:bg-muted" />
      }>
        <Icon className="h-3 w-3 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-col leading-tight">
          <span className={value ? "truncate font-medium" : "truncate text-muted-foreground"}>{fmt(value) ?? "Not set"}</span>
          <span className="text-[9px] text-muted-foreground">{label}</span>
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar mode="single" selected={value ? toDate(value) : undefined}
          onSelect={d => { onChange(d ? toISO(d) : null); setOpen(false) }} />
        {value && (
          <button type="button" onClick={() => { onChange(null); setOpen(false) }}
            className="w-full border-t px-3 py-2 text-left text-xs text-muted-foreground hover:bg-muted">Clear date</button>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function HvacPurchases({ project }: { project: ForecastProject }) {
  const qc = useQueryClient()
  const { canEdit } = usePermission()
  const editable = canEdit("forecast_hvac")
  const refresh = () => qc.invalidateQueries({ queryKey: ["forecast"] })
  const add = useMutation({ mutationFn: () => forecastService.addPurchase(project.id, { stage: null, description: "", estimatedOn: null, purchasedOn: null }), onSuccess: refresh })
  const save = useMutation({ mutationFn: (p: ForecastPurchase) => forecastService.updatePurchase(p.id, p), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: number) => forecastService.deletePurchase(id), onSuccess: refresh })
  const purchases = project.purchases ?? []

  const change = (p: ForecastPurchase, patch: Partial<ForecastPurchase>) => {
    const next = { ...p, ...patch }
    // Etapa escolhida sem data estimada: sugere o início da etapa.
    if (patch.stage && !p.estimatedOn) {
      const start = project[STAGES.find(s => s.value === patch.stage)!.date] as string | null | undefined
      if (start) next.estimatedOn = start.slice(0, 10)
    }
    save.mutate(next)
  }

  return (
    <div className="flex flex-col gap-2">
      {purchases.length === 0 && <p className="text-xs text-muted-foreground">No purchases yet.</p>}
      {purchases.map(p => (
        <div key={p.id} className="grid gap-2 rounded-lg border bg-muted/40 p-2.5">
          <div className="flex items-center gap-2">
            {/* "none" e não "": o seletor ignora valor vazio, e "No stage" nunca era escolhido. */}
            <IconSelect icon={STAGES.find(s => s.value === p.stage)?.icon ?? Layers} value={p.stage ?? "none"}
              onChange={v => change(p, { stage: v === "none" ? null : v as HVACPurchaseStage })}
              className="min-w-0 flex-1"
              options={[{ value: "none", label: "No stage", Icon: Layers }, ...STAGES.map(s => ({ value: s.value, label: s.label, Icon: s.icon }))]} />
            {editable && (
              <button type="button" aria-label="Delete purchase" disabled={remove.isPending} onClick={() => remove.mutate(p.id)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <DatePick icon={CalendarClock} label="Estimated" value={p.estimatedOn} disabled={!editable} onChange={v => change(p, { estimatedOn: v })} />
            <DatePick icon={CalendarCheck2} label="Purchased" value={p.purchasedOn} disabled={!editable} onChange={v => change(p, { purchasedOn: v })} />
          </div>
        </div>
      ))}
      {editable && (
        <Button type="button" variant="outline" size="sm" className="w-fit gap-1.5" disabled={add.isPending} onClick={() => add.mutate()}>
          {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add purchase
        </Button>
      )}
    </div>
  )
}
