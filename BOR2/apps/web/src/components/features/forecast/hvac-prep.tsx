"use client"

import { useState } from "react"
import { CalendarDays, CheckCircle2, Circle, Loader2 } from "lucide-react"
import type { ForecastProject } from "@bor2/shared"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useSetPrepStep } from "@/hooks/use-forecast"
import { usePermission } from "@/hooks/use-permission"
import { cn } from "@/lib/utils"

// Preparo da obra da HVAC em 4 etapas (HS-32). Marcar grava agora; o calendário ajusta o dia,
// porque a etapa às vezes já aconteceu antes de ser marcada. Manual J, aplicação e aprovação
// vão também para a linha do Permit Control vinculada.
const TZ = "America/New_York"
const isMidnight = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d) === "00:00"

function fmtDone(iso: string) {
  const d = new Date(iso)
  return d.toLocaleString("en-US", {
    timeZone: TZ, month: "short", day: "numeric", year: "numeric",
    ...(isMidnight(d) ? {} : { hour: "numeric", minute: "2-digit" }),
  })
}

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

export function HvacPrep({ project }: { project: ForecastProject }) {
  const { canEdit } = usePermission()
  const editable = canEdit("forecast_hvac")
  const save = useSetPrepStep()
  const [openStep, setOpenStep] = useState<string | null>(null)
  const set = (step: string, doneAt: string | null) => save.mutate({ id: project.id, step, doneAt })

  return (
    <div className="flex flex-col gap-2">
      {(project.permit ?? []).map(s => {
        const step = s.step ?? ""
        const done = !!s.status && s.status !== "dispensed"
        const busy = save.isPending && save.variables?.step === step
        return (
          <div key={s.id ?? step} className="flex items-center gap-2.5 rounded-lg border bg-muted/40 px-3 py-2">
            <button type="button" disabled={!editable || busy} aria-label={done ? `Unmark ${step}` : `Mark ${step}`}
              onClick={() => set(step, done ? null : new Date().toISOString())}
              className="shrink-0 disabled:cursor-default">
              {busy ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                : done ? <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  : <Circle className="h-4 w-4 text-muted-foreground/50" />}
            </button>
            <span className="flex-1 text-[13px] leading-snug">{step}</span>
            {done && (
              <Popover open={openStep === step} onOpenChange={o => setOpenStep(o ? step : null)}>
                <PopoverTrigger disabled={!editable} render={
                  <button type="button" className={cn("flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground",
                    editable && "hover:bg-muted hover:text-foreground")} />
                }>
                  <CalendarDays className="h-3 w-3" />
                  {s.doneAt ? fmtDone(s.doneAt) : "No date"}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto p-0">
                  <Calendar mode="single" selected={s.doneAt ? new Date(s.doneAt) : undefined}
                    onSelect={d => { if (d) { set(step, dayOf(d)); setOpenStep(null) } }} />
                </PopoverContent>
              </Popover>
            )}
          </div>
        )
      })}
    </div>
  )
}
