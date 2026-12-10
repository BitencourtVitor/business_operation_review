"use client"

import { useState } from "react"
import {
  Building2, CalendarDays, CalendarRange, Check, Hash, Link2, Loader2, Pencil, Plus, Repeat, Save, Timer,
  Trash2, Type, User, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { DateInput, DurationInput, Field, FieldInput, IconMultiSelect, IconSelect, NumberInput } from "@/components/common/form-fields"
import { teamPlannerService, type Frequency, type RoutineInput, type TeamBoard, type TeamRoutine } from "@/services/team-planner.service"
import { companyField, FREQUENCIES, origin, hours, mondayOf, parse, today, WEEKDAYS } from "../_lib/plan"
import { useTeamMutation } from "../_lib/use-team-mutation"
import { Panel, Slide, useLinger } from "./panel"

export const describe = (r: TeamRoutine) => {
  const wd = r.weekday ? WEEKDAYS[r.weekday - 1] : ""
  switch (r.frequency) {
    case "daily": return "Every weekday"
    case "weekly": return `Every ${wd}`
    case "biweekly": return `Every other ${wd}`
    case "monthly": return `Monthly, day ${r.monthDay}`
  }
}

// Rotinas: cada pessoa cadastra as suas uma vez, e elas aparecem sozinhas no
// calendário. O gestor vê e ajusta as de todos. Mesmo formato das ausências:
// o formulário abre pelo Add routine (ou pelo lápis) e some ao salvar.
export function Routines({ b, open, setOpen }: { b: TeamBoard; open: boolean; setOpen: (v: boolean) => void }) {
  const [editing, setEditing] = useState<TeamRoutine | "new" | null>(null)
  const lingering = useLinger(editing)
  const remove = useTeamMutation((id: string) => teamPlannerService.deleteRoutine(id))
  // Editar e apagar: o gestor, qualquer uma; os outros, só a que eles mesmos
  // cadastraram. A que o gestor passou, a pessoa só marca como feita.
  const mine = (r: TeamRoutine) => b.me.role === "manager" || (r.userId === b.me.userId && r.createdBy === b.me.userId)
  const team = b.me.role !== "member"
  const name = (id: string) => b.members.find(m => m.userId === id)?.name ?? ""
  const list = [...b.routines].sort((x, y) => name(x.userId).localeCompare(name(y.userId)) || x.title.localeCompare(y.title))
  const Sep = () => <span className="h-3 w-px bg-border" aria-hidden />

  return (
    <Panel
      title="Routines" open={open} onToggle={() => setOpen(!open)}
      hint="Set once; they show up on the calendar by themselves."
      summary={`${list.length} routine${list.length === 1 ? "" : "s"}`}
      actions={<Button disabled={!!editing} onClick={() => setEditing("new")}><Plus className="h-4 w-4" /> Add routine</Button>}
      top={editing === "new" && <RoutineForm key="new" b={b} routine={null} onDone={() => setEditing(null)} />}
    >
      {/* A rotina em edição vira o formulário no lugar dela (deslizando), para não aparecer duas vezes. */}
      {list.map(r => {
        const isEditing = editing !== "new" && editing?.id === r.id
        return (
          <div key={r.id}>
            <Slide open={!isEditing}>
            <div className="flex items-center gap-3 rounded-md border bg-background px-3 py-2">
              <Repeat className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.title}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                  {team && <><span className="font-medium text-foreground/80">{name(r.userId)}</span><Sep /></>}
                  {describe(r)}<Sep />{hours(r.estHours)} each
                  {!mine(r) && <><Sep />{origin(b, { ...r, assigneeId: r.userId })}</>}
                  {r.companies.length > 0 && <><Sep />{r.companies.join(", ")}</>}
                  {r.procedureUrl && (
                    <><Sep />
                      <a href={r.procedureUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-primary underline-offset-2 hover:underline">
                        <Link2 className="h-3 w-3" /> Procedure
                      </a></>
                  )}
                </p>
              </div>
              {mine(r) && (
                <>
                  <Button size="icon" variant="outline" aria-label={`Edit ${r.title}`} onClick={() => setEditing(r)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="outline" aria-label={`Remove ${r.title}`} disabled={remove.isPending}
                    className="hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                    onClick={() => remove.mutate(r.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
            </Slide>
            <Slide open={isEditing}>
              {lingering !== "new" && lingering?.id === r.id && <RoutineForm b={b} routine={r} onDone={() => setEditing(null)} />}
            </Slide>
          </div>
        )
      })}
      {list.length === 0 && (
        <p className="rounded-md border border-dashed py-4 text-center text-xs text-muted-foreground">
          No routines yet. Add what {team ? "the team does" : "you do"} every day, week or month.
        </p>
      )}
    </Panel>
  )
}

function RoutineForm({ b, routine, onDone }: { b: TeamBoard; routine: TeamRoutine | null; onDone: () => void }) {
  const [f, setF] = useState<RoutineInput>(() => routine ?? {
    userId: b.me.role === "manager" ? (b.members.find(m => m.role !== "manager")?.userId ?? b.me.userId) : b.me.userId, title: "", companies: [], frequency: "daily", weekday: 1, monthDay: 1,
    anchorDate: mondayOf(parse(today())), estHours: 0.5, procedureUrl: "",
  })
  const set = <K extends keyof RoutineInput>(k: K, v: RoutineInput[K]) => setF(p => ({ ...p, [k]: v }))
  const co = companyField(b, f.userId, f.companies)
  const save = useTeamMutation(() => teamPlannerService.saveRoutine(routine?.id ?? null, { ...f, companies: co.value }), onDone)
  const needsDay = f.frequency === "weekly" || f.frequency === "biweekly"
  const manager = b.me.role === "manager"

  return (
    <div className="grid gap-3 rounded-md border border-primary/40 bg-background p-3">
      <Field label="Title">
        <FieldInput icon={Type} value={f.title} onChange={v => set("title", v)} placeholder="e.g. Daily recon Framing" autoFocus />
      </Field>
      {/* Quem faz (só o gestor escolhe) com 40%; a empresa com 60%. */}
      <div className={`grid gap-3 ${manager ? "sm:grid-cols-[2fr_3fr]" : ""}`}>
        {manager && (
          <Field label="Who does it">
            <IconSelect icon={User} value={f.userId} onChange={v => set("userId", v)}
              options={b.members.filter(m => m.role !== "manager").map(m => ({ value: m.userId, label: m.name }))} empty="No one on the team yet. Add people in Preferences first." />
          </Field>
        )}
        <Field label="Company">
          <IconMultiSelect icon={Building2} value={co.value} onChange={v => set("companies", v)} options={co.options} disabled={co.locked} />
        </Field>
      </div>
      {/* Duração e link têm largura fixa (cabem no que mostram); a frequência fica com o resto. */}
      <div className={`grid gap-3 ${ROW}`}>
        <Field label="How often">
          <IconSelect<Frequency> icon={Repeat} value={f.frequency} onChange={v => set("frequency", v)} options={FREQUENCIES} />
        </Field>
        <Field label="Time each time">
          <DurationInput icon={Timer} value={f.estHours} onChange={v => set("estHours", v)} aria-label="Time each time" />
        </Field>
        <Field label="Process manual page">
          <LinkField value={f.procedureUrl} onChange={v => set("procedureUrl", v)} />
        </Field>
      </div>
      {/* O dia que a frequência pede, na largura do que mostra, na mesma linha do Cancel e do Save. */}
      <div className="flex flex-wrap items-end gap-3">
        {needsDay && (
          <Field label="Day of the week" className="w-36">
            <IconSelect icon={CalendarDays} value={String(f.weekday ?? 1)} onChange={v => set("weekday", Number(v))}
              options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))} />
          </Field>
        )}
        {f.frequency === "biweekly" && (
          <Field label="First week start date" className="w-36">
            <DateInput icon={CalendarRange} value={f.anchorDate} onChange={v => set("anchorDate", v)} />
          </Field>
        )}
        {f.frequency === "monthly" && (
          // O título explica o que acontece com fim de semana e mês curto.
          <Field label="Day of the month" className="w-32">
            <span className="block min-w-0" title="A day on a weekend moves to the Friday before; day 31 in a shorter month moves to its last day.">
              <NumberInput icon={Hash} value={f.monthDay ?? 1} min={1} max={31} onChange={v => set("monthDay", v)} aria-label="Day of the month" />
            </span>
          </Field>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={onDone}><X className="h-4 w-4" /> Cancel</Button>
          <Button disabled={!f.title.trim() || (f.frequency === "biweekly" && !f.anchorDate) || save.isPending} onClick={() => save.mutate(undefined)}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
          </Button>
        </div>
      </div>
    </div>
  )
}

// Frequência com o que sobra; duração e link com o que mostram.
const ROW = "sm:grid-cols-[minmax(0,1fr)_12rem_8rem]"

// O link mora num popover: o campo só diz se está preenchido ou vazio, e o
// endereço inteiro aparece ao clicar.
function LinkField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  return (
    <Popover open={open} onOpenChange={o => { setOpen(o); if (o) setDraft(value) }}>
      <PopoverTrigger className="flex h-8 w-full items-center gap-1.5 rounded-lg border border-input px-2.5 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30">
        <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" />
        {value
          ? <span className="text-emerald-600 dark:text-emerald-400">Filled</span>
          : <span className="text-muted-foreground">Empty</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-96 gap-2 p-3">
        <p className="text-xs font-medium">Process manual page</p>
        {/* Apagar o texto e dar Done limpa o link. */}
        <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); onChange(draft.trim()); setOpen(false) }}>
          <FieldInput icon={Link2} value={draft} onChange={setDraft} placeholder="https://..." autoFocus />
          <Button type="submit"><Check className="h-4 w-4" /> Done</Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
