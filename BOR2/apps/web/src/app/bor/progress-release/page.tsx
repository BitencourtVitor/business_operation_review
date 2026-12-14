"use client"

import { useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import {
  Building2, CalendarCheck, CalendarClock, ChevronDown, CircleCheck, CloudOff, FileSignature, Hourglass, RotateCw, Search, Send, TriangleAlert, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { PageSkeleton } from "@/components/common/page-skeleton"
import { DateInput, Field, FieldInput, IconSelect } from "@/components/common/form-fields"
import { usePermission } from "@/hooks/use-permission"
import { progressReleaseService, type ReleaseCompany, type ReleaseProject, type ReleaseSub } from "@/services/progress-release.service"

// Progress Release (SD-15, pedido da Amanda). Ela abre de manhã, vê o que fazer
// hoje, faz e sai: uma linha por ação, com o botão na própria linha. O que só
// espera (assinatura, pagamento) fica recolhido, com o tempo de espera. Para
// acompanhar um projeto novo, a busca no topo: o resto dos projetos do QB só
// aparece quando ela procura.

const COMPANIES: Record<ReleaseCompany, { label: string; logo: string }> = {
  framing: { label: "Framing", logo: "/images/sublogo_framing.png" },
  hvac: { label: "HVAC", logo: "/images/sublogo_hvac.png" },
  pcg: { label: "PCG", logo: "/images/sublogo_pcg.png" },
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
const short = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const daysSince = (s: string, today: string) => Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${s}T12:00:00`).getTime()) / 864e5)
const keyOf = (p: ReleaseProject) => `${p.company}|${p.customerId}`
const paid = (s: ReleaseSub) => s.open < 0.01 && s.openPOs === 0
// O nome do QB vem como "Cliente:Obra"; a obra é o que a Amanda reconhece.
const site = (p: ReleaseProject) => p.name.split(":").slice(1).join(":") || p.name
const Sep = () => <span className="h-3 w-px bg-border" aria-hidden />

function Logo({ company }: { company: ReleaseCompany }) {
  const c = COMPANIES[company]
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={c.logo} alt={c.label} title={c.label} className="h-4 w-4 shrink-0 object-contain" />
}

export default function ProgressReleasePage() {
  const { canEdit } = usePermission()
  const editable = canEdit("progress_release")
  const qc = useQueryClient()
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ["progress-release"], queryFn: progressReleaseService.list })
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [company, setCompany] = useState<ReleaseCompany | "">("")
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const fold = (k: string) => setFolded(f => { const n = new Set(f); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const today = iso(new Date())

  const save = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await qc.invalidateQueries({ queryKey: ["progress-release"] })
    } catch (e) {
      toast.error((e as Error).message || "Could not save")
    }
  }
  const saveProject = (p: ReleaseProject, patch: Partial<ReleaseProject>) => save(() => progressReleaseService.saveProject({ ...p, ...patch }))
  const saveSub = (p: ReleaseProject, s: ReleaseSub, patch: Partial<ReleaseSub>) => save(() => progressReleaseService.saveSub(p.company, p.customerId, { ...s, ...patch }))

  const lists = useMemo(() => {
    const all = (data ?? []).filter(p => !company || p.company === company)
    const closed = all.filter(p => p.closedOn)
    const subRows = (keep: (s: ReleaseSub) => boolean) => closed.flatMap(p => p.subs.filter(keep).map(s => ({ p, s })))
    return {
      send: subRows(s => !s.sentOn && paid(s)),
      check: all.filter(p => p.status === "check").map(p => ({ p })).sort((a, b) => a.p.expectedEnd!.localeCompare(b.p.expectedEnd!)),
      signature: subRows(s => !!s.sentOn && !s.signedOn).sort((a, b) => a.s.sentOn!.localeCompare(b.s.sentOn!)),
      payment: subRows(s => !s.sentOn && !paid(s)),
      upcoming: all.filter(p => !p.closedOn && p.expectedEnd && p.expectedEnd > today).sort((a, b) => a.expectedEnd!.localeCompare(b.expectedEnd!)),
    }
  }, [data, today, company])

  if (isLoading) return <PageSkeleton />
  if (error || !data) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon"><CloudOff /></EmptyMedia>
          <EmptyTitle>Could not load the projects</EmptyTitle>
          <EmptyDescription>The server did not answer. Check your connection and try again.</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>
          <RotateCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Try again
        </Button>
      </Empty>
    )
  }

  const opened = data.find(p => keyOf(p) === openKey) ?? null
  const todo = lists.send.length + lists.check.length
  const open = (p: ReleaseProject) => setOpenKey(keyOf(p))
  const owedTotal = lists.payment.reduce((n, r) => n + r.s.open, 0)
  const oldestSent = lists.signature[0]?.s.sentOn

  const signatureHint = oldestSent
    ? `Sent, waiting to come back signed. Oldest: ${daysSince(oldestSent, today)} days.`
    : ""

  return (
    <>
      {/* A página ocupa a tela: o cabeçalho fica parado, e cada bloco divide a
          altura da coluna na proporção do que tem e rola por dentro. Em tela
          estreita, as colunas empilham e a página rola inteira. */}
      <div className="flex h-full flex-col gap-4">
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h1 className="text-lg font-semibold">Progress Release</h1>
            <p className="text-xs text-muted-foreground">
              {todo ? `${todo} ${todo === 1 ? "thing" : "things"} to do today.` : "Nothing to do today."}
            </p>
          </div>
          <IconSelect icon={Building2} value={company} onChange={v => setCompany(v as ReleaseCompany | "")} className="w-44"
            options={[{ value: "", label: "All companies" }, ...(Object.keys(COMPANIES) as ReleaseCompany[]).map(c => ({ value: c, label: COMPANIES[c].label }))]} />
          <Track projects={company ? data.filter(p => p.company === company) : data} onPick={open} />
        </div>

        <div className="grid min-h-0 flex-1 gap-4 max-lg:overflow-y-auto lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto">
            {todo === 0 && (
              <div className="flex shrink-0 items-center gap-3 rounded-xl border bg-card p-4">
                <CircleCheck className="h-5 w-5 shrink-0 text-emerald-500" />
                <p className="text-sm">No release to send and no project to check. The next expected ends are in Coming Up.</p>
              </div>
            )}
            {lists.send.length > 0 && (
              <Section Icon={Send} tone="text-primary" title="Send Release" hint="Closed, and QuickBooks shows the sub fully paid." count={lists.send.length}>
                {lists.send.map(({ p, s }) => (
                  <Line key={keyOf(p) + s.vendorId} p={p} s={s} onOpen={() => open(p)}
                    info={<>{money(s.billed)} billed<Sep />Closed {short(p.closedOn!)}</>}
                    action={editable && <Button size="sm" variant="outline" onClick={() => saveSub(p, s, { sentOn: today })}><Send className="h-3.5 w-3.5" /> Sent</Button>} />
                ))}
              </Section>
            )}
            {lists.check.length > 0 && (
              <Section Icon={TriangleAlert} tone="text-amber-500" title="Check in QuickBooks" hint="The expected end has passed. Did the project close?" count={lists.check.length}>
                {lists.check.map(({ p }) => (
                  <Line key={keyOf(p)} p={p} onOpen={() => open(p)}
                    info={<><span className="font-medium text-amber-600 dark:text-amber-400">Expected {short(p.expectedEnd!)}</span><Sep />{p.subs.length} {p.subs.length === 1 ? "sub" : "subs"}</>}
                    action={editable && <>
                      <Button size="sm" variant="outline" onClick={() => saveProject(p, { closedOn: today })}><CalendarCheck className="h-3.5 w-3.5" /> Closed</Button>
                      <Button size="sm" variant="outline" onClick={() => open(p)}><CalendarClock className="h-3.5 w-3.5" /> New date</Button>
                    </>} />
                ))}
              </Section>
            )}
          </div>

          <div className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto">
            {lists.signature.length > 0 && (
              <Section Icon={FileSignature} tone="text-violet-500" title="Awaiting Signature" hint={signatureHint} count={lists.signature.length}
                open={!folded.has("signature")} onToggle={() => fold("signature")}>
                {lists.signature.map(({ p, s }) => (
                  <Line key={keyOf(p) + s.vendorId} p={p} s={s} onOpen={() => open(p)}
                    info={<>Sent {short(s.sentOn!)}<Sep /><span className={daysSince(s.sentOn!, today) > 14 ? "font-medium text-red-600 dark:text-red-400" : ""}>{daysSince(s.sentOn!, today)} days</span></>}
                    action={editable && <Button size="sm" variant="outline" onClick={() => saveSub(p, s, { signedOn: today })}><FileSignature className="h-3.5 w-3.5" /> Signed</Button>} />
                ))}
              </Section>
            )}
            {lists.payment.length > 0 && (
              <Section Icon={Hourglass} tone="text-orange-500" title="Awaiting Payment" hint={`Closed, ${money(owedTotal)} still open in QuickBooks.`} count={lists.payment.length}
                open={!folded.has("payment")} onToggle={() => fold("payment")}>
                {lists.payment.map(({ p, s }) => (
                  <Line key={keyOf(p) + s.vendorId} p={p} s={s} onOpen={() => open(p)}
                    info={<>
                      {s.open >= 0.01 && <span className="text-orange-600 dark:text-orange-400">{money(s.open)} open</span>}
                      {s.open >= 0.01 && s.openPOs > 0 && <Sep />}
                      {s.openPOs > 0 && <span className="text-orange-600 dark:text-orange-400">{s.openPOs} open PO</span>}
                    </>} />
                ))}
              </Section>
            )}
            {lists.upcoming.length > 0 && (
              <Section Icon={CalendarClock} tone="text-muted-foreground" title="Coming Up" hint="Tracked projects, by expected end." count={lists.upcoming.length}
                open={!folded.has("upcoming")} onToggle={() => fold("upcoming")}>
                {lists.upcoming.map(p => (
                  <Line key={keyOf(p)} p={p} onOpen={() => open(p)}
                    info={<>Ends {short(p.expectedEnd!)}<Sep />{p.subs.length} {p.subs.length === 1 ? "sub" : "subs"}</>} />
                ))}
              </Section>
            )}
          </div>
        </div>
      </div>

      {opened && <ProjectDialog p={opened} editable={editable} onClose={() => setOpenKey(null)}
        onProject={patch => saveProject(opened, patch)} onSub={(s, patch) => saveSub(opened, s, patch)} />}
      <Toaster position="bottom-right" />
    </>
  )
}

// Um bloco da página. Aberto, ocupa o que o conteúdo pede; quando a coluna não
// comporta, bloco de até 3 itens fica inteiro e os maiores dividem o resto na
// proporção do conteúdo, rolando por dentro; o cabeçalho fica.
// Os blocos do que só espera recolhem no chevron.
function Section({ Icon, tone, title, hint, count, open = true, onToggle, children }: {
  Icon: React.ElementType; tone: string; title: string; hint: string; count: number
  open?: boolean; onToggle?: () => void; children: React.ReactNode
}) {
  return (
    <section className={`flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border bg-card ${open && count > 3 ? "lg:shrink" : ""}`}>
      {/* Linha do título com altura fixa (a do chevron), dica sempre embaixo: todo cabeçalho tem a mesma altura. */}
      <header className={`grid shrink-0 gap-0.5 bg-muted px-4 py-2.5 ${open ? "border-b" : ""}`}>
        <div className="flex h-6 items-center gap-2">
          <Icon className={`h-4 w-4 shrink-0 ${tone}`} />
          <h2 className="text-sm font-semibold">{title}</h2>
          <span className="rounded-full bg-background px-2 py-0.5 text-xs font-semibold tabular-nums">{count}</span>
          {onToggle && (
            <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label={open ? `Collapse ${title}` : `Expand ${title}`} aria-expanded={open} onClick={onToggle}>
              <ChevronDown className={`transition-transform ${open ? "rotate-180" : ""}`} />
            </Button>
          )}
        </div>
        <p className="truncate text-xs text-muted-foreground" title={hint}>{hint}</p>
      </header>
      {open && <div className="grid min-h-0 content-start gap-1 overflow-y-auto p-2">{children}</div>}
    </section>
  )
}

// Uma ação: quem (o sub, quando a ação é com ele), onde (a obra), o detalhe e o
// botão. Clicar fora do botão abre o projeto inteiro.
function Line({ p, s, info, action, onOpen }: { p: ReleaseProject; s?: ReleaseSub; info: React.ReactNode; action?: React.ReactNode; onOpen: () => void }) {
  return (
    <div role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === "Enter") onOpen() }}
      className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60">
      <span className="flex min-w-[14rem] flex-1 items-start gap-2">
        <span className="mt-0.5"><Logo company={p.company} /></span>
        <span className="min-w-0">
          <span className="block text-sm leading-snug font-medium break-words">{s ? s.vendorName : site(p)}</span>
          <span className="block text-xs leading-snug break-words text-muted-foreground">{s ? site(p) : p.name.split(":")[0]}</span>
        </span>
      </span>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">{info}</span>
      {action && <span className="flex shrink-0 gap-2" onClick={e => e.stopPropagation()}>{action}</span>}
    </div>
  )
}

// "Track a project": a busca nos projetos do QB. Escolher abre o projeto, onde
// ela lança a previsão de fim.
function Track({ projects, onPick }: { projects: ReleaseProject[]; onPick: (p: ReleaseProject) => void }) {
  const [q, setQ] = useState("")
  const term = q.trim().toLowerCase()
  const hits = term ? projects.filter(p => p.name.toLowerCase().includes(term) || p.subs.some(s => s.vendorName.toLowerCase().includes(term))).slice(0, 8) : []
  return (
    <div className="relative w-80">
      <FieldInput icon={Search} value={q} onChange={setQ} placeholder="Track a project: search a job or sub" />
      {term && (
        <div className="absolute top-full right-0 left-0 z-30 mt-1 grid gap-0.5 rounded-lg border bg-popover p-1 shadow-lg">
          {hits.map(p => (
            <button key={keyOf(p)} type="button" onClick={() => { onPick(p); setQ("") }}
              className="flex items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
              <span className="mt-0.5"><Logo company={p.company} /></span>
              <span className="min-w-0">
                <span className="block leading-snug break-words">{site(p)}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {p.name.split(":")[0]}{p.expectedEnd ? ` | ends ${short(p.expectedEnd)}` : ""}
                </span>
              </span>
            </button>
          ))}
          {hits.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No project with a sub matches this.</p>}
        </div>
      )}
    </div>
  )
}

// O projeto inteiro: as duas datas dele e, por sub, o que o QB mostra e as
// datas da release. A assinatura só abre depois do envio (o servidor também exige).
function ProjectDialog({ p, editable, onClose, onProject, onSub }: {
  p: ReleaseProject; editable: boolean; onClose: () => void
  onProject: (patch: Partial<ReleaseProject>) => void; onSub: (s: ReleaseSub, patch: Partial<ReleaseSub>) => void
}) {
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-[720px]">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pr-6 leading-snug"><span className="mt-1"><Logo company={p.company} /></span>{p.name}</DialogTitle>
        </DialogHeader>
        <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2">
          <Field label="Expected end"><DateInput icon={CalendarClock} value={p.expectedEnd} onChange={v => onProject({ expectedEnd: v })} /></Field>
          <Field label="Closed on"><DateInput icon={CalendarCheck} value={p.closedOn} onChange={v => onProject({ closedOn: v })} /></Field>
        </fieldset>
        <div className="grid min-h-0 gap-2 overflow-y-auto">
          <p className="text-sm font-semibold">Subcontractors</p>
          {p.subs.map(s => (
            <div key={s.vendorId} className="grid gap-2 rounded-lg border p-3">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="mr-auto font-medium">{s.vendorName}</span>
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                  {money(s.billed)} billed<Sep />
                  <span className={s.open >= 0.01 ? "font-medium text-orange-600 dark:text-orange-400" : ""}>{s.open >= 0.01 ? `${money(s.open)} open` : "Paid"}</span>
                  {s.openPOs > 0 && <><Sep /><span className="font-medium text-orange-600 dark:text-orange-400">{s.openPOs} open PO</span></>}
                  <Sep />Last bill {short(s.lastBill)}
                </span>
              </p>
              <fieldset disabled={!editable} className="grid gap-3 sm:grid-cols-2">
                <Field label="Release sent"><DateInput icon={Send} value={s.sentOn} onChange={v => onSub(s, { sentOn: v, signedOn: v ? s.signedOn : null })} /></Field>
                {s.sentOn
                  ? <Field label="Signed"><DateInput icon={FileSignature} value={s.signedOn} onChange={v => onSub(s, { signedOn: v })} /></Field>
                  : <p className="self-end pb-2 text-[11px] text-muted-foreground">Signed opens once the release is sent.</p>}
              </fieldset>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
