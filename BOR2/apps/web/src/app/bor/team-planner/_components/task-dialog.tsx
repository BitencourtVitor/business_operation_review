"use client"

import { useState } from "react"
import { Ban, Building2, CircleAlert, CalendarClock, CircleDot, Flag, Loader2, Save, Timer, Trash2, Type, User, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { CommentPanel } from "@/components/common/comment-thread"
import { DateInput, DurationInput, Field, FieldInput, IconMultiSelect, IconSelect } from "@/components/common/form-fields"
import { HoldButton } from "@/components/common/hold-button"
import { teamPlannerService, type TaskInput, type TaskStatus, type TeamBoard, type TeamTask, type Urgency } from "@/services/team-planner.service"
import { canEdit, companyField, fmtShort, hours, STATUS_OPTIONS, URGENCIES } from "../_lib/plan"
import { useTeamMutation } from "../_lib/use-team-mutation"

const stamp = (s: string | null) => s ? new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null

// Abrir a tarefa: tudo editável para quem pode mexer nela; o resto só lê.
// `askBlock` abre direto pedindo o motivo (veio de arrastar para Blocked).
export function TaskDialog({ b, task, askBlock = false, onClose }: {
  b: TeamBoard; task: TeamTask | null; askBlock?: boolean; onClose: () => void
}) {
  const [f, setF] = useState<TaskInput>(() => task
    ? { ...task, status: askBlock ? "blocked" : task.status }
    : { title: "", notes: "", assigneeId: b.me.role === "manager" ? b.members[0]?.userId ?? "" : b.me.userId, companies: [], urgency: "medium", dueDate: null, estHours: 1, status: "todo", blockedReason: "" })
  const set = <K extends keyof TaskInput>(k: K, v: TaskInput[K]) => setF(p => ({ ...p, [k]: v }))
  const editable = !task || canEdit(b, task)
  const canDelete = task && (b.me.role === "manager" || (task.createdBy === b.me.userId && task.assigneeId === b.me.userId))
  const co = companyField(b, f.assigneeId, f.companies)
  const save = useTeamMutation(() => teamPlannerService.saveTask(task?.id ?? null, { ...f, companies: co.value }), onClose)
  const remove = useTeamMutation(() => teamPlannerService.deleteTask(task!.id), onClose)
  const needsReason = f.status === "blocked" && !f.blockedReason.trim()

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      {/* Tarefa existente: a conversa num bloco à parte, colado à direita, como no Forecast. */}
      <DialogContent className={`flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:flex-row ${task ? "sm:max-w-[920px] sm:[&>[data-slot=dialog-close]]:right-[328px]" : "sm:max-w-xl"}`}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4">
        <DialogHeader>
          <DialogTitle>{task ? "Task" : "New Task"}</DialogTitle>
        </DialogHeader>

        {/* Quem e de qual empresa; depois status, urgência e prazo lado a lado; o tempo
            estimado com o aviso de carga ao lado; as notas por último. */}
        {/* overflow-x-hidden: o botão de limpar a data sai 4 px do campo (margem negativa do addon) e criava rolagem lateral; o px-1 deixa o anel de foco aparecer inteiro. */}
        <div className="-mx-1 grid min-h-0 flex-1 content-start gap-3 overflow-x-hidden overflow-y-auto px-1">
        <fieldset disabled={!editable} className="grid gap-3">
          <Field label="Title">
            <FieldInput icon={Type} value={f.title} onChange={v => set("title", v)} placeholder="Short and clear, e.g. Recon Amex Framing Nov" autoFocus={!task} />
          </Field>
          <div className={`grid gap-3 ${b.me.role !== "member" ? "sm:grid-cols-2" : ""}`}>
            {b.me.role !== "member" && (
              <Field label="Assigned to">
                <IconSelect icon={User} value={f.assigneeId} onChange={v => set("assigneeId", v)}
                  options={b.members.map(m => ({ value: m.userId, label: m.name }))} empty="No one on the team yet. Add people in Preferences first." />
              </Field>
            )}
            <Field label="Company">
              <IconMultiSelect icon={Building2} value={co.value} onChange={v => set("companies", v)} options={co.options} disabled={co.locked} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Status">
              <IconSelect<TaskStatus> icon={STATUS_OPTIONS.find(o => o.value === f.status)?.Icon ?? CircleDot} value={f.status}
                onChange={v => set("status", v)} options={STATUS_OPTIONS} />
            </Field>
            <Field label="Urgency">
              <IconSelect<Urgency> icon={URGENCIES.find(u => u.value === f.urgency)?.Icon ?? Flag} value={f.urgency} onChange={v => set("urgency", v)} options={URGENCIES} />
            </Field>
            <Field label="Due date">
              <DateInput icon={CalendarClock} value={f.dueDate} onChange={v => set("dueDate", v)} />
            </Field>
          </div>
          {f.status === "blocked" && (
            <Field label="Why is it blocked?">
              <FieldInput icon={Ban} value={f.blockedReason} onChange={v => set("blockedReason", v)}
                placeholder="e.g. Waiting for the accountant" autoFocus={askBlock} />
            </Field>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Estimated time" className="w-48">
              <DurationInput icon={Timer} value={f.estHours} onChange={v => set("estHours", v)} aria-label="Estimated time" />
            </Field>
            {/* Antes de atribuir, quanto a pessoa ainda tem livre no período aberto na página. */}
            {!task && (() => {
              const l = b.load.find(x => x.userId === f.assigneeId)
              if (!l) return null
              const after = l.free - f.estHours
              // Quem cria para si lê "You"; o gestor lê o nome. O período vai por extenso.
              const self = f.assigneeId === b.me.userId
              const who = self ? "You" : b.members.find(m => m.userId === f.assigneeId)?.name.split(" ")[0]
              const when = `${fmtShort(b.from)} to ${fmtShort(b.to)}`
              return (
                <p className={`flex h-8 min-w-0 flex-1 items-center gap-1.5 text-xs ${after < 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>
                  {after < 0 && <CircleAlert className="h-3.5 w-3.5 shrink-0" />}
                  {after < 0 ? `${who} would be ${hours(-after)} over capacity in ${when}.`
                    : after === 0 ? `This task fills all of ${self ? "your" : `${who}'s`} free time in ${when}.`
                    : `${who} ${self ? "keep" : "keeps"} ${hours(after)} free in ${when} after this task.`}
                </p>
              )
            })()}
          </div>
          <Field label="Notes">
            <Textarea value={f.notes} onChange={e => set("notes", e.target.value)} rows={3} placeholder="Context and how to do it" />
          </Field>
        </fieldset>

        {task && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span>Created {stamp(task.createdAt)}{task.createdByName && ` by ${task.createdByName}`}</span>
            {task.startedAt && <span>Started {stamp(task.startedAt)}</span>}
            {task.doneAt && <span>Done {stamp(task.doneAt)}</span>}
          </p>
        )}
        </div>

        <DialogFooter className="rounded-none sm:justify-between">
          {canDelete ? (
            // Apagar não tem volta: segurar o botão, não esbarrar nele.
            <HoldButton tone="danger" disabled={remove.isPending} onConfirmar={() => remove.mutate(undefined)} aria-label="Hold to delete" className="h-8 px-3">
              {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Hold to delete
            </HoldButton>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> {editable ? "Cancel" : "Close"}</Button>
            {editable && (
              <Button disabled={!f.title.trim() || needsReason || save.isPending} onClick={() => save.mutate(undefined)}>
                {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
              </Button>
            )}
          </div>
        </DialogFooter>
        </div>
        {task && (
          <CommentPanel queryKey={["team-planner", "comments", "task", task.id]} api={{
            list: () => teamPlannerService.taskComments(task.id),
            add: body => teamPlannerService.addTaskComment(task.id, body),
            update: teamPlannerService.updateComment,
            remove: teamPlannerService.deleteComment,
          }} />
        )}
      </DialogContent>
    </Dialog>
  )
}
