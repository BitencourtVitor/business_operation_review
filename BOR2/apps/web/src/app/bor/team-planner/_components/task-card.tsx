"use client"

import { Ban, CalendarClock, Check, Repeat, User } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { RoutineOccurrence, TaskStatus, TeamBoard, TeamRoutine, TeamTask } from "@/services/team-planner.service"
import { canEdit, DONE_CARD, fmtShort, MOVES, origin, STATUSES, URGENCIES } from "../_lib/plan"

// Cartão compacto do Quadro: título, empresa, urgência e prazo; embaixo, de
// quem é e, numa faixa própria, para onde ele pode andar.
export function TaskCard({ b, t, now, onOpen, onMove }: {
  b: TeamBoard; t: TeamTask; now: string; onOpen: () => void; onMove: (to: TaskStatus) => void
}) {
  const editable = canEdit(b, t)
  const urgency = URGENCIES.find(u => u.value === t.urgency)
  const late = t.status !== "done" && t.dueDate && t.dueDate < now
  const assignee = b.members.find(m => m.userId === t.assigneeId)?.name.split(" ")[0] ?? "Someone"

  return (
    <div
      draggable={editable}
      onDragStart={e => e.dataTransfer.setData("text/plain", t.id)}
      onClick={onOpen}
      className={`grid w-full min-w-0 cursor-pointer gap-2 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 ${t.status === "done" ? DONE_CARD : "bg-card"} ${editable ? "active:cursor-grabbing" : ""}`}
    >
      <p className="text-sm leading-snug font-semibold break-words">{t.title}</p>
      {t.status === "blocked" && t.blockedReason && (
        <p className="flex items-start gap-1.5 text-[11px] text-red-600 dark:text-red-400">
          <Ban className="mt-0.5 h-3 w-3 shrink-0" /> <span className="min-w-0 break-words">{t.blockedReason}</span>
        </p>
      )}
      {t.companies.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {t.companies.map(c => <span key={c} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground/80">{c}</span>)}
        </div>
      )}
      {/* Urgência e prazo numa linha, separados só pelo espaço: quebra sem deixar divisor sobrando. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
        {urgency && <span className={`flex items-center gap-0.5 font-medium ${urgency.tone}`}><urgency.Icon className="h-3 w-3" />{urgency.label}</span>}
        {t.dueDate && (
          <span className={`flex items-center gap-1 ${late ? "font-medium text-red-600 dark:text-red-400" : ""}`}>
            <CalendarClock className="h-3 w-3" />{fmtShort(t.dueDate)}
          </span>
        )}
      </div>
      {/* Pé: de quem é (a equipe vê; o membro sabe que é dele) e de onde veio. */}
      <div className="flex items-center gap-2 border-t pt-2">
        <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 leading-tight">
          {b.me.role !== "member" && <span className="block truncate text-xs font-medium">{assignee}</span>}
          <span className="block truncate text-[11px] text-muted-foreground">{origin(b, t)}</span>
        </span>
      </div>
      {editable && (
        <Moves items={MOVES[t.status].map(m => {
          const s = STATUSES.find(x => x.key === m.to)!
          return { label: m.label, Icon: s.Icon, tone: s.tone, onClick: () => onMove(m.to) }
        })} />
      )}
    </div>
  )
}

/**
 * Uma ocorrência de rotina no Board: não feita fica em To Do, feita em Done
 * (rotina não passa por Doing, Blocked nem In Review). Mesmo desenho do cartão
 * de tarefa, com o selo de rotina no lugar da urgência.
 */
export function RoutineCard({ b, o, r, onOpen, onDone }: {
  b: TeamBoard; o: RoutineOccurrence; r: TeamRoutine; onOpen: () => void; onDone: (done: boolean) => void
}) {
  const own = b.me.role === "manager" || r.userId === b.me.userId
  const person = b.members.find(m => m.userId === r.userId)?.name.split(" ")[0] ?? ""
  return (
    <div
      draggable={own}
      onDragStart={e => e.dataTransfer.setData("text/plain", `occ:${r.id}|${o.date}`)}
      onClick={onOpen}
      className={`grid w-full min-w-0 cursor-pointer gap-2 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 ${o.done ? DONE_CARD : "bg-card"} ${own ? "active:cursor-grabbing" : ""}`}
    >
      <p className="text-sm leading-snug font-semibold break-words">{r.title}</p>
      {r.companies.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {r.companies.map(c => <span key={c} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground/80">{c}</span>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
        <span className="flex items-center gap-1 font-medium text-primary"><Repeat className="h-3 w-3" />Routine</span>
        <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" />{fmtShort(o.date)}</span>
      </div>
      <div className="flex items-center gap-2 border-t pt-2">
        <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 leading-tight">
          {b.me.role !== "member" && <span className="block truncate text-xs font-medium">{person}</span>}
          <span className="block truncate text-[11px] text-muted-foreground">{origin(b, { ...r, assigneeId: r.userId })}</span>
        </span>
      </div>
      {own && (
        <Moves items={[o.done
          ? { label: "Reopen", Icon: STATUSES[0].Icon, tone: STATUSES[0].tone, onClick: () => onDone(false) }
          : { label: "Done", Icon: Check, tone: "text-emerald-500", onClick: () => onDone(true) }]} />
      )}
    </div>
  )
}

/**
 * A faixa de movimentação: um botão por destino, dividindo a largura do cartão
 * por igual, cada um com o ícone (na cor do status para onde leva) sobre o
 * rótulo. Empilhados, três cabem na coluna mais estreita sem cortar o nome.
 */
function Moves({ items }: { items: { label: string; Icon: React.ElementType; tone: string; onClick: () => void }[] }) {
  return (
    <div className="-mx-3 -mb-3 flex divide-x overflow-hidden rounded-b-lg border-t">
      {items.map(m => (
        <Button key={m.label} variant="ghost" size="sm"
          className="h-auto min-w-0 flex-1 flex-col gap-0.5 rounded-none px-0.5 py-1.5 text-[11px] leading-none"
          onClick={e => { e.stopPropagation(); m.onClick() }}>
          <m.Icon className={`h-3.5 w-3.5 shrink-0 ${m.tone}`} />
          <span>{m.label}</span>
        </Button>
      ))}
    </div>
  )
}
