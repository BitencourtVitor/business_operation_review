"use client"

import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  Building2, CalendarDays, ChevronDown, ChevronsLeft, CircleCheck, ClipboardList, CloudOff, Flag, Kanban, ListFilter, Lock, Plus, Repeat, RotateCw, Settings2, User, Users, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageSkeleton } from "@/components/common/page-skeleton"
import { IconSelect } from "@/components/common/form-fields"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { teamPlannerService, type TaskStatus, type TeamBoard, type TeamTask, type Urgency } from "@/services/team-planner.service"
import {
  canEdit, COMPANY_OPTIONS, contains, periodLabel, periodOf, shift, STATUSES, today, URGENCIES,
  type Grain, type Period,
} from "./_lib/plan"
import { useTeamMutation } from "./_lib/use-team-mutation"
import { ScheduleGrid } from "./_components/schedule-grid"
import { PeriodNav } from "./_components/period-nav"
import { RoutineCard, TaskCard } from "./_components/task-card"
import { TaskDialog } from "./_components/task-dialog"
import { TeamDialog } from "./_components/team-dialog"
import { OccurrenceDialog } from "./_components/occurrence-dialog"
import { BalanceTips } from "./_components/balance-tips"
import { EmptyView } from "./_components/empty-view"
import { Deliveries } from "./_components/deliveries"
import { LoadPanel, RoutinesPanel } from "./_components/side-panels"

// Team Planner (EQ-1): as demandas da contabilidade, pedido do Diego.
//
// A equipe atualiza; o gestor cria, atribui e consulta. Rotina se repete
// sozinha; tarefa é avulsa e tem fim. Sem controle de horas (Diego, 11/12): a
// tela principal é o quadro do que cada um está fazendo, e a carga vem da
// quantidade de demandas pesada pela urgência.

export default function TeamPlannerPage() {
  const now = today()
  const [grain, setGrain] = useState<Grain>("week")
  const [period, setPeriod] = useState<Period>(() => periodOf("week", today()))
  const [view, setView] = useState<"board" | "schedule" | "deliveries">("board")
  // O que já foi feito fica recolhido; abre quando alguém precisar olhar.
  const [showDone, setShowDone] = useState(false)
  const [person, setPerson] = useState("")
  const [company, setCompany] = useState("")
  const [urgency, setUrgency] = useState<Urgency | "">("")
  const [open, setOpen] = useState<{ task: TeamTask | null; askBlock?: boolean } | null>(null)
  const [dialog, setDialog] = useState<"team" | "routine" | null>(null)
  const [occ, setOcc] = useState<{ routineId: string; date: string } | null>(null)

  // A pessoa vê na hora o que o gestor acabou de atribuir.
  const { data: b, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["team-planner", period.from, period.to],
    queryFn: () => teamPlannerService.board(period.from, period.to),
    refetchInterval: 30_000,
  })

  const move = useTeamMutation((a: { t: TeamTask; to: TaskStatus }) =>
    teamPlannerService.saveTask(a.t.id, { ...a.t, status: a.to }))

  const changeStatus = (t: TeamTask, to: TaskStatus) => {
    if (to === t.status) return
    if (to === "blocked") return setOpen({ task: t, askBlock: true })
    move.mutate({ t, to })
  }

  const setDone = useTeamMutation((a: { routineId: string; date: string; done: boolean }) => teamPlannerService.setDone(a.routineId, a.date, a.done))

  const routineItems = useMemo(() => (b?.occurrences ?? [])
    .map(o => ({ o, r: b!.routines.find(r => r.id === o.routineId)! }))
    .filter(x => x.r && (!person || x.r.userId === person) && (!company || x.r.companies.includes(company)))
    .sort((x, y) => x.o.date.localeCompare(y.o.date)), [b, person, company])

  const tasks = useMemo(() => (b?.tasks ?? []).filter(t =>
    (!person || t.assigneeId === person) && (!company || t.companies.includes(company)) && (!urgency || t.urgency === urgency),
  ), [b, person, company, urgency])

  if (isLoading) return <PageSkeleton />
  if (error || !b) {
    const forbidden = (error as { statusCode?: number } | null)?.statusCode === 403
    return (
      <div className="flex h-full items-center justify-center [&>*]:max-w-lg">
        {forbidden
          ? <EmptyView icon={Lock} title="You are not on a team yet" text="Ask the manager to add you in Team Planner Preferences." />
          : <EmptyView icon={CloudOff} title="Could not load the Team Planner" text="The server did not answer. Check your connection and try again."
              action={<Button variant="outline" disabled={isFetching} onClick={() => refetch()}><RotateCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Try again</Button>} />}
      </div>
    )
  }

  const team = b.me.role !== "member"
  const label = periodLabel(grain, period)
  const isCurrent = contains(period, now)
  // Os vazios da página. Sem equipe: o próximo passo é montar a equipe (gestor).
  // Com filtro e sem resultado: limpar o filtro. Sem nada no período: criar.
  const noTeam = !b.members.some(m => m.role !== "manager")
  const filtering = !!(person || company || urgency)
  const clearFilters = () => { setPerson(""); setCompany(""); setUrgency("") }
  const nothing = tasks.length === 0 && routineItems.length === 0
  const emptyMain = noTeam ? (
    <EmptyView icon={Users} title="No one on the team yet"
      text={b.me.role === "manager" ? "Add the people who work here in Preferences. Their tasks and routines show up on this page." : "The manager has not set up the team yet."}
      action={b.me.role === "manager" && <Button onClick={() => setDialog("team")}><Settings2 className="h-4 w-4" /> Open Preferences</Button>} />
  ) : filtering && nothing ? (
    <EmptyView icon={ListFilter} title="Nothing matches these filters" text={`No task or routine in ${label} with the filters on.`}
      action={<Button variant="outline" onClick={clearFilters}><X className="h-4 w-4" /> Clear filters</Button>} />
  ) : nothing && view === "board" ? (
    <EmptyView icon={Kanban} title={`Nothing planned for ${label}`} text="Create a task or add a routine in Preferences; they show up here."
      action={<Button onClick={() => setOpen({ task: null })}><Plus className="h-4 w-4" /> New task</Button>} />
  ) : null

  return (
    <>
      <div className="flex h-full flex-col gap-4">
        {/* Padrão do BOR: título e legenda à esquerda; período, forma de ver e ações à direita. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h1 className="text-lg font-semibold">Team Planner</h1>
            <p className="text-xs text-muted-foreground">
              {team ? "What the team is doing, and who can take more." : "Only your own work: assigned to you or created by you."}
            </p>
          </div>
          {/* Sem equipe, nada de período, visões, filtros nem nova tarefa: só as Preferences, que é por onde se começa. */}
          {!noTeam && <>
          <PeriodNav
            grain={grain} label={label} isCurrent={isCurrent}
            onGrain={g => { setGrain(g); setPeriod(periodOf(g, now)) }}
            onShift={dir => setPeriod(p => shift(grain, p, dir))}
            onCurrent={() => setPeriod(periodOf(grain, now))}
          />
          <Tabs value={view} onValueChange={v => setView(v as typeof view)}>
            <TabsList>
              <TabsTrigger value="board"><Kanban className="h-3.5 w-3.5" /> Board</TabsTrigger>
              <TabsTrigger value="schedule"><CalendarDays className="h-3.5 w-3.5" /> Schedule</TabsTrigger>
              <TabsTrigger value="deliveries"><CircleCheck className="h-3.5 w-3.5" /> Deliveries</TabsTrigger>
            </TabsList>
          </Tabs>
          {team && <BalanceTips b={b} period={period} now={now} />}
          <Filters team={team} b={b} person={person} setPerson={setPerson} company={company} setCompany={setCompany}
            urgency={urgency} setUrgency={setUrgency} />
          </>}
          {b.me.role === "manager" ? (
            <>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger render={<Button size="icon" variant="outline" aria-label="Team Planner preferences" onClick={() => setDialog("team")} />}>
                    <Settings2 className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Preferences</TooltipContent>
                </Tooltip>
              </TooltipProvider>
              {!noTeam && <Button onClick={() => setOpen({ task: null })}><Plus className="h-4 w-4" /> New task</Button>}
            </>
          ) : (
            // Quem não é gestor só tem rotinas nas Preferences: o New já escolhe entre tarefa e rotina.
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button />}>
                <Plus className="h-4 w-4" /> New <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-(--anchor-width) min-w-0">
                <DropdownMenuItem onClick={() => setOpen({ task: null })}><ClipboardList className="h-4 w-4" /> Task</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDialog("routine")}><Repeat className="h-4 w-4" /> Routine</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div className="flex min-h-0 flex-1 gap-4 max-lg:flex-col max-lg:overflow-y-auto">
          {!noTeam && (<>
          {/* Cada bloco ocupa o que o conteúdo pede; se os dois não cabem, encolhem na proporção do tamanho e rolam por dentro. */}
          <aside className="flex shrink-0 flex-col gap-4 lg:min-h-0 lg:w-72">
            <LoadPanel b={b} now={now} person={person} onPerson={setPerson} />
            <RoutinesPanel b={b} day={isCurrent ? now : period.from} person={team ? person : b.me.userId} />
          </aside>
          </>)}

          <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            {emptyMain ?? (view === "deliveries" ? (
              <Deliveries b={b} tasks={tasks} from={period.from} to={period.to} now={now} onOpen={t => setOpen({ task: t })} />
            ) : view === "schedule" ? (
              <ScheduleGrid b={b} period={period} now={now} tasks={tasks} person={team ? person : ""} onPerson={team ? id => setPerson(p => p === id ? "" : id) : undefined} onOpen={t => setOpen({ task: t })} onStatus={changeStatus} onOccurrence={(routineId, date) => setOcc({ routineId, date })} />
            ) : (
              <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto rounded-xl border bg-card p-3 max-md:snap-x max-md:snap-mandatory">
                {STATUSES.map(s => {
                  const items = tasks.filter(t => t.status === s.key)
                  // Rotina também é trabalho a fazer: cada ocorrência do período entra em
                  // To Do (não feita) ou Done (feita), pela data. Não tem urgência, então
                  // some quando o filtro de urgência está ligado.
                  const occs = s.key !== "todo" && s.key !== "done" || urgency ? [] : routineItems.filter(x => x.o.done === (s.key === "done"))
                  const folded = s.key === "done" && !showDone
                  return (
                    <section
                      key={s.key}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => {
                        const data = e.dataTransfer.getData("text/plain")
                        if (data.startsWith("occ:")) {
                          const [routineId, date] = data.slice(4).split("|")
                          if (s.key === "todo" || s.key === "done") setDone.mutate({ routineId, date, done: s.key === "done" })
                          return
                        }
                        const t = b.tasks.find(x => x.id === data)
                        if (t && canEdit(b, t)) changeStatus(t, s.key)
                      }}
                      className={`flex shrink-0 snap-start flex-col rounded-lg border bg-muted/40 ${folded ? "w-12" : "w-[220px] min-w-[200px] xl:flex-1"}`}
                    >
                      {folded ? (
                        // Recolhida: uma faixa com o ícone, a contagem e o nome de pé. Clicar abre; soltar um cartão aqui conclui.
                        <button type="button" onClick={() => setShowDone(true)} aria-label="Show done"
                          className="flex flex-1 flex-col items-center gap-2 rounded-lg py-2.5 transition-colors hover:bg-muted">
                          <s.Icon className={`h-4 w-4 shrink-0 ${s.tone}`} />
                          <span className="rounded-full bg-background px-2 py-0.5 text-xs font-semibold tabular-nums">{items.length + occs.length}</span>
                          <span className="text-sm font-semibold [writing-mode:vertical-rl]">{s.label}</span>
                        </button>
                      ) : <>
                      <header className="flex items-center gap-2 border-b px-3 py-2.5">
                        <s.Icon className={`h-4 w-4 shrink-0 ${s.tone}`} />
                        <p className="flex-1 text-sm font-semibold">{s.label}</p>
                        <span className="rounded-full bg-background px-2 py-0.5 text-xs font-semibold tabular-nums">{items.length + occs.length}</span>
                        {s.key === "done" && (
                          <Button size="icon-xs" variant="ghost" aria-label="Hide done" title="Hide done" onClick={() => setShowDone(false)}>
                            <ChevronsLeft />
                          </Button>
                        )}
                      </header>
                      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
                        {items.map(t => (
                          <TaskCard key={t.id} b={b} t={t} now={now} onOpen={() => setOpen({ task: t })} onMove={to => changeStatus(t, to)} />
                        ))}
                        {occs.map(({ o, r }) => (
                          <RoutineCard key={`${r.id}|${o.date}`} b={b} o={o} r={r} onOpen={() => setOcc({ routineId: r.id, date: o.date })}
                            onDone={done => setDone.mutate({ routineId: r.id, date: o.date, done })} />
                        ))}
                        {items.length + occs.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">Nothing here.</p>}
                      </div>
                      </>}
                    </section>
                  )
                })}
              </div>
            ))}
          </main>
        </div>
      </div>

      <Toaster position="bottom-right" />
      {open && <TaskDialog b={b} task={open.task} askBlock={open.askBlock} onClose={() => setOpen(null)} />}
      {dialog && <TeamDialog b={b} newRoutine={dialog === "routine"} onClose={() => setDialog(null)} />}
      {occ && <OccurrenceDialog b={b} routineId={occ.routineId} date={occ.date} onClose={() => setOcc(null)} />}
    </>
  )
}

// Filtros num botão só: abre a janela com pessoa, empresa e urgência; o botão
// mostra quantos estão ligados.
function Filters({ team, b, person, setPerson, company, setCompany, urgency, setUrgency }: {
  team: boolean; b: TeamBoard
  person: string; setPerson: (v: string) => void
  company: string; setCompany: (v: string) => void
  urgency: Urgency | ""; setUrgency: (v: Urgency | "") => void
}) {
  const active = [person, company, urgency].filter(Boolean).length
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        <ListFilter className="h-4 w-4" /> Filters
        {active > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums">{active}</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-72 gap-3 p-3">
        {/* O Clear mora na linha do primeiro rótulo, à direita; a linha tem altura fixa para não pular. */}
        {[
          team && { label: "Person", field: <FilterSelect icon={User} value={person} onChange={setPerson} all="Everyone" options={b.members.map(m => ({ value: m.userId, label: m.name }))} /> },
          { label: "Company", field: <FilterSelect icon={Building2} value={company} onChange={setCompany} all="All companies" options={COMPANY_OPTIONS} /> },
          { label: "Urgency", field: <FilterSelect icon={URGENCIES.find(u => u.value === urgency)?.Icon ?? Flag} value={urgency} onChange={v => setUrgency(v as Urgency | "")} all="Any urgency" options={URGENCIES} /> },
        ].filter((x): x is { label: string; field: React.ReactElement } => !!x).map((x, i) => (
          <div key={x.label} className="grid gap-1.5">
            <div className="flex h-6 items-center justify-between">
              <Label className="text-xs">{x.label}</Label>
              {i === 0 && active > 0 && (
                <Button variant="ghost" size="xs" onClick={() => { setPerson(""); setCompany(""); setUrgency("") }}>
                  <X /> Clear filters
                </Button>
              )}
            </div>
            {x.field}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function FilterSelect({ icon, value, onChange, all, options }: {
  icon: React.ElementType; value: string; onChange: (v: string) => void; all: string
  options: { value: string; label: string; Icon?: React.ElementType }[]
}) {
  return <IconSelect icon={icon} value={value} onChange={onChange} options={[{ value: "", label: all }, ...options]} />
}
