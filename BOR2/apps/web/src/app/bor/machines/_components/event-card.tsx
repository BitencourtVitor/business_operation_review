"use client"

import { useState } from "react"
import { CalendarDays, FileText, Hash, UserCheck, UserPen, Users, Wrench } from "lucide-react"
import type { MachineEvent } from "@/services/machines.service"
import { EVENT_TYPES } from "../_lib/event-types"
import { short } from "../_lib/status"
import { EventFilesButton, FileViewer, filePath } from "./event-documents"
import { SiteName } from "./site-name"

// Colunas jsonb do evento que a tabela devolve e o tipo base não descreve.
export type EventDetail = MachineEvent & {
  additional_maintenance_interventions?: { id?: string; type: string; title: string; description?: string }[] | null
  backcharge_suppliers?: ({ nome: string } | string)[] | null
  subcontractor_receipt_links?: { label?: string; name?: string; url: string }[] | null
  used_by?: string[] | null
  allocation_subcontractors?: ({ nome: string } | string)[] | null
}

const REASON: Record<string, string> = { corrective: "Corrective", preventive: "Preventive", other: "Other" }
const nome = (x: { nome: string } | string) => (typeof x === "string" ? x : x.nome)

// Um evento da máquina, com o que o Machines mostra no histórico (MachineDetailsModal).
export function EventCard({ e, siteTitle, createdBy }: { e: EventDetail; siteTitle?: string; createdBy?: string }) {
  const [view, setView] = useState<{ name: string; path: string } | null>(null)
  const t = EVENT_TYPES[e.event_type]
  const obra = [e.construction_type === "building" ? "Building" : e.construction_type === "house" ? "House" : "", e.lot_building_number && `Lot ${e.lot_building_number}`].filter(Boolean).join(", ")
  const extras = e.additional_maintenance_interventions ?? []
  const usedBy = e.used_by ?? []
  const subs = e.allocation_subcontractors ?? []
  const by = [e.requested_by_name && `Recorded by ${e.requested_by_name}`, e.validated_by_name && `validated by ${e.validated_by_name}`].filter(Boolean).join(", ")

  return (
    <div className="grid gap-1.5 rounded-lg border bg-background p-3 text-sm">
      <div className="flex items-center gap-2">
        {t && <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${t.box} ${t.text}`}><t.icon className="h-4 w-4" /></span>}
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{t?.label ?? e.event_type.replace(/_/g, " ")}</span>
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
            <CalendarDays className="h-3 w-3" />{short(e.event_date)}{e.end_date ? ` to ${short(e.end_date)}` : ""}
          </span>
        </span>
        <EventFilesButton eventId={e.id} />
      </div>
      {siteTitle && <SiteName title={siteTitle} />}
      {obra && <p className="flex items-center gap-1.5 text-xs"><Hash className="h-3 w-3 text-muted-foreground" />{obra}</p>}
      {(e.downtime_reason || e.downtime_description) && (
        <p className="flex items-start gap-1.5 text-xs">
          <Wrench className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" />
          <span>{e.downtime_reason && <span className="font-medium">{REASON[e.downtime_reason] ?? e.downtime_reason}</span>}{e.downtime_reason && e.downtime_description ? ": " : ""}{e.downtime_description}</span>
        </p>
      )}
      {extras.length > 0 && (
        <div className="grid gap-1">
          <p className="text-xs font-medium text-muted-foreground">Additional maintenance</p>
          {extras.map((x, i) => (
            <div key={x.id ?? i} className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1 text-xs">
              <span className="font-medium text-amber-700 dark:text-amber-300">{REASON[x.type] ?? x.type}: {x.title}</span>
              {x.description && <p className="text-muted-foreground">{x.description}</p>}
            </div>
          ))}
        </div>
      )}
      {e.gera_backcharge && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">Backcharge</span>
          {(e.backcharge_suppliers ?? []).map((s, i) => <span key={i} className="rounded-full bg-muted px-2 py-0.5 text-xs">{nome(s)}</span>)}
          {(e.subcontractor_receipt_links ?? []).map(l => (
            <button key={l.url} type="button" onClick={() => setView({ name: l.label || l.name || "Receipt", path: filePath(l.url) })}
              className="flex items-center gap-1 text-xs text-primary hover:underline">
              <FileText className="h-3 w-3" />{l.label || l.name || "Receipt"}
            </button>
          ))}
        </div>
      )}
      {usedBy.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs">
          <Users className="h-3 w-3 text-muted-foreground" />
          {usedBy.includes("premium") && usedBy.includes("subcontractor") ? "Premium and subcontractor" : usedBy.includes("premium") ? "Premium" : "Subcontractor"}
          {subs.map((s, i) => <span key={i} className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">{nome(s)}</span>)}
        </p>
      )}
      {e.notas && <p className="break-words text-xs text-muted-foreground">{e.notas}</p>}
      {(by || createdBy) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t pt-1.5 text-[11px] text-muted-foreground">
          {by && <span className="flex items-center gap-1">{e.validated_by_name ? <UserCheck className="h-3 w-3" /> : <UserPen className="h-3 w-3" />}{by}</span>}
          {createdBy && <span>Entered by {createdBy}</span>}
        </p>
      )}
      {view && <FileViewer file={view} onClose={() => setView(null)} />}
    </div>
  )
}
