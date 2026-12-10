"use client"

import { Building2, CalendarDays, Link2, Repeat, Timer, TriangleAlert, User, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CommentPanel } from "@/components/common/comment-thread"
import { teamPlannerService, type TeamBoard } from "@/services/team-planner.service"
import { hours, parse, uncovered } from "../_lib/plan"
import { useTeamMutation } from "../_lib/use-team-mutation"
import { describe } from "./routines"

// Uma rotina num dia: o que é, de quem, o check do dia e a conversa daquela
// ocorrência (cada dia tem a sua; a rotina se repete, o comentário não).
export function OccurrenceDialog({ b, routineId, date, onClose }: { b: TeamBoard; routineId: string; date: string; onClose: () => void }) {
  const r = b.routines.find(x => x.id === routineId)
  const done = b.occurrences.some(o => o.routineId === routineId && o.date === date && o.done)
  const toggle = useTeamMutation((v: boolean) => teamPlannerService.setDone(routineId, date, v))
  if (!r) return null
  const own = b.me.role === "manager" || r.userId === b.me.userId
  const warn = uncovered(b, r.userId, date, done)
  const rows: [React.ElementType, string][] = [
    [User, b.members.find(m => m.userId === r.userId)?.name ?? ""],
    [CalendarDays, parse(date).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })],
    [Repeat, describe(r) ?? ""],
    [Timer, hours(r.estHours)],
    [Building2, r.companies.join(", ")],
  ]

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[760px] sm:flex-row sm:[&>[data-slot=dialog-close]]:right-[328px]">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Repeat className="h-4 w-4 text-muted-foreground" /> {r.title}</DialogTitle>
        </DialogHeader>
          <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto">
            {warn && (
              <p className="flex items-start gap-1.5 rounded-md border border-amber-500/70 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-600 dark:text-amber-400">
                <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" />{warn}
              </p>
            )}
            <div className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
              {rows.filter(([, v]) => v).map(([Icon, v]) => (
                <div key={v} className="flex items-start gap-2">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 break-words">{v}</span>
                </div>
              ))}
              {r.procedureUrl && (
                <a href={r.procedureUrl} target="_blank" rel="noreferrer" className="flex items-start gap-2 text-sm text-primary hover:underline">
                  <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> Process manual page
                </a>
              )}
            </div>
            <label className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${own ? "cursor-pointer" : ""}`}>
              <Checkbox checked={done} disabled={!own || toggle.isPending} onCheckedChange={v => toggle.mutate(!!v)} />
              Done on this day
            </label>
          </div>
        {/* Sem cantos próprios: quem arredonda é o modal; com a conversa ao lado, o canto direito do rodapé ficava recortado. */}
        <DialogFooter className="rounded-none">
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Close</Button>
        </DialogFooter>
        </div>
        {/* Cada dia tem a sua conversa: a rotina se repete, o comentário não. */}
        <CommentPanel queryKey={["team-planner", "comments", "occurrence", routineId, date]} api={{
          list: () => teamPlannerService.occurrenceComments(routineId, date),
          add: body => teamPlannerService.addOccurrenceComment(routineId, date, body),
          update: teamPlannerService.updateComment,
          remove: teamPlannerService.deleteComment,
        }} />
      </DialogContent>
    </Dialog>
  )
}
