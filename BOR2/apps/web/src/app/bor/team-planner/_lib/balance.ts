import type { TeamBoard, TeamMember, TeamTask } from "@/services/team-planner.service"
import { absenceOn, BUSY, dayCell, fmtShort, HEAVY, ROUTINE_WEIGHT, URGENCIES, WEIGHT, weekdays, type Period } from "./plan"

// Dicas de balanceamento. Regra simples e explicável, não um modelo: o gestor
// tem de conseguir conferir cada dica. Sem horas: a carga é o peso das demandas
// abertas (urgência; rotina vale como baixa) por dia em que a pessoa está presente,
// do dia de hoje ao fim do período.
//
//  - absence:  a pessoa está fora e tem trabalho nesses dias. Cada tarefa vai
//              para o colega mais leve; a rotina vai inteira para um colega
//              presente em todos os dias dela (sem ninguém, dia a dia).
//  - overload: a pessoa passa de HEAVY vezes a média da equipe. Sai a tarefa em
//              To Do de menor urgência para o colega mais leve, desde que ele
//              fique até BUSY vezes a média. Sem ninguém, a dica avisa assim mesmo.
//
// As contas andam sobre uma cópia da carga: uma dica já ocupa o colega, e a
// seguinte não conta com a mesma folga duas vezes.

export interface Tip {
  id: string
  kind: "absence" | "overload"
  day?: string
  title: string
  detail: string
  /** Quem pega o quê, uma linha por item (to vazio: ninguém disponível). */
  plan?: { to: string; what: string; note?: string }[]
}

const URGENCY_ORDER = { low: 0, medium: 1, high: 2 }
const first = (m?: TeamMember) => m?.name.split(" ")[0] ?? ""
const urgencyLabel = (t: TeamTask) => URGENCIES.find(u => u.value === t.urgency)?.label ?? ""

export function balanceTips(b: TeamBoard, period: Period, now: string): Tip[] {
  const days = weekdays(period).filter(d => d >= now)
  const people = b.members
  if (people.length < 2 || !days.length) return []
  const pts = new Map<string, number>()
  const present = new Map<string, number>()
  for (const m of people) {
    pts.set(m.userId, days.reduce((s, d) => s + dayCell(b, m, d, now).points, 0))
    present.set(m.userId, days.filter(d => !absenceOn(b, m.userId, d)).length)
  }
  const rate = (id: string) => (present.get(id) ? pts.get(id)! / present.get(id)! : Infinity)
  const add = (id: string, w: number) => pts.set(id, pts.get(id)! + w)
  /** O colega mais leve, presente em todos os `on` dias. */
  const lightest = (from: string, on: string[]) => people
    .filter(m => m.userId !== from && present.get(m.userId) && on.every(d => !absenceOn(b, m.userId, d)))
    .sort((x, y) => rate(x.userId) - rate(y.userId))[0]

  const tips: Tip[] = []
  const moved = new Set<string>()

  // 1. Ausência com trabalho: uma dica por ausência, com quem pega o quê.
  for (const m of people) for (const a of b.absences.filter(x => x.userId === m.userId)) {
    const span = days.filter(d => d >= a.startDate && d <= a.endDate)
    const plan: NonNullable<Tip["plan"]> = []
    const routineDays = new Map<string, { title: string; days: string[] }>()
    let items = 0
    for (const d of span) {
      const cell = dayCell(b, m, d, now)
      for (const t of cell.dayTasks.filter(t => t.status !== "done" && !moved.has(t.id))) {
        items++
        moved.add(t.id)
        const r = lightest(m.userId, [d])
        add(m.userId, -WEIGHT[t.urgency])
        if (r) add(r.userId, WEIGHT[t.urgency])
        plan.push({ to: first(r), what: t.title, note: urgencyLabel(t) })
      }
      for (const { r } of cell.routines.filter(x => !x.o.done)) {
        items++
        const x = routineDays.get(r.id) ?? { title: r.title, days: [] }
        x.days.push(d)
        routineDays.set(r.id, x)
      }
    }
    if (!items) continue
    for (const x of routineDays.values()) {
      const note = (n: number) => `Routine${n > 1 ? ` x ${n} days` : ""}`
      add(m.userId, -x.days.length * ROUTINE_WEIGHT)
      const whole = lightest(m.userId, x.days)
      if (whole) {
        add(whole.userId, x.days.length * ROUTINE_WEIGHT)
        plan.push({ to: first(whole), what: x.title, note: note(x.days.length) })
        continue
      }
      const split = new Map<string, number>()
      for (const d of x.days) {
        const r = lightest(m.userId, [d])
        if (r) add(r.userId, ROUTINE_WEIGHT)
        split.set(first(r), (split.get(first(r)) ?? 0) + 1)
      }
      for (const [who, n] of split) plan.push({ to: who, what: x.title, note: note(n) })
    }
    const range = span[0] === span[span.length - 1] ? fmtShort(span[0]) : `${fmtShort(span[0])} to ${fmtShort(span[span.length - 1])}`
    tips.push({
      id: `absence-${a.id}`, kind: "absence", day: span[0],
      title: `${first(m)} is out ${range}: ${items} ${items === 1 ? "item" : "items"} to reallocate`,
      detail: "",
      // Quem pega primeiro, agrupado por pessoa; o que ninguém pega vai por último.
      plan: plan.sort((x, y) => (x.to ? 0 : 1) - (y.to ? 0 : 1) || x.to.localeCompare(y.to)),
    })
  }

  // 2. Muito acima da média. Só passa para um colega o que ainda não começou (To Do).
  const here = people.filter(m => present.get(m.userId))
  const avg = here.reduce((s, m) => s + rate(m.userId), 0) / (here.length || 1)
  if (!avg) return tips
  for (const m of here) {
    if (rate(m.userId) <= avg * HEAVY) continue
    const candidates = days.flatMap(d => dayCell(b, m, d, now).dayTasks.map(t => ({ t, d })))
      .filter(({ t }) => t.status === "todo" && !moved.has(t.id))
      .sort((x, y) => URGENCY_ORDER[x.t.urgency] - URGENCY_ORDER[y.t.urgency] || (y.t.dueDate ?? "9999").localeCompare(x.t.dueDate ?? "9999"))
    for (const { t, d } of candidates) {
      if (rate(m.userId) <= avg * HEAVY) break
      const r = lightest(m.userId, [d])
      if (!r || (pts.get(r.userId)! + WEIGHT[t.urgency]) / present.get(r.userId)! > avg * BUSY) continue
      add(m.userId, -WEIGHT[t.urgency])
      add(r.userId, WEIGHT[t.urgency])
      moved.add(t.id)
      tips.push({
        id: `overload-${t.id}`, kind: "overload", day: d,
        title: `Give "${t.title}" to ${first(r)}`,
        detail: `${first(m)} has the heaviest load in the period and has not started it (${urgencyLabel(t).toLowerCase()} urgency). ${first(r)} has the lightest.`,
      })
    }
    if (rate(m.userId) > avg * HEAVY) tips.push({
      id: `overload-${m.userId}`, kind: "overload",
      title: `${first(m)} is still well above the team average`,
      detail: "Nobody else can take more of the work that has not started. Review priorities or due dates with them.",
    })
  }

  return tips.sort((x, y) => (x.day ?? "9999").localeCompare(y.day ?? "9999"))
}
