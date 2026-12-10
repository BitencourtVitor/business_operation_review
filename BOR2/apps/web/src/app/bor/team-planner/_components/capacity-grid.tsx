"use client"

import { useEffect, useRef, useState } from "react"
import { AlignLeft, Ban, Building2, CalendarClock, ChevronDown, Link2, MessageSquareText, Repeat, TriangleAlert, UserPlus } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { teamPlannerService, type RoutineOccurrence, type TaskStatus, type TeamBoard, type TeamMember, type TeamRoutine, type TeamTask } from "@/services/team-planner.service"
import {
  ABSENCE_KINDS, addDays, canEdit, dayCell, origin, DONE, fmtShort, hours, occupancyText, occupancyTone, parse, STATUSES, uncovered, UNCOVERED, URGENCIES,
  type Period,
} from "../_lib/plan"
import { useDragScroll } from "@/hooks/use-drag-scroll"
import { useTeamMutation } from "../_lib/use-team-mutation"
import { describe } from "./routines"
import { Slide } from "./panel"

const DAY_W = "w-52 min-w-52"
const NAME_W = "w-40 min-w-40 max-w-40"

// A grade de capacidade: uma linha por pessoa, uma coluna por dia útil. Não diz
// a que horas cada coisa é feita; diz quantas horas de demanda cada pessoa tem
// em cada dia, contra o que ela tem (um quinto das horas da semana). O cabeçalho
// e a coluna dos nomes ficam fixos; a grade rola para os lados e para baixo.
export function CapacityGrid({ b, period, now, tasks, person, onPerson, onOpen, onStatus, onOccurrence }: {
  b: TeamBoard; period: Period; now: string; tasks: TeamTask[]; person: string; onPerson?: (userId: string) => void; onOpen: (t: TeamTask) => void
  onStatus: (t: TeamTask, to: TaskStatus) => void; onOccurrence: (routineId: string, date: string) => void
}) {
  // Abre com o dia de hoje à vista (logo depois da coluna dos nomes).
  const todayRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const th = todayRef.current
    const box = th?.closest("[data-grid-scroll]")
    // Hoje encostado na coluna dos nomes (ou na borda, quando ela não existe).
    const names = box?.querySelector("thead th[data-names]")
    if (th && box) box.scrollLeft += th.getBoundingClientRect().left - (names ?? box).getBoundingClientRect()[names ? "right" : "left"]
  }, [period.from, period.to])

  // Altura de cada dia (só na visão do funcionário), para as quinas de baixo.
  const cols = useRef<(HTMLElement | null)[]>([])
  const [heights, setHeights] = useState<number[]>([])
  useEffect(() => {
    const els = cols.current.filter((e): e is HTMLElement => !!e)
    if (!els.length) return
    const ro = new ResizeObserver(() => setHeights(cols.current.map(e => e?.offsetHeight ?? 0)))
    els.forEach(e => ro.observe(e))
    return () => ro.disconnect()
  }, [period.from, period.to, b])

  const [open, setOpen] = useState<Set<string>>(new Set())
  // Filtrar por uma pessoa já abre a linha dela inteira (o Show all); tirar o filtro recolhe.
  const [filtered, setFiltered] = useState(person)
  if (person !== filtered) { setFiltered(person); setOpen(new Set(person ? [person] : [])) }
  const flip = (id: string) => setOpen(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const drag = useDragScroll<HTMLDivElement>()
  const toggle = useTeamMutation((a: { id: string; date: string; done: boolean }) => teamPlannerService.setDone(a.id, a.date, a.done))

  const days: string[] = []
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) {
    const g = parse(d).getDay()
    if (g !== 0 && g !== 6) days.push(d)
  }
  const people = b.me.role === "member"
    ? b.members.filter(m => m.userId === b.me.userId)
    : b.members.filter(m => !person || m.userId === person)

  const cellOf = (m: TeamMember, day: string) => dayCell(b, m, day, now, tasks)

  // Quantos itens um dia mostra antes de recolher: a média dos dias com algo,
  // arredondada para cima (mínimo 2). Só o dia que passa da média pede expandir.
  const counts = people.flatMap(m => days.map(d => { const c = cellOf(m, d); return c.dayTasks.length + c.routines.length })).filter(n => n > 0)
  const limit = Math.max(2, Math.ceil(counts.reduce((s, n) => s + n, 0) / (counts.length || 1)))

  // Moldura (cabeçalho, coluna dos nomes e rodapé) num fundo; o miolo em outro.
  // Toda célula tem linha à direita e embaixo; a última coluna não, que a borda
  // do quadro já fecha. O rodapé desenha a linha de cima com sombra, para não
  // dobrar com a linha de baixo da última pessoa.
  const FRAME = "bg-muted"
  // O funcionário só vê a si mesmo: sem a coluna de nomes (a carga dele já está
  // no My Capacity) e com tudo aberto, já que é uma linha só.
  const solo = b.me.role === "member"
  const LINE = "border-r border-b last:border-r-0"

  // O funcionário: os dias grudados, cada um com a altura do que tem nele (numa
  // tabela, a linha força todos à altura do mais cheio). As quinas de baixo só
  // arredondam onde o dia fica mais alto que o vizinho, ou na ponta.
  if (solo) {
    const m = people[0]
    const tall = (i: number, j: number) => j < 0 || j >= days.length || (heights[j] ?? 0) < (heights[i] ?? 0) - 1
    // O conjunto não rola na vertical (é transparente, só ocupa o espaço): quem
    // passa da altura rola dentro do próprio dia. A cópia do hover é fixa na página,
    // então a rolagem do dia não a corta.
    return (
      <div {...drag} data-grid-scroll className="flex min-h-0 flex-1 cursor-grab items-start overflow-x-auto overflow-y-hidden select-none">
        {m && days.map((d, i) => {
          const c = cellOf(m, d)
          const corners = `${i === 0 ? "rounded-tl-xl" : "-ml-px"} ${i === days.length - 1 ? "rounded-tr-xl" : ""} ${tall(i, i - 1) ? "rounded-bl-xl" : ""} ${tall(i, i + 1) ? "rounded-br-xl" : ""}`
          return (
            <section key={d} ref={el => { cols.current[i] = el }} className={`flex max-h-full min-w-52 flex-1 flex-col border bg-card ${corners}`}>
              <header ref={d === now ? todayRef : undefined} className={`shrink-0 border-b ${FRAME} px-3 py-2 ${i === 0 ? "rounded-tl-xl" : ""} ${i === days.length - 1 ? "rounded-tr-xl" : ""} ${d === now ? "text-primary" : ""}`}>
                <span className="block text-[11px] font-semibold tracking-wider uppercase">{parse(d).toLocaleDateString("en-US", { weekday: "short" })}</span>
                <span className="block text-sm font-semibold tabular-nums">{parse(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
              </header>
              <div className="min-h-0 overflow-y-auto">
                <Cell asDiv b={b} day={d} now={now} cell={c} limit={limit} expanded line=""
                  toggle={(id, done) => toggle.mutate({ id, date: d, done })} onOpen={onOpen} onStatus={onStatus} onOccurrence={onOccurrence} />
              </div>
            </section>
          )
        })}
      </div>
    )
  }

  // Visão da equipe: o quadro ocupa a altura toda, mesmo com pouca demanda, e rola
  // por dentro quando passa. (Só a visão do funcionário, acima, segue o conteúdo.)
  return (
    <div {...drag} data-grid-scroll className="min-h-0 flex-1 cursor-grab overflow-auto rounded-xl border bg-card select-none">
      <table className="h-full w-full table-fixed border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            {!solo && <th data-names className={`sticky top-0 left-0 z-30 ${NAME_W} ${LINE} ${FRAME} px-3 py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase`}>
              {people.length} {people.length === 1 ? "person" : "people"}
            </th>}
            {days.map(d => (
              <th key={d} ref={d === now ? (todayRef as React.RefObject<HTMLTableCellElement>) : undefined} className={`sticky top-0 z-20 ${DAY_W} ${LINE} ${FRAME} px-3 py-2 ${d === now ? "text-primary" : ""}`}>
                <span className="block text-[11px] font-semibold tracking-wider uppercase">{parse(d).toLocaleDateString("en-US", { weekday: "short" })}</span>
                <span className="block text-sm font-semibold tabular-nums">{parse(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map(m => {
            const cells = days.map(d => ({ d, ...cellOf(m, d) }))
            const used = cells.reduce((s, c) => s + c.used, 0), cap = cells.reduce((s, c) => s + c.cap, 0)
            const pct = cap ? Math.round(used / cap * 100) : used ? 999 : 0
            const tall = cells.some(c => c.dayTasks.length + c.routines.length > limit)
            const expanded = solo || open.has(m.userId)
            // Toda pessoa leva linha embaixo: a linha de enchimento separa a última do rodapé.
            const line = LINE
            return (
              <tr key={m.userId}>
                {/* O nome no alto; no pé, o Show all da linha inteira (no lugar do "+N more" de cada dia). */}
                {!solo && (
                <th className={`sticky left-0 z-10 ${NAME_W} ${line} ${FRAME} relative px-3 py-2 align-top`}>
                  {/* Clicar no nome filtra só essa pessoa; de novo, tira o filtro (o mesmo do Filters). */}
                  <button type="button" disabled={!onPerson} onClick={() => onPerson?.(m.userId)}
                    title={onPerson ? (person ? "Show everyone" : `Show only ${m.name}`) : undefined}
                    className="block max-w-full truncate text-left text-sm font-semibold enabled:hover:text-primary">{m.name}</button>
                  {/* As horas usadas em destaque, a ocupação do lado oposto e o total embaixo. */}
                  <span className="mt-1 flex items-baseline justify-between gap-2 tabular-nums">
                    <span className="text-base font-semibold">{hours(used)}</span>
                    <span className={`text-xs font-semibold ${occupancyText(pct)}`}>{cap ? `${pct}%` : ""}</span>
                  </span>
                  <span className="block text-[11px] font-normal text-muted-foreground tabular-nums">of {hours(cap)}</span>
                  {tall && (
                    <button type="button" onClick={() => flip(m.userId)} aria-expanded={expanded}
                      className="absolute bottom-2 left-2 flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground">
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-300 ${expanded ? "rotate-180" : ""}`} />
                      {expanded ? "Show less" : "Show all"}
                    </button>
                  )}
                </th>
                )}
                {cells.map(c => (
                  <Cell key={c.d} b={b} day={c.d} now={now} cell={c} limit={limit} expanded={expanded} line={line}
                    toggle={(id, done) => toggle.mutate({ id, date: c.d, done })} onOpen={onOpen} onStatus={onStatus} onOccurrence={onOccurrence} />
                ))}
              </tr>
            )
          })}
          {/* Linha de enchimento: com pouca gente, a grade (coluna dos nomes e as
              linhas dos dias) desce até o rodapé em vez de parar no meio do quadro. */}
          <tr className="h-full" aria-hidden>
            <th className={`sticky left-0 z-10 ${NAME_W} border-r ${FRAME}`} />
            {days.map(d => <td key={d} className={`${DAY_W} border-r last:border-r-0 ${d === now ? "bg-primary/5" : ""}`} />)}
          </tr>
          {people.length > 1 && (
            // O total da equipe fica congelado no rodapé, como o cabeçalho no topo.
            <tr>
              <th className={`sticky bottom-0 left-0 z-30 ${NAME_W} border-r ${FRAME} px-3 py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase shadow-[0_-1px_0_var(--border)]`}>Team</th>
              {days.map(d => {
                const all = people.map(m => cellOf(m, d))
                const used = all.reduce((s, c) => s + c.used, 0), cap = all.reduce((s, c) => s + c.cap, 0)
                return (
                  <td key={d} className={`sticky bottom-0 z-20 ${DAY_W} border-r last:border-r-0 ${FRAME} px-3 py-2 text-[11px] tabular-nums shadow-[0_-1px_0_var(--border)]`}>
                    <span className="font-medium">{hours(used)}</span> <span className="text-muted-foreground">of {hours(cap)}</span>
                    {cap > 0 && <span className={`ml-1.5 font-medium ${occupancyText(Math.round(used / cap * 100))}`}>{Math.round(used / cap * 100)}%</span>}
                  </td>
                )
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

// Largura da cópia flutuante do item (w-72).
const FLOAT_W = 288

// Um dia de uma pessoa: as horas contra a capacidade em cima, o que ela tem
// para fazer embaixo. Ausência zera a capacidade; trabalho nela vira alerta.
function Cell({ b, day, now, cell, limit, expanded, line, asDiv, toggle, onOpen, onStatus, onOccurrence }: {
  b: TeamBoard; day: string; now: string; limit: number; expanded: boolean; line: string; asDiv?: boolean
  cell: { routines: { o: RoutineOccurrence; r: TeamRoutine }[]; dayTasks: TeamTask[]; used: number; cap: number; absence?: { kind: string } }
  toggle: (routineId: string, done: boolean) => void; onOpen: (t: TeamTask) => void; onStatus: (t: TeamTask, to: TaskStatus) => void
  onOccurrence: (routineId: string, date: string) => void
}) {
  const { routines, dayTasks, used, cap, absence } = cell
  const pct = cap ? Math.round(used / cap * 100) : 0
  const kind = absence && (ABSENCE_KINDS.find(k => k.value === absence.kind) ?? ABSENCE_KINDS[1])
  const gap = !!absence && used > 0
  const Tag = asDiv ? "div" : "td"
  return (
    <Tag className={`${asDiv ? "" : `${DAY_W} ${line} align-top`} px-2 py-2 ${day === now ? "bg-primary/5" : ""}`}>
      <div className={`grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-lg border bg-muted/40 p-1.5 ${gap ? UNCOVERED : ""}`}>
        {kind ? (
          <p className="flex items-center gap-1 px-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
            {gap ? <TriangleAlert className="h-3 w-3" /> : <kind.Icon className="h-3 w-3" />} {kind.label}
            {gap && <span className="ml-auto tabular-nums">{hours(used)} to cover</span>}
          </p>
        ) : (
          <div className="grid gap-1 px-0.5">
            <p className="flex justify-between text-[11px] tabular-nums">
              <span className="text-muted-foreground">{hours(used)} of {hours(cap)}</span>
              <span className={`font-medium ${occupancyText(pct)}`}>{pct}%</span>
            </p>
            <span className="h-1 overflow-hidden rounded-full bg-muted">
              <span className={`block h-full ${occupancyTone(pct)}`} style={{ width: `${Math.min(100, pct)}%` }} />
            </span>
          </div>
        )}

        {[...dayTasks.map(t => {
          const s = STATUSES.find(x => x.key === t.status)!
          const warn = uncovered(b, t.assigneeId, day, t.status === "done")
          const late = t.status !== "done" && (t.dueDate ?? "9999") < now
          const urgency = URGENCIES.find(u => u.value === t.urgency)
          return (
            <Item key={t.id} onClick={() => onOpen(t)} tone={late && !warn ? "border-red-500/50" : ""}
              // O check conclui (e desmarcar volta para To Do); o status vai para a linha de baixo.
              lead={(
                <span onClick={e => e.stopPropagation()} className="mt-px flex">
                  <Checkbox checked={t.status === "done"} disabled={!canEdit(b, t)} aria-label={`Mark ${t.title} as done`}
                    onCheckedChange={v => onStatus(t, v ? "done" : "todo")} />
                </span>
              )}
              title={t.title} comments={t.hasComments} done={t.status === "done"} meta={[hours(t.estHours), late ? "Late" : ""]}
              marks={[
                { icon: <s.Icon className={`h-3 w-3 ${s.tone}`} aria-label={s.label} />, label: <span className={`font-medium ${s.tone}`}>{s.label}</span> },
                ...(urgency ? [{ icon: <urgency.Icon className="h-3 w-3" aria-label={`${urgency.label} urgency`} />, label: <span className={`font-medium ${urgency.tone}`}>{urgency.label}</span> }] : []),
              ]}
              details={[
                [TriangleAlert, warn],
                [Ban, t.status === "blocked" ? t.blockedReason : null],
                [CalendarClock, t.dueDate ? `Due ${fmtShort(t.dueDate)}` : null],
                [Building2, t.companies.join(", ")],
                [AlignLeft, t.notes],
                [UserPlus, origin(b, t)],
              ]}
            />
          )
        }), ...routines.map(({ o, r }) => {
          const own = b.me.role === "manager" || r.userId === b.me.userId
          const warn = uncovered(b, r.userId, day, o.done)
          return (
            <Item key={r.id} tone="" done={o.done} onClick={() => onOccurrence(r.id, day)}
              lead={(
                <span onClick={e => e.stopPropagation()} className="mt-px flex">
                  <Checkbox checked={o.done} disabled={!own} onCheckedChange={v => toggle(r.id, !!v)} />
                </span>
              )}
              title={r.title} comments={o.hasComments} meta={[hours(r.estHours), "Routine"]}
              details={[[TriangleAlert, warn], [Repeat, describe(r)], [Building2, r.companies.join(", ")]]}
              link={r.procedureUrl}
            />
          )
        })].map((node, i, all) => i === limit ? (
          // Recolhida, a célula mostra os primeiros `limit` itens (tarefas antes das rotinas);
          // o resto desliza para dentro ao expandir a linha, junto com o giro do chevron.
          // -mt/pt: fechado, o bloco não deixa o vão da grade sobrando.
          <div key="rest" className="-mt-1.5">
            <Slide open={expanded}>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 pt-1.5">{all.slice(limit)}</div>
            </Slide>
          </div>
        ) : i < limit ? node : null)}
      </div>
    </Tag>
  )
}

/**
 * Um item do dia: título inteiro (quebra linha), duração embaixo. Passando o
 * mouse, abre por cima uma cópia flutuante com o resto (notas, motivo,
 * frequência, empresas), sem empurrar os vizinhos: o item no lugar não muda de
 * tamanho.
 */
function Item({ lead, title, marks = [], meta, details, tone, done, link, comments, onClick }: {
  lead: React.ReactNode; title: string; comments?: boolean; marks?: { icon: React.ReactNode; label: React.ReactNode }[]; meta: string[]
  // Cada linha do detalhe com o ícone do que ela é; linha vazia não aparece.
  details: [React.ElementType, string | null | undefined][]
  tone: string; done: boolean; link?: string; onClick?: () => void
}) {
  const lines = details.filter((d): d is [React.ElementType, string] => !!d[1])
  const more = lines.length > 0 || !!link
  // Sem espaço à direita (última coluna), a cópia flutuante abre para a esquerda;
  // sem espaço embaixo (último item visível), abre para cima. A altura só existe
  // depois que ela aparece, por isso a conta de baixo espera um quadro.
  // A cópia flutuante é fixa na página (position: fixed), para nenhum quadro com
  // rolagem cortá-la. O lado de abrir é decidido pela janela: sem espaço à
  // direita, abre para a esquerda; sem espaço embaixo, cresce para cima.
  const [pos, setPos] = useState<React.CSSProperties>({})
  const floatRef = useRef<HTMLDivElement>(null)
  const measure = (e: React.MouseEvent<HTMLDivElement>) => {
    const it = e.currentTarget.getBoundingClientRect()
    const x: React.CSSProperties = it.left + FLOAT_W > window.innerWidth ? { right: window.innerWidth - it.right } : { left: it.left }
    setPos({ ...x, top: it.top })
    requestAnimationFrame(() => {
      const h = floatRef.current?.offsetHeight ?? 0
      if (it.top + h > window.innerHeight) setPos({ ...x, bottom: window.innerHeight - it.bottom })
    })
  }
  const box = (extra: React.ReactNode, cls: string, open = false) => (
    <div
      role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined}
      onClick={onClick} onKeyDown={e => { if (onClick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick() } }}
      className={`flex items-start gap-1.5 rounded-md border px-1.5 py-1 text-xs ${done ? DONE : "bg-background"} ${onClick ? "cursor-pointer" : ""} ${tone} ${cls}`}
    >
      {lead}
      <div className="min-w-0 flex-1">
        <p className="leading-snug break-words">{title}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground tabular-nums">
          {/* Status e urgência: fechado, só os ícones; aberto, cada um com o nome ao lado. */}
          {marks.map((m, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {open && i > 0 && <span className="h-3 w-px bg-border" aria-hidden />}
              <span className="flex items-center gap-0.5">{m.icon}{open && m.label}</span>
            </span>
          ))}
          {open && marks.length > 0 && <span className="h-3 w-px bg-border" aria-hidden />}
          {meta.filter(Boolean).map((m, i) => (
            <span key={m} className="flex items-center gap-1.5">
              {i > 0 && <span className="h-3 w-px bg-border" aria-hidden />}
              <span className={m === "Late" ? "font-medium text-red-600 dark:text-red-400" : ""}>{m}</span>
            </span>
          ))}
          {comments && <MessageSquareText className="ml-auto h-3 w-3 shrink-0 text-foreground" aria-label="Has comments" />}
        </p>
        {extra}
      </div>
    </div>
  )
  return (
    <div className="group/item relative" onMouseEnter={measure}>
      {box(null, onClick ? "hover:border-primary/50" : "")}
      {more && (
        // Presa no canto do item (o check não sai do lugar); cresce para a direita e para baixo,
        // ou para o lado da página que tiver espaço.
        // Escondida, fica fora do layout (hidden): invisível ainda alargaria a grade.
        <div ref={floatRef} style={pos} className="fixed z-40 hidden w-72 animate-in fade-in-0 duration-150 group-hover/item:block">
          {box(
            <div className="mt-1 grid gap-0.5 border-t pt-1 text-[11px] text-muted-foreground">
              {lines.map(([Icon, text]) => (
                <p key={text} className="flex items-start gap-1.5">
                  <Icon className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  <span className="min-w-0 break-words whitespace-pre-line">{text}</span>
                </p>
              ))}
              {link && (
                <a href={link} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="flex items-start gap-1.5 text-primary hover:underline">
                  <Link2 className="mt-0.5 h-3 w-3 shrink-0" aria-hidden /> Process manual page
                </a>
              )}
            </div>,
            "border-primary/50 shadow-lg",
            true,
          )}
        </div>
      )}
    </div>
  )
}
