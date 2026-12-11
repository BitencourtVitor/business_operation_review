import { createElement } from "react"
import {
  Ban, BriefcaseMedical, CalendarOff, ChevronsDown, ChevronsUp, CircleCheck, CircleDashed, CirclePlay, Equal, Eye, FileText, PartyPopper, TreePalm,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type { AbsenceKind, Frequency, RoutineOccurrence, TaskStatus, TeamBoard, TeamMember, TeamRoutine, TeamTask, Urgency } from "@/services/team-planner.service"

// Nome inteiro, sem abreviar. "Premium Group" é a demanda do grupo, que não é de uma empresa só.
export const COMPANIES = ["Premium Group", "Premium Framing", "Premium Contractors", "Premium HVAC", "Fisher/Pleasant"]
export const COMPANY_OPTIONS = COMPANIES.map(c => ({ value: c, label: c }))

export const STATUSES: { key: TaskStatus; label: string; Icon: React.ElementType; tone: string }[] = [
  { key: "todo", label: "To Do", Icon: CircleDashed, tone: "text-muted-foreground" },
  { key: "doing", label: "Doing", Icon: CirclePlay, tone: "text-blue-500" },
  { key: "blocked", label: "Blocked", Icon: Ban, tone: "text-red-500" },
  { key: "review", label: "In Review", Icon: Eye, tone: "text-amber-500" },
  { key: "done", label: "Done", Icon: CircleCheck, tone: "text-emerald-500" },
]

// O ícone já vem com a cor do nível; a classe de quem usa (tamanho) é somada, e a cor vence.
const colored = (Icon: React.ElementType, color: string) =>
  function UrgencyIcon({ className }: { className?: string }) { return createElement(Icon, { className: cn(className, color) }) }

// Urgência: vermelho sobe, amarelo é o meio, verde desce.
export const URGENCIES: { value: Urgency; label: string; tone: string; Icon: React.ElementType }[] = [
  { value: "high", label: "High", tone: "text-red-600 dark:text-red-400", Icon: colored(ChevronsUp, "text-red-500") },
  { value: "medium", label: "Medium", tone: "text-amber-600 dark:text-amber-400", Icon: colored(Equal, "text-amber-500") },
  { value: "low", label: "Low", tone: "text-emerald-600 dark:text-emerald-400", Icon: colored(ChevronsDown, "text-emerald-500") },
]

// Status com o ícone na cor dele, para as listas de escolha.
export const STATUS_OPTIONS = STATUSES.map(s => ({ value: s.key, label: s.label, Icon: colored(s.Icon, s.tone) }))

export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: "daily", label: "Weekdays" },
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Every two weeks" },
  { value: "monthly", label: "Monthly" },
]

export const ABSENCE_KINDS: { value: AbsenceKind; label: string; Icon: React.ElementType }[] = [
  { value: "vacation", label: "Vacation", Icon: TreePalm },
  { value: "day_off", label: "Day off", Icon: CalendarOff },
  { value: "holiday", label: "Holiday", Icon: PartyPopper },
  { value: "sick_leave", label: "Sick leave", Icon: BriefcaseMedical },
  { value: "other_leave", label: "Other leave", Icon: FileText },
]

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]

/** Para onde o cartão anda a partir de cada status, em um clique (o mais comum por último). */
export const MOVES: Record<TaskStatus, { to: TaskStatus; label: string }[]> = {
  todo: [{ to: "doing", label: "Start" }],
  doing: [{ to: "blocked", label: "Block" }, { to: "review", label: "Review" }, { to: "done", label: "Finish" }],
  blocked: [{ to: "doing", label: "Resume" }],
  review: [{ to: "doing", label: "Rework" }, { to: "done", label: "Approve" }],
  done: [{ to: "todo", label: "Reopen" }],
}

export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
export const parse = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`)
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d) }
export const mondayOf = (d: Date) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x) }
export const today = () => iso(new Date())

const short = (s: string) => parse(s).toLocaleDateString("en-US", { month: "short", day: "numeric" })
export const fmtShort = short

// Grandeza de tempo do Team Planner. Escolher uma mostra o período dela que
// contém hoje; as setas andam um período para trás ou para frente.
export type Grain = "day" | "week" | "fortnight" | "month"
export const GRAINS: { value: Grain; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "fortnight", label: "Fortnight" },
  { value: "month", label: "Month" },
]
export type Period = { from: string; to: string }

const lastOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)
const isWeekend = (s: string) => [0, 6].includes(parse(s).getDay())

/** O período da grandeza que contém a data. Semana vai de segunda a domingo; quinzena é 1 a 15 ou 16 ao fim do mês. */
export function periodOf(grain: Grain, at: string): Period {
  const d = parse(at)
  switch (grain) {
    case "day": { const w = weekdayOf(at); return { from: w, to: w } }
    case "week": { const m = mondayOf(d); return { from: m, to: addDays(m, 6) } }
    case "fortnight": return d.getDate() <= 15
      ? { from: iso(new Date(d.getFullYear(), d.getMonth(), 1, 12)), to: iso(new Date(d.getFullYear(), d.getMonth(), 15, 12)) }
      : { from: iso(new Date(d.getFullYear(), d.getMonth(), 16, 12)), to: iso(lastOfMonth(d)) }
    case "month": return { from: iso(new Date(d.getFullYear(), d.getMonth(), 1, 12)), to: iso(lastOfMonth(d)) }
  }
}

/** O período vizinho (dir = -1 ou 1). O dia pula o fim de semana. */
export function shift(grain: Grain, p: Period, dir: 1 | -1): Period {
  if (grain === "day") {
    let d = addDays(p.from, dir)
    while (isWeekend(d)) d = addDays(d, dir)
    return periodOf("day", d)
  }
  return periodOf(grain, dir === 1 ? addDays(p.to, 1) : addDays(p.from, -1))
}

/** Rótulo do período, sem a grandeza (ela já está no seletor). A semana mostra só os dias úteis. */
export function periodLabel(grain: Grain, p: Period): string {
  if (grain === "day") return parse(p.from).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  if (grain === "month") return parse(p.from).toLocaleDateString("en-US", { month: "short", year: "numeric" })
  const end = grain === "week" ? addDays(p.from, 4) : p.to
  return parse(p.from).getMonth() === parse(end).getMonth() ? `${short(p.from)} to ${parse(end).getDate()}` : `${short(p.from)} to ${short(end)}`
}

export const contains = (p: Period, day: string) => day >= p.from && day <= p.to

/** O dia útil em que a data aparece no calendário: sábado e domingo vão para a sexta. */
export const weekdayOf = (s: string) => { const g = parse(s).getDay(); return g === 6 ? addDays(s, -1) : g === 0 ? addDays(s, -2) : s }

/** Duração legível: 1.5 vira "1h 30m"; 0.25 vira "15m". */
export const hours = (n: number) => {
  const t = Math.round(Math.abs(n) * 60), h = Math.floor(t / 60), m = t % 60
  return h && m ? `${h}h ${m}m` : m ? `${m}m` : `${h}h`
}

// Carga sem horas (Diego, 11/12): o que pesa é quanto a pessoa tem para fazer.
// Cada demanda aberta vale pela urgência; a ocorrência de rotina vale como baixa.
export const WEIGHT: Record<Urgency, number> = { high: 3, medium: 2, low: 1 }
export const ROUTINE_WEIGHT = 1
/** Acima da média da equipe: a partir daqui é "Busy" (âmbar) e "Heavy" (vermelho). */
export const BUSY = 1.1
export const HEAVY = 1.3

/** Onde a tarefa cai no calendário: concluída, no dia em que fechou; aberta,
 * no prazo (sem prazo, no dia em que foi atribuída); aberta e atrasada, em hoje. */
export function taskDay(t: TeamTask, now: string): string {
  if (t.status === "done") return (t.doneAt ?? t.assignedAt).slice(0, 10)
  const ref = t.dueDate ?? t.assignedAt.slice(0, 10)
  return ref < now ? now : ref
}

/** A ausência da pessoa naquele dia, se houver. */
export const absenceOn = (b: TeamBoard, userId: string, day: string) =>
  b.absences.find(a => a.userId === userId && day >= a.startDate && day <= a.endDate)

/**
 * Trabalho sem quem faça: a pessoa está ausente no dia e ele não foi feito.
 * Devolve o aviso para o título (tooltip), ou null.
 */
export function uncovered(b: TeamBoard, userId: string, day: string, done: boolean): string | null {
  if (done) return null
  const a = absenceOn(b, userId, day)
  if (!a) return null
  const who = b.members.find(m => m.userId === userId)?.name.split(" ")[0] ?? "This person"
  const kind = (ABSENCE_KINDS.find(k => k.value === a.kind)?.label ?? "Out").toLowerCase()
  return `${who} is out (${kind}) on this day. Reassign or cover this.`
}

/** Borda e fundo de alerta do que ficou descoberto. */
export const UNCOVERED = "border-amber-500/70 bg-amber-500/10"

/**
 * O dia de uma pessoa: rotinas e tarefas que caem nele, quantas estão abertas e
 * o peso delas. `shown` são as tarefas que aparecem (o filtro só esconde); a
 * carga conta todas, porque ela não muda com o filtro.
 */
export function dayCell(b: TeamBoard, m: TeamMember, day: string, now: string, shown: TeamTask[] = b.tasks) {
  const routines = b.occurrences
    .filter(o => o.date === day)
    .map(o => ({ o, r: b.routines.find(r => r.id === o.routineId) }))
    .filter((x): x is { o: RoutineOccurrence; r: TeamRoutine } => !!x.r && x.r.userId === m.userId)
  const onDay = (t: TeamTask) => t.assigneeId === m.userId && weekdayOf(taskDay(t, now)) === day
  const dayTasks = shown.filter(onDay)
  const openTasks = b.tasks.filter(t => onDay(t) && t.status !== "done")
  const openRoutines = routines.filter(x => !x.o.done).length
  const points = openRoutines * ROUTINE_WEIGHT + openTasks.reduce((s, t) => s + WEIGHT[t.urgency], 0)
  return { routines, dayTasks, open: openTasks.length + openRoutines, points, absence: absenceOn(b, m.userId, day) }
}

export type Level = "out" | "ok" | "busy" | "heavy"
export const LEVELS: Record<Level, { label: string; text: string; bar: string }> = {
  out: { label: "Out", text: "text-muted-foreground", bar: "bg-muted-foreground/40" },
  ok: { label: "OK", text: "text-emerald-600 dark:text-emerald-400", bar: "bg-emerald-500" },
  busy: { label: "Busy", text: "text-amber-600 dark:text-amber-400", bar: "bg-amber-500" },
  heavy: { label: "Heavy", text: "text-red-600 dark:text-red-400", bar: "bg-red-500" },
}

/**
 * A carga de cada pessoa no período: tarefas e rotinas abertas, atrasadas, e o
 * peso por dia em que ela está presente (quem tira dois dias de folga tem menos
 * dias para o mesmo trabalho). O nível compara esse peso com a média da equipe;
 * a barra, com o mais carregado.
 */
export function teamLoad(b: TeamBoard, now: string) {
  const days = weekdays({ from: b.from, to: b.to })
  const rows = b.members.map(m => {
    const cells = days.map(d => dayCell(b, m, d, now))
    const present = cells.filter(c => !c.absence).length
    const points = cells.reduce((s, c) => s + c.points, 0)
    return {
      userId: m.userId,
      tasks: cells.reduce((s, c) => s + c.dayTasks.filter(t => t.status !== "done").length, 0),
      routines: cells.reduce((s, c) => s + c.routines.filter(x => !x.o.done).length, 0),
      late: b.tasks.filter(t => t.assigneeId === m.userId && t.status !== "done" && (t.dueDate ?? "9999") < now).length,
      present,
      rate: present ? points / present : 0,
    }
  })
  const here = rows.filter(r => r.present)
  const avg = here.reduce((s, r) => s + r.rate, 0) / (here.length || 1)
  const max = Math.max(...here.map(r => r.rate), 0)
  return rows.map(r => ({
    ...r,
    width: max ? r.rate / max * 100 : 0,
    level: (!r.present ? "out" : avg && r.rate > avg * HEAVY ? "heavy" : avg && r.rate > avg * BUSY ? "busy" : "ok") as Level,
  }))
}
export type Load = ReturnType<typeof teamLoad>[number]

/** Os dias úteis do período. */
export function weekdays(p: Period): string[] {
  const out: string[] = []
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) if (![0, 6].includes(parse(d).getDay())) out.push(d)
  return out
}

/**
 * Concluído: fundo cinza e o conteúdo apagado (sem cor, mais fraco). O primeiro
 * filho é o check, que fica na cor primária: é ele que diz "feito". Nunca risco no texto.
 */
export const DONE = "bg-muted [&>*:not(:first-child)]:opacity-60 [&>*:not(:first-child)]:grayscale"
/** O cartão do Board não tem check: apaga inteiro. */
export const DONE_CARD = "bg-muted opacity-60 grayscale"

/**
 * De onde veio a tarefa, pelo created_by: quem criou para si mesmo ou quem
 * atribuiu. Do ponto de vista de quem olha ("Created by me", "Assigned by me").
 */
export function origin(b: TeamBoard, t: { createdBy: string; createdByName: string; assigneeId: string }): string {
  // Só o primeiro nome; sem o nome gravado, procura na equipe e em quem está olhando.
  const name = t.createdByName || b.members.find(m => m.userId === t.createdBy)?.name || (t.createdBy === b.me.userId ? b.me.name : "")
  const first = (n?: string) => n?.split(" ")[0] || "?"
  if (t.createdBy === b.me.userId) return t.assigneeId === b.me.userId ? "Created by me" : "Assigned by me"
  // Sem gênero: quem criou para si mesmo é "Self-assigned".
  if (t.createdBy === t.assigneeId) return "Self-assigned"
  return `Assigned by ${first(name)}`
}

/**
 * As empresas que a pessoa atende (definidas pelo gestor nas Preferences): só
 * elas aparecem no campo Company das rotinas e tarefas dela. Uma só: o campo vem
 * travado nela. Nenhuma definida: todas, para não travar quem ainda não foi configurado.
 */
export function companyField(b: TeamBoard, userId: string, chosen: string[]) {
  const mine = b.members.find(m => m.userId === userId)?.companies ?? []
  const options = mine.length ? COMPANY_OPTIONS.filter(o => mine.includes(o.value)) : COMPANY_OPTIONS
  const locked = options.length === 1
  const value = locked ? [options[0].value] : chosen.filter(c => options.some(o => o.value === c))
  return { options, locked, value }
}

export const canEdit = (b: TeamBoard, t: TeamTask) => b.me.role !== "member" || t.assigneeId === b.me.userId

