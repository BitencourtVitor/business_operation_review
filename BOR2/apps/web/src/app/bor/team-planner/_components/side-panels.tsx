"use client"

import { Link2, TriangleAlert } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { teamPlannerService, type MemberLoad, type TeamBoard } from "@/services/team-planner.service"
import { DONE, fmtShort, hours, occupancyText, occupancyTone, uncovered } from "../_lib/plan"
import { useTeamMutation } from "../_lib/use-team-mutation"

/** O endereço sem o https:// e cortado, para caber no tooltip. */
const shortUrl = (u: string) => {
  const s = u.replace(/^https?:\/\/(www\.)?/, "")
  return s.length > 40 ? `${s.slice(0, 39)}…` : s
}

/** O link do manual: um botãozinho; passando o mouse, o que é, o endereço e onde abre. */
function LinkButton({ url }: { url: string }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={
          <a href={url} target="_blank" rel="noreferrer" aria-label="Open the process manual page" onClick={e => e.stopPropagation()}
            className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-background text-primary transition-colors hover:border-primary/50 hover:bg-primary/10" />
        }>
          <Link2 className="h-3.5 w-3.5" />
        </TooltipTrigger>
        <TooltipContent side="right" className="grid max-w-64 gap-0.5 text-left">
          <span className="font-semibold">Link</span>
          <span className="break-all opacity-80">{shortUrl(url)}</span>
          <span className="opacity-60">Click to open in a new tab</span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

const Sep = () => <span className="h-3 w-px bg-border" aria-hidden />

function LoadBar({ name, l, active, onClick }: { name: string; l: MemberLoad; active?: boolean; onClick?: () => void }) {
  const pct = Math.round(l.occupancy)
  return (
    <button
      type="button" onClick={onClick} disabled={!onClick}
      className={`grid w-full gap-1.5 rounded-lg border p-2.5 text-left transition-colors enabled:hover:border-primary/50 ${active ? "border-primary/60 bg-primary/5" : "bg-background"}`}
    >
      <span className="flex items-center justify-between gap-2 text-sm">
        <span className="truncate font-medium">{name}</span>
        <span className={`font-semibold tabular-nums ${occupancyText(pct)}`}>{pct}%</span>
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted">
        <span className={`block h-full ${occupancyTone(pct)}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
        <span className="flex items-center gap-1.5">
          {hours(l.routineHours + l.taskHours)} of {hours(l.available)}<Sep />routine {hours(l.routineHours)}
        </span>
        <span className={`font-medium ${l.free < 0 ? "text-red-600 dark:text-red-400" : "text-foreground"}`}>
          {l.free < 0 ? `${hours(-l.free)} over` : `${hours(l.free)} free`}
        </span>
      </span>
    </button>
  )
}

/** Carga do período: a equipe para o gestor e o lead (clicar filtra), a própria para o membro. */
export function LoadPanel({ b, person, onPerson }: { b: TeamBoard; person: string; onPerson: (id: string) => void }) {
  const team = b.me.role !== "member"
  // O gestor distribui; a carga que importa é a de quem recebe.
  const rows = b.load.filter(l => team ? b.members.find(m => m.userId === l.userId)?.role !== "manager" : l.userId === b.me.userId)
  return (
    <section className="flex min-h-0 flex-[0_1_auto] flex-col gap-2 rounded-xl border bg-card p-3">
      <header className="flex shrink-0 items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{team ? "Team Load" : "My Capacity"}</h2>
        {team && rows.length > 0 && <span className="text-[11px] text-muted-foreground">Click to filter</span>}
      </header>
      <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto">
      {rows.length === 0 && <p className="py-2 text-center text-xs text-muted-foreground">No one on the team yet.</p>}
      {rows.map(l => (
        <LoadBar
          key={l.userId} l={l}
          name={b.members.find(m => m.userId === l.userId)?.name ?? ""}
          active={person === l.userId}
          onClick={team ? () => onPerson(person === l.userId ? "" : l.userId) : undefined}
        />
      ))}
      </div>
    </section>
  )
}

/** Rotinas do dia: marcar como feita é um clique. */
export function RoutinesPanel({ b, day, person }: { b: TeamBoard; day: string; person: string }) {
  const toggle = useTeamMutation((a: { id: string; done: boolean }) => teamPlannerService.setDone(a.id, day, a.done))
  const items = b.occurrences
    .filter(o => o.date === day)
    .map(o => ({ o, r: b.routines.find(r => r.id === o.routineId)! }))
    .filter(x => x.r && (!person || x.r.userId === person))
  const done = items.filter(x => x.o.done).length
  const team = b.me.role !== "member"
  return (
    <section className="flex min-h-0 flex-[0_1_auto] flex-col gap-2 rounded-xl border bg-card p-3">
      <header className="flex shrink-0 items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Routines for {fmtShort(day)}</h2>
        {items.length > 0 && <span className="text-[11px] text-muted-foreground tabular-nums">{done} of {items.length} done</span>}
      </header>
      {/* -mx-2: a linha ganha fundo no hover, e o texto continua alinhado ao título do bloco. */}
      <div className="-mx-2 grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto">
      {items.map(({ o, r }) => {
        const own = b.me.role === "manager" || r.userId === b.me.userId
        const warn = uncovered(b, r.userId, day, o.done)
        return (
          <label key={r.id} title={warn ?? undefined} className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/60 ${own ? "cursor-pointer" : ""} ${o.done ? DONE : ""}`}>
            <Checkbox className="mt-0.5" checked={o.done} disabled={!own || toggle.isPending} onCheckedChange={v => toggle.mutate({ id: r.id, done: !!v })} />
            <span className="min-w-0 flex-1">
              {/* Título inteiro (quebra linha); quem faz e quanto tempo, embaixo. */}
              <span className={`block leading-snug break-words ${warn && !o.done ? "text-amber-600 dark:text-amber-400" : ""}`}>
                {warn && <TriangleAlert className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-amber-500" aria-label="Uncovered" />}
                {r.title}
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                {team && <><span>{b.members.find(m => m.userId === r.userId)?.name}</span><span className="h-3 w-px bg-border" aria-hidden /></>}
                {hours(r.estHours)}
              </span>
            </span>
            {r.procedureUrl && <LinkButton url={r.procedureUrl} />}
          </label>
        )
      })}
      {items.length === 0 && <p className="py-2 text-center text-xs text-muted-foreground">No routines on this day.</p>}
      </div>
    </section>
  )
}
