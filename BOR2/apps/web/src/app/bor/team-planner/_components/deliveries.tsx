"use client"

import { ArrowRight, CalendarClock, CircleCheck, Clock, TriangleAlert } from "lucide-react"
import type { TeamBoard, TeamTask } from "@/services/team-planner.service"
import { fmtShort, hours, origin } from "../_lib/plan"
import { EmptyView } from "./empty-view"

// Entregas do período: o que foi concluído, o que atrasou e quanto tempo levou
// (a pergunta do Diego que o quadro e a grade não respondem). Tudo sai das
// datas que a tarefa já grava: prazo, atribuída, iniciada e concluída.

const day = (iso: string) => iso.slice(0, 10)

/** Da abertura da tarefa até a conclusão. */
function leadTime(t: TeamTask): number {
  return new Date(t.doneAt!).getTime() - new Date(t.createdAt).getTime()
}

function fmtDuration(ms: number): string {
  const h = Math.max(0, ms) / 3_600_000
  return h < 24 ? hours(Math.round(h * 4) / 4 || 0.25) : `${Math.round(h / 24 * 10) / 10}d`
}

export function Deliveries({ b, tasks, from, to, now, onOpen }: {
  b: TeamBoard; tasks: TeamTask[]; from: string; to: string; now: string; onOpen: (t: TeamTask) => void
}) {
  const done = tasks
    .filter(t => t.status === "done" && t.doneAt && day(t.doneAt) >= from && day(t.doneAt) <= to)
    .sort((x, y) => y.doneAt!.localeCompare(x.doneAt!))
  const lateDone = done.filter(t => t.dueDate && day(t.doneAt!) > t.dueDate)
  const overdue = tasks.filter(t => t.status !== "done" && t.dueDate && t.dueDate < now)
  const avg = done.length ? done.reduce((s, t) => s + leadTime(t), 0) / done.length : 0

  const kpis = [
    { Icon: CircleCheck, label: "Delivered", value: String(done.length), tone: "text-emerald-600 dark:text-emerald-400" },
    { Icon: CalendarClock, label: "On time", value: done.length ? `${Math.round((done.length - lateDone.length) / done.length * 100)}%` : "-", tone: "" },
    { Icon: TriangleAlert, label: "Late now", value: String(overdue.length), tone: overdue.length ? "text-red-600 dark:text-red-400" : "" },
    { Icon: Clock, label: "Average time to finish", value: done.length ? fmtDuration(avg) : "-", tone: "" },
  ]

  const name = (t: TeamTask) => b.members.find(m => m.userId === t.assigneeId)?.name ?? ""
  const lateBy = (t: TeamTask) => Math.round((Date.parse(now) - Date.parse(t.dueDate!)) / 86_400_000)

  // A página não rola: os indicadores ficam fixos e cada tabela rola por dentro,
  // lado a lado (abaixo de xl, uma embaixo da outra, cada uma com metade da altura).
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Dois blocos de duas métricas, separadas por linha: quanto (entregue e atrasado)
          e como (no prazo e tempo médio). */}
      <div className="grid shrink-0 gap-3 sm:grid-cols-2">
        {[[kpis[0], kpis[2]], [kpis[1], kpis[3]]].map((pair, i) => (
          <div key={i} className="grid grid-cols-2 divide-x rounded-xl border bg-card">
            {pair.map(k => (
              <div key={k.label} className="p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><k.Icon className="h-3.5 w-3.5" /> {k.label}</p>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${k.tone}`}>{k.value}</p>
              </div>
            ))}
          </div>
        ))}
      </div>
      {/* items-start + max-h-full: cada bloco tem a altura do conteúdo e só rola quando passa do espaço. */}
      <div className="grid min-h-0 flex-1 grid-rows-2 items-start gap-3 xl:grid-cols-2 xl:grid-rows-1">
        <Table title="Late now" empty={{ icon: CircleCheck, title: "Nothing late", text: "Every open task is within its due date." }} icon={<TriangleAlert className="h-4 w-4 text-red-600 dark:text-red-400" />} items={overdue} onOpen={onOpen} b={b} cols={[
          { label: "Person", cell: name },
          { label: "Due", align: "text-center", cell: t => fmtShort(t.dueDate!) },
          { label: "Late by", cell: t => <span className="font-medium text-red-600 dark:text-red-400">{lateBy(t)}d</span>, align: "text-center" },
          { label: "Estimated", cell: t => hours(t.estHours), align: "text-center" },
        ]} />
        <Table title="Delivered in this period" empty={{ icon: Clock, title: "Nothing delivered yet", text: "Tasks marked as Done in this period show up here." }} icon={<CircleCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />} items={done} onOpen={onOpen} b={b} cols={[
          { label: "Person", cell: name },
          // Prazo e entrega em colunas próprias, centralizadas, sem linha entre as duas;
          // a seta fica na divisa (arrow: true na coluna do prazo).
          { label: "Due", align: "text-center", arrow: true, cell: t => t.dueDate ? fmtShort(t.dueDate) : "-" },
          { label: "Done", align: "text-center", cell: t => (
            <span className={lateDone.includes(t) ? "font-medium text-red-600 dark:text-red-400" : ""}>{fmtShort(day(t.doneAt!))}</span>
          ) },
          { label: "Took", cell: t => fmtDuration(leadTime(t)), align: "text-center" },
        ]} />
      </div>
    </div>
  )
}

type Col = { label: string; cell: (t: TeamTask) => React.ReactNode; align?: string; arrow?: boolean }

// Três fundos em degrau, nos dois temas: título do bloco (muted), títulos das
// colunas (meio caminho entre muted e card) e as linhas (card). A tarefa leva embaixo do título a empresa e de onde veio; as colunas ficam só
// com o que muda de uma tabela para a outra. Cada coluna de dado tem a largura
// do conteúdo (w-px + nowrap: nome inteiro, sem reticências) e a tarefa fica com
// o resto. Cabeçalho fixo; o corpo rola.
function Table({ b, title, icon, empty, items, cols, onOpen }: {
  b: TeamBoard; title: string; icon: React.ReactNode; empty: { icon: React.ElementType; title: string; text: string }; items: TeamTask[]; cols: Col[]; onOpen: (t: TeamTask) => void
}) {
  return (
    <section className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
      <h2 className="flex shrink-0 items-center gap-2 border-b bg-muted px-3 py-2.5 text-sm font-semibold">{icon}{title}</h2>
      {items.length === 0 ? <EmptyView compact icon={empty.icon} title={empty.title} text={empty.text} /> : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] text-left text-[11px] text-muted-foreground uppercase">
              <tr className="border-b">
                <th className="w-full border-r px-3 py-2 font-medium">Task</th>
                {cols.map(c => <th key={c.label} className={`w-px ${c.arrow ? "" : "border-r"} px-3 py-2 font-medium whitespace-nowrap last:border-r-0 ${c.align ?? ""}`}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {items.map(t => (
                <tr key={t.id} onClick={() => onOpen(t)} className="cursor-pointer border-b transition-colors last:border-b-0 hover:bg-muted/50">
                  <td className="min-w-48 border-r px-3 py-1.5">
                    <p className="leading-snug font-medium break-words">{t.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{[t.companies.join(", "), origin(b, t)].filter(Boolean).join(" | ")}</p>
                  </td>
                  {cols.map(c => (
                    <td key={c.label} className={`relative ${c.arrow ? "" : "border-r"} px-3 py-1.5 whitespace-nowrap tabular-nums last:border-r-0 ${c.align ?? ""}`}>
                      {c.cell(t)}
                      {c.arrow && (
                        <span className="absolute top-1/2 right-0 flex translate-x-1/2 -translate-y-1/2 text-muted-foreground">
                          <ArrowRight className="h-3 w-3" aria-hidden />
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
