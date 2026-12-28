"use client"

import { useHVACActuals } from "@/hooks/use-forecast"
import { STAGES } from "./hvac-purchases"

// Datas reais e anotações das etapas registradas no antigo Schedule and Materials (Nicolas e a
// importação do SupplyPro). O HVAC Forecast não acompanha etapa a etapa (HS-32), mas esse
// registro não se perde: fica aqui, só para leitura.
const ORDER = STAGES.map(s => s.value as string)

const fmt = (iso: string | null) => {
  if (!iso) return "—"
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

export function HvacRecorded({ projectId }: { projectId: string }) {
  const { data = [] } = useHVACActuals()
  const rows = data
    .filter(r => r.projectId === projectId && (r.actualStart || r.actualEnd || r.note?.trim()))
    .sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage))
  if (!rows.length) return <p className="text-xs text-muted-foreground">Nothing recorded for this job.</p>

  return (
    <div className="flex flex-col gap-2">
      {rows.map(r => {
        const stage = STAGES.find(s => s.value === r.stage)
        const Icon = stage?.icon
        return (
        <div key={r.stage} className="rounded-lg border bg-muted/40 px-3 py-2">
          <div className="flex items-center gap-2 text-[13px]">
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            <span className="flex-1 font-medium">{stage?.label ?? r.stage}</span>
            <span className="text-[11px] tabular-nums text-muted-foreground">{fmt(r.actualStart)} → {fmt(r.actualEnd)}</span>
          </div>
          {r.note?.trim() && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{r.note}</p>}
          {r.updatedBy && <p className="mt-1 text-right text-[10px] text-muted-foreground/70">{r.updatedBy}</p>}
        </div>
        )
      })}
    </div>
  )
}
