import type { TeamBoard, TeamMember, TeamTask } from "@/services/team-planner.service"
import { dayCell, fmtShort, hours, taskDay, weekdayOf, weekdays, type Period } from "./plan"

// Dicas de balanceamento (Workload balance tips). Regra simples e explicável,
// não um modelo: o gestor tem de conseguir conferir cada dica.
//
// Três cenários:
//  - absence:  a pessoa está fora no dia e tem trabalho nele. Tarefa vai para o
//              colega mais folgado; rotina vira sugestão de quem cobre o dia.
//  - overload: a pessoa passa de 100% no dia. Sai primeiro a tarefa em To Do de
//              menor urgência e prazo mais folgado: para um colega que fique até
//              RECEIVER_MAX, ou, sem ninguém, para outro dia dela antes do prazo.
//  - routine:  as rotinas sozinhas a deixam acima da capacidade em ROUTINE_DAYS
//              dias ou mais do período. Sugere passar a rotina mais pesada para
//              quem tem menos rotina e aguenta os dias dela.
//
// As contas andam sobre uma cópia das horas: uma dica aceita já ocupa o
// colega, e a seguinte não conta com a mesma folga duas vezes.

/** Até quanto da capacidade quem recebe pode ficar (onde a barra deixa de ser verde). */
export const RECEIVER_MAX = 0.8
/** Dias de sobrecarga por rotina no período para sugerir mudar a rotina de dono. */
const ROUTINE_DAYS = 2

export interface Tip {
  id: string
  kind: "absence" | "overload" | "routine"
  day?: string
  title: string
  detail: string
  /** Quem pega o quê, uma linha por item (to vazio: ninguém tem espaço). */
  plan?: { to: string; what: string; note?: string }[]
}

const URGENCY_ORDER = { low: 0, medium: 1, high: 2 }
const pct = (used: number, cap: number) => (cap ? `${Math.round((used / cap) * 100)}%` : "out")
const first = (m?: TeamMember) => m?.name.split(" ")[0] ?? ""

export function balanceTips(b: TeamBoard, period: Period, now: string): Tip[] {
  const days = weekdays(period).filter(d => d >= now)
  const people = b.members
  const used = new Map<string, number>()
  const cap = new Map<string, number>()
  const key = (u: string, d: string) => `${u}|${d}`
  for (const m of people) for (const d of days) {
    const c = dayCell(b, m, d, now)
    used.set(key(m.userId, d), c.used)
    cap.set(key(m.userId, d), c.cap)
  }
  const u = (id: string, d: string) => used.get(key(id, d)) ?? 0
  const c = (id: string, d: string) => cap.get(key(id, d)) ?? 0
  const shift = (id: string, d: string, h: number) => used.set(key(id, d), u(id, d) + h)

  /** Quem recebe `h` horas no dia `d` ficando até RECEIVER_MAX: o mais folgado. */
  const receiver = (from: string, d: string, h: number) =>
    people
      .filter(m => m.userId !== from && c(m.userId, d) > 0 && u(m.userId, d) + h <= c(m.userId, d) * RECEIVER_MAX)
      .sort((x, y) => u(x.userId, d) / c(x.userId, d) - u(y.userId, d) / c(y.userId, d))[0]

  const tips: Tip[] = []
  const moved = new Set<string>()

  const reassign = (kind: Tip["kind"], t: TeamTask, m: TeamMember, d: string, r: TeamMember) => {
    const before = [u(m.userId, d), u(r.userId, d)]
    shift(m.userId, d, -t.estHours)
    shift(r.userId, d, t.estHours)
    moved.add(t.id)
    tips.push({
      id: `${kind}-${t.id}`, kind, day: d,
      title: `Give "${t.title}" (${hours(t.estHours)}) to ${first(r)}`,
      detail: `${first(m)} ${pct(before[0], c(m.userId, d))} to ${pct(u(m.userId, d), c(m.userId, d))} | ${first(r)} ${pct(before[1], c(r.userId, d))} to ${pct(u(r.userId, d), c(r.userId, d))} on ${fmtShort(d)}`,
    })
  }

  // 1. Ausência com trabalho: uma dica por ausência (férias de 4 dias é uma
  // dica só), com o total, a média por dia e quem pega o quê.
  // Tarefa da pessoa ausente vai inteira (mesmo começada: ela não está lá).
  // Rotina vai inteira para uma pessoa só, que tenha espaço em todos os dias
  // dela; sem ninguém assim, cada dia vai para quem tiver espaço nele.
  for (const m of people) for (const a of b.absences.filter(x => x.userId === m.userId)) {
    const span = days.filter(d => d >= a.startDate && d <= a.endDate)
    const plan: NonNullable<Tip["plan"]> = []
    const routineDays = new Map<string, { title: string; h: number; days: string[] }>()
    let total = 0
    const busy = new Set<string>()
    for (const d of span) {
      for (const t of b.tasks.filter(t => t.assigneeId === m.userId && t.status !== "done" && weekdayOf(taskDay(t, now)) === d && !moved.has(t.id))) {
        total += t.estHours
        busy.add(d)
        moved.add(t.id)
        const r = receiver(m.userId, d, t.estHours)
        if (r) shift(r.userId, d, t.estHours)
        plan.push({ to: r ? first(r) : "", what: t.title, note: hours(t.estHours) })
      }
      for (const { r } of dayCell(b, m, d, now).routines.filter(x => !x.o.done)) {
        total += r.estHours
        busy.add(d)
        const x = routineDays.get(r.id) ?? { title: r.title, h: r.estHours, days: [] }
        x.days.push(d)
        routineDays.set(r.id, x)
      }
    }
    if (!busy.size) continue
    for (const x of routineDays.values()) {
      const note = (n: number) => `${hours(x.h)}${n > 1 ? ` x ${n} days` : ""}`
      const whole = people
        .filter(p => p.userId !== m.userId && x.days.every(d => c(p.userId, d) > 0 && u(p.userId, d) + x.h <= c(p.userId, d) * RECEIVER_MAX))
        .sort((p, q) => x.days.reduce((s, d) => s + u(p.userId, d), 0) - x.days.reduce((s, d) => s + u(q.userId, d), 0))[0]
      if (whole) {
        x.days.forEach(d => shift(whole.userId, d, x.h))
        plan.push({ to: first(whole), what: x.title, note: note(x.days.length) })
        continue
      }
      const split = new Map<string, number>()
      for (const d of x.days) {
        const r = receiver(m.userId, d, x.h)
        if (r) shift(r.userId, d, x.h)
        const who = r ? first(r) : ""
        split.set(who, (split.get(who) ?? 0) + 1)
      }
      for (const [who, n] of split) plan.push({ to: who, what: x.title, note: note(n) })
    }
    const range = span[0] === span[span.length - 1] ? fmtShort(span[0]) : `${fmtShort(span[0])} to ${fmtShort(span[span.length - 1])}`
    tips.push({
      id: `absence-${a.id}`, kind: "absence", day: span[0],
      title: `${first(m)} is out ${range}: ${hours(total)} to reallocate`,
      detail: busy.size > 1 ? `${busy.size} days with work, about ${hours(total / busy.size)} a day.` : "",
      // Quem tem espaço primeiro, e por pessoa; o que ninguém absorve vai por último.
      plan: plan.sort((x, y) => (x.to ? 0 : 1) - (y.to ? 0 : 1) || x.to.localeCompare(y.to)),
    })
  }

  // 2. Sobrecarga no dia. Passar para um colega só o que ainda não começou (To Do);
  // o que já está com a pessoa (Doing, Blocked, Review) fica com ela, e a saída é
  // mudar o prazo para um dia dela com folga. Sem nenhuma das duas, a dica avisa
  // assim mesmo: dia acima de 100% nunca passa calado.
  for (const m of people) for (const d of days) {
    if (c(m.userId, d) === 0 || u(m.userId, d) <= c(m.userId, d)) continue
    const start = u(m.userId, d)
    const candidates = b.tasks
      .filter(t => t.assigneeId === m.userId && t.status !== "done" && weekdayOf(taskDay(t, now)) === d && !moved.has(t.id))
      .sort((x, y) => (x.status === "todo" ? 0 : 1) - (y.status === "todo" ? 0 : 1)
        || URGENCY_ORDER[x.urgency] - URGENCY_ORDER[y.urgency] || (y.dueDate ?? "9999").localeCompare(x.dueDate ?? "9999"))
    for (const t of candidates) {
      if (u(m.userId, d) <= c(m.userId, d)) break
      const r = t.status === "todo" && receiver(m.userId, d, t.estHours)
      if (r) { reassign("overload", t, m, d, r); continue }
      const later = days.find(d2 => d2 > d && c(m.userId, d2) > 0 && u(m.userId, d2) + t.estHours <= c(m.userId, d2))
      if (!later) continue
      const before = u(m.userId, d)
      shift(m.userId, d, -t.estHours)
      shift(m.userId, later, t.estHours)
      moved.add(t.id)
      const pushes = !t.dueDate || later > t.dueDate
      tips.push({
        id: `overload-${t.id}`, kind: "overload", day: d,
        title: `${pushes ? "Push the due date of" : "Do"} "${t.title}" (${hours(t.estHours)}) ${pushes ? "to" : "on"} ${fmtShort(later)}`,
        detail: `${first(m)} ${pct(before, c(m.userId, d))} to ${pct(u(m.userId, d), c(m.userId, d))} on ${fmtShort(d)}. ${t.status === "todo" ? "Nobody else has room that day." : "Already started, so it stays with " + first(m) + "."}`,
      })
    }
    if (u(m.userId, d) > c(m.userId, d)) tips.push({
      id: `overload-${m.userId}-${d}`, kind: "overload", day: d,
      title: `${first(m)} is still at ${pct(u(m.userId, d), c(m.userId, d))} on ${fmtShort(d)}`,
      detail: `${start !== u(m.userId, d) ? "Even after the moves above, nobody" : "Nobody"} on the team has room for this work in the period. Review priorities with ${first(m)}, or look at the next period.`,
    })
  }

  // 3. Rotina que pesa: as rotinas sozinhas passam da capacidade em vários dias.
  for (const m of people) {
    const heavy = days.filter(d => {
      const routineHours = dayCell(b, m, d, now).routines.reduce((s, x) => s + x.r.estHours, 0)
      return c(m.userId, d) > 0 && routineHours > c(m.userId, d)
    })
    if (heavy.length < ROUTINE_DAYS) continue
    const mine = b.routines.filter(r => r.userId === m.userId).sort((x, y) => y.estHours - x.estHours)
    for (const routine of mine) {
      const occ = b.occurrences.filter(o => o.routineId === routine.id && days.includes(o.date)).map(o => o.date)
      const routineLoad = (id: string) => b.routines.filter(r => r.userId === id).reduce((s, r) => s + r.estHours, 0)
      const to = people
        .filter(p => p.userId !== m.userId && occ.every(d => c(p.userId, d) > 0 && u(p.userId, d) + routine.estHours <= c(p.userId, d) * RECEIVER_MAX))
        .sort((x, y) => routineLoad(x.userId) - routineLoad(y.userId))[0]
      if (!to) continue
      tips.push({
        id: `routine-${routine.id}`, kind: "routine",
        title: `Hand "${routine.title}" over to ${first(to)}`,
        detail: `${first(m)}'s routines alone go over capacity on ${heavy.length} days (${heavy.map(fmtShort).join(", ")}). ${first(to)} has room on every day it runs.`,
      })
      break
    }
  }

  // Pelo dia; a dica de rotina (sem dia) vai por último.
  return tips.sort((x, y) => (x.day ?? "9999").localeCompare(y.day ?? "9999"))
}
