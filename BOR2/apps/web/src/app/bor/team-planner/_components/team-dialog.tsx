"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  Award, Building2, CalendarMinus, Eye, CalendarPlus, Loader2, Plus, Save, Settings2, Timer, Trash2, User, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { DateInput, Field, IconMultiSelect, IconSelect, NumberInput } from "@/components/common/form-fields"
import { teamPlannerService, type AbsenceKind, type TeamBoard, type TeamMember, type TeamRole } from "@/services/team-planner.service"
import { ABSENCE_KINDS, COMPANY_OPTIONS, contains, fmtShort, hours as fmtHours, periodLabel, periodOf, shift, today, type Grain, type Period } from "../_lib/plan"
import { PeriodNav } from "./period-nav"
import { Panel } from "./panel"
import { Routines } from "./routines"
import { useTeamMutation } from "../_lib/use-team-mutation"

// O ícone e o rótulo de cada papel; o de manager segue o selo do header (Award).
const ROLE: Record<TeamRole, { label: string; Icon: React.ElementType; tone: string }> = {
  manager: { label: "Manager", Icon: Award, tone: "text-primary" },
  lead: { label: "Sees the team", Icon: User, tone: "text-muted-foreground" },
  member: { label: "Own work", Icon: User, tone: "text-muted-foreground" },
}

// O gestor vê três blocos: horas por semana, ausências e rotinas. Quem não é
// gestor vê só as rotinas, porque cadastra as próprias. Quem é da equipe e o
// que pode ver é do Settings (permissão Team Planner).
export function TeamDialog({ b, onClose }: { b: TeamBoard; onClose: () => void }) {
  const manager = b.me.role === "manager"
  const [open, setOpen] = useState({ hours: manager, absences: false, routines: !manager })
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-muted-foreground" /> Team Planner Preferences</DialogTitle>
        </DialogHeader>
        <div className="-mx-1 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-1">
          {manager && (
            <>
              <People b={b} open={open.hours} setOpen={v => setOpen(p => ({ ...p, hours: v }))} />
              <Absences b={b} open={open.absences} setOpen={v => setOpen(p => ({ ...p, absences: v }))} />
            </>
          )}
          <Routines b={b} open={open.routines} setOpen={v => setOpen(p => ({ ...p, routines: v }))} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

const ACCESS: { value: "read" | "write"; label: string }[] = [
  { value: "read", label: "Own work" },
  { value: "write", label: "Sees the team" },
]

// Pessoas da equipe e as horas de cada uma. Pôr ou tirar alguém grava a
// permissão Team Planner, a mesma do Manage Access do Settings.
function People({ b, open, setOpen }: { b: TeamBoard; open: boolean; setOpen: (v: boolean) => void }) {
  const [adding, setAdding] = useState(false)
  const { data: people = [] } = useQuery({ queryKey: ["team-planner", "people"], queryFn: teamPlannerService.people, enabled: adding })
  const candidates = people.filter(p => !b.members.some(m => m.userId === p.userId))
  const [who, setWho] = useState("")
  const [level, setLevel] = useState<"read" | "write">("read")
  const [companies, setCompanies] = useState<string[]>([])
  const close = () => { setAdding(false); setWho(""); setLevel("read"); setCompanies([]) }
  const add = useTeamMutation(async () => {
    await teamPlannerService.setAccess(who, level)
    await teamPlannerService.setMember(who, 40, companies)
  }, close)
  return (
    <Panel
      title="People" open={open} onToggle={() => setOpen(!open)}
      hint="Who is on the team, what they see, the companies they serve and their hours per week."
      summary={`${b.members.length} people | ${fmtHours(b.members.reduce((s, m) => s + m.weeklyHours, 0))} a week`}
      actions={<Button disabled={adding} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add person</Button>}
      top={adding && (
        <div className="grid gap-3 rounded-md border border-primary/40 bg-background p-3">
          <div className="grid gap-3 sm:grid-cols-[4fr_4fr_3fr]">
            <Field label="Person">
              <IconSelect icon={User} value={who} onChange={setWho}
                options={candidates.map(p => ({ value: p.userId, label: p.name }))} empty="No BOR user left to add. Create the user in Settings > Users first." />
            </Field>
            <Field label="Companies">
              <IconMultiSelect icon={Building2} value={companies} onChange={setCompanies} options={COMPANY_OPTIONS} />
            </Field>
            <Field label="Sees">
              <IconSelect icon={Eye} value={level} onChange={v => setLevel(v)} options={ACCESS} />
            </Field>
          </div>
          <div className="flex items-center gap-2">
            <p className="mr-auto text-[11px] text-muted-foreground">This also gives the Team Planner permission in Settings, under Manage Access.</p>
            <Button variant="outline" onClick={close}><X className="h-4 w-4" /> Cancel</Button>
            <Button disabled={!who || add.isPending} onClick={() => add.mutate(undefined)}>
              {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
            </Button>
          </div>
        </div>
      )}
    >
      {b.members.map(m => <MemberRow key={m.userId} m={m} />)}
      {b.members.length === 0 && <p className="rounded-md border border-dashed py-4 text-center text-xs text-muted-foreground">Nobody on the team yet.</p>}
    </Panel>
  )
}

function MemberRow({ m }: { m: TeamMember }) {
  const [hours, setHours] = useState(m.weeklyHours)
  const [companies, setCompanies] = useState(m.companies ?? [])
  // O que a pessoa vê (Own work ou Sees the team) é a mesma permissão do Manage Access.
  const [level, setLevel] = useState<"read" | "write">(m.role === "lead" ? "write" : "read")
  const levelChanged = level !== (m.role === "lead" ? "write" : "read")
  const changed = levelChanged || hours !== m.weeklyHours || companies.join() !== (m.companies ?? []).join()
  const save = useTeamMutation(async () => {
    if (levelChanged) await teamPlannerService.setAccess(m.userId, level)
    await teamPlannerService.setMember(m.userId, hours, companies)
  })
  const remove = useTeamMutation(() => teamPlannerService.setAccess(m.userId, ""))
  const role = ROLE[m.role]
  return (
    // Duas linhas: o nome com salvar e remover; embaixo, os três campos com a largura toda.
    <div className="grid gap-2 rounded-md border bg-background p-3">
      <div className="flex items-center gap-2">
        <role.Icon className={`h-4 w-4 shrink-0 ${role.tone}`} aria-label={role.label} />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{m.name}</p>
        <Button size="icon" variant="outline" aria-label="Save" disabled={!changed || save.isPending} onClick={() => save.mutate(undefined)}>
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        </Button>
        <Button size="icon" variant="outline" aria-label={`Remove ${m.name} from the team`} disabled={remove.isPending}
          title="Takes away the Team Planner permission"
          className="hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
          onClick={() => remove.mutate(undefined)}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-[4fr_5fr_3fr]">
        <Field label="Sees"><IconSelect icon={Eye} value={level} onChange={v => setLevel(v)} options={ACCESS} /></Field>
        <Field label="Companies"><IconMultiSelect icon={Building2} value={companies} onChange={setCompanies} options={COMPANY_OPTIONS} /></Field>
        <Field label="Hours per week"><NumberInput icon={Timer} value={hours} step={0.5} max={80} onChange={setHours} aria-label={`Hours per week for ${m.name}`} /></Field>
      </div>
    </div>
  )
}

// Ausências. Fechado, o bloco só oferece o Add absence; o formulário abre sem
// expandir a lista e some ao salvar. Expandido, mostra as ausências do período,
// com o mesmo seletor da página (abre no mês atual).
function Absences({ b, open, setOpen }: { b: TeamBoard; open: boolean; setOpen: (v: boolean) => void }) {
  const now = today()
  const [grain, setGrain] = useState<Grain>("month")
  const [period, setPeriod] = useState<Period>(() => periodOf("month", now))
  const [adding, setAdding] = useState(false)
  const { data: list = [] } = useQuery({
    queryKey: ["team-planner", "absences", period.from, period.to],
    queryFn: () => teamPlannerService.absences(period.from, period.to),
  })
  // Gestor não entra em ausência: ele não tem carga no planner.
  const people = b.members.filter(m => m.role !== "manager")
  const blank = { userId: people[0]?.userId ?? "", startDate: null as string | null, endDate: null as string | null, kind: "vacation" as AbsenceKind, note: "" }
  const [f, setF] = useState(blank)
  const close = () => { setAdding(false); setF(blank) }
  const add = useTeamMutation(() => teamPlannerService.addAbsence({ ...f, startDate: f.startDate!, endDate: f.endDate ?? f.startDate! }), close)
  const remove = useTeamMutation((id: string) => teamPlannerService.deleteAbsence(id))
  const name = (id: string) => b.members.find(m => m.userId === id)?.name ?? ""
  const label = periodLabel(grain, period)

  return (
    <Panel
      title="Absences" open={open} onToggle={() => setOpen(!open)}
      hint="1 day off = 1/5 of the week"
      summary={`${list.length} in ${label}`}
      actions={(
        <div className="flex items-center gap-2">
          {open && (
            <PeriodNav
              grain={grain} label={label} isCurrent={contains(period, now)}
              onGrain={g => { setGrain(g); setPeriod(periodOf(g, now)) }}
              onShift={dir => setPeriod(p => shift(grain, p, dir))}
              onCurrent={() => setPeriod(periodOf(grain, now))}
            />
          )}
          <Button disabled={adding} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add absence</Button>
        </div>
      )}
      top={adding && (
        <div className="grid gap-3 rounded-md border border-primary/40 bg-background p-3">
          <div className="grid gap-3 sm:grid-cols-[7fr_3fr]">
            <Field label="Who">
              <IconSelect icon={User} value={f.userId} onChange={v => setF(p => ({ ...p, userId: v }))}
                options={people.map(m => ({ value: m.userId, label: m.name }))} empty="No one on the team yet. Add people above first." />
            </Field>
            <Field label="Type">
              <IconSelect<AbsenceKind> icon={ABSENCE_KINDS.find(k => k.value === f.kind)!.Icon} value={f.kind}
                onChange={v => setF(p => ({ ...p, kind: v }))} options={ABSENCE_KINDS} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From"><DateInput icon={CalendarMinus} value={f.startDate} onChange={v => setF(p => ({ ...p, startDate: v }))} /></Field>
            <Field label="To"><DateInput icon={CalendarPlus} value={f.endDate} onChange={v => setF(p => ({ ...p, endDate: v }))} /></Field>
          </div>
          <Field label="Note"><Textarea value={f.note} onChange={e => setF(p => ({ ...p, note: e.target.value }))} rows={2} placeholder="Optional details, e.g. approved by Diego on Dec 2" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}><X className="h-4 w-4" /> Cancel</Button>
            <Button disabled={!f.userId || !f.startDate || add.isPending} onClick={() => add.mutate(undefined)}>
              {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
            </Button>
          </div>
        </div>
      )}
    >
      {list.map(a => {
        const kind = ABSENCE_KINDS.find(k => k.value === a.kind) ?? ABSENCE_KINDS[1]
        return (
        <div key={a.id} className="flex items-center gap-3 rounded-md border bg-background px-3 py-2">
          <kind.Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-label={kind.label} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{name(a.userId)}</p>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
              <span className="font-medium text-foreground/80">{kind.label}</span>
              <span className="h-3 w-px bg-border" aria-hidden />
              {fmtShort(a.startDate)}{a.endDate !== a.startDate && ` to ${fmtShort(a.endDate)}`}
              {a.note && <><span className="h-3 w-px bg-border" aria-hidden />{a.note}</>}
            </p>
          </div>
          <Button size="icon" variant="outline" aria-label={`Remove absence of ${name(a.userId)}`} disabled={remove.isPending}
            className="hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
            onClick={() => remove.mutate(a.id)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        )
      })}
      {list.length === 0 && <p className="rounded-md border border-dashed py-4 text-center text-xs text-muted-foreground">No absences in {label}.</p>}
    </Panel>
  )
}
