"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { fmtH, interpret } from "./_lib/interpret"
import { EmployeeWeeksDialog } from "./_components/employee-weeks-dialog"
import { Card, Kpi, Scope, Sep, type HelpSpec } from "@/components/common/insight-card"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Bar, CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer,
  Tooltip as RechartsTooltip, XAxis, YAxis,
} from "recharts"
import {
  AlarmClockPlus, Lightbulb, ShieldUser, ArrowDown, ArrowLeft,  ArrowRight, ArrowUp, ArrowUpDown, Building2, Calendar,  Clock, Flame, Layers, ListChecks, Maximize2, Minimize2, TrendingDown, TrendingUp, Settings2, TriangleAlert, Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { PageSkeleton } from "@/components/common/page-skeleton"
import { usePermission } from "@/hooks/use-permission"
import {
  type BuildingForecast, workforceInsightsService, type BuildingView, type InsightsSettings, type PeriodCapacity, type EmployeeHours, type Granularity, type SiteOption, type InsightsPeriod, type ObraHours,
} from "@/services/workforce-insights.service"
import { WorkforceSettingsDialog } from "./_components/settings-dialog"

const YEAR = new Date().getFullYear()
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
const ANIM = 500
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"]
// Primeiro ano com dado bruto do QB Time no banco (carga histórica de 04/11/2026).
const FIRST_YEAR = 2026
const COLORS = { regular: "#3B82F6", overtime: "#EF4444", planned: "#8A8A8A", projected: "#F59E0B" }
const ALL = "all"

type Series = "regular" | "overtime"
type ObraType = "all" | "building" | "house"

const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0)
const day = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`

/** Nome curto do período, para eixo e texto: "Jan" ou "Nov 1". */
function periodShort(p: InsightsPeriod, g: Granularity) {
  return g === "month" ? MONTHS[Number(p.key.slice(5, 7)) - 1] : day(p.from)
}

/** Nome do período para seletor e título: "January" ou "Nov 1 [seta] Nov 14". */
function PeriodName({ p, g }: { p: InsightsPeriod; g: Granularity }) {
  if (g === "month") return <>{MONTH_NAMES[Number(p.key.slice(5, 7)) - 1]}</>
  const y1 = p.from.slice(0, 4), y2 = p.to.slice(0, 4)
  return (
    <span className="inline-flex items-center gap-1">
      {day(p.from)}{y1 !== y2 && `, ${y1}`}<ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />{day(p.to)}, {y2}
    </span>
  )
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function Legend({ hover, onHover, ideal = false }: { hover: Series | null; onHover: (s: Series | null) => void; ideal?: boolean }) {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      {ideal && (
        <span className="flex cursor-default items-center gap-1.5">
          <svg width="16" height="8" aria-hidden><line x1="0" y1="4" x2="16" y2="4" stroke={COLORS.planned} strokeWidth={2} strokeDasharray="4 3" /></svg>
          No-overtime limit
        </span>
      )}
      {(["regular", "overtime"] as const).map(s => (
        <span key={s} onMouseEnter={() => onHover(s)} onMouseLeave={() => onHover(null)}
          className={`flex cursor-default items-center gap-1.5 transition-opacity ${hover && hover !== s ? "opacity-40" : ""}`}>
          <span className="inline-block h-2 w-4 rounded-full" style={{ background: COLORS[s] }} />
          {s === "regular" ? "Regular" : "Overtime"}
        </span>
      ))}
    </div>
  )
}

/** Tooltip das barras empilhadas: horas de cada parte e a fatia de overtime. */
type StackRow = { regular: number; overtime: number; name?: string; prevName?: string; prevShare?: number | null; ideal?: number; people?: number }

/**
 * Tooltip das barras empilhadas: horas de cada parte, a fatia de overtime e,
 * quando houver período anterior, quanto essa fatia subiu ou caiu: de 2% para
 * 10% é +8%, não a variação das horas de overtime entre si.
 */
/** A linha tracejada da barra como item do tooltip, com o próprio traço; o % é o total do período contra ela. */
function LimitRow({ label, limit, total }: { label: string; limit: number; total: number }) {
  return (
    <p className="flex items-center justify-between gap-6">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <svg width="14" height="6" aria-hidden><line x1="0" y1="3" x2="14" y2="3" stroke={COLORS.planned} strokeWidth={2} strokeDasharray="4 3" /></svg>
        {label}
      </span>
      <span className="tabular-nums">{fmtH(limit)}<Sep />
        <span className={total > limit ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}>{pct(total, limit)}%</span>
      </span>
    </p>
  )
}

function StackTip({ active, payload, label }: { active?: boolean; payload?: { payload: StackRow }[]; label?: string }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  const total = r.regular + r.overtime
  const change = r.prevShare != null && total > 0 ? pct(r.overtime, total) - r.prevShare : null
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold">{r.name ?? label}</p>
      <p className="flex justify-between gap-6"><span style={{ color: COLORS.regular }}>Regular</span><span className="tabular-nums">{fmtH(r.regular)}</span></p>
      <p className="flex justify-between gap-6"><span style={{ color: COLORS.overtime }}>Overtime</span><span className="tabular-nums">{fmtH(r.overtime)}</span></p>
      {r.ideal != null && <LimitRow label={`No-overtime limit · ${r.people} ${r.people === 1 ? "person" : "people"}`} limit={r.ideal} total={total} />}
      <p className="mt-1 border-t border-border pt-1 text-muted-foreground">{pct(r.overtime, total)}% overtime in {fmtH(total)}</p>
      {change != null && (
        <p className={`flex items-center gap-1 ${change > 0 ? "text-red-600 dark:text-red-400" : change < 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
          {change > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {change > 0 ? "+" : ""}{change}% overtime vs {r.prevName}
        </p>
      )}
    </div>
  )
}

// O Recharts 3 deixa a camada das barras focável; sem isto o navegador desenha
// um contorno de foco em volta do gráfico depois do clique.
const axis = "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-axis-tick_text]:text-[11px] [&_*:focus]:outline-none"

/**
 * Barras empilhadas regular embaixo (azul) e overtime em cima (vermelho). O
 * hover numa parte destaca a mesma parte em todas as barras; highlight realça a
 * barra do período escolhido e esmaece as outras.
 */
function StackedBars({ data, layout = "horizontal", nameWidth = 0, onPick, hover, setHover, highlight, tooltip, dividers }: {
  data: { name: string; regular: number; overtime: number; ideal?: number }[]
  layout?: "horizontal" | "vertical"; nameWidth?: number; onPick?: (name: string) => void
  hover: Series | null; setHover: (s: Series | null) => void
  highlight?: string; tooltip?: React.ReactElement
  /** Barras antes das quais entra uma linha vertical com o rótulo (a virada do ano, WF-36). */
  dividers?: { at: string; label: string }[]
}) {
  const op = (s: Series, name: string) =>
    (hover && hover !== s ? 0.2 : 1) * (highlight && highlight !== name ? 0.55 : 1)
  const vertical = layout === "vertical"
  // A barra sob o mouse vem do movimento; o clique é no bloco. Clique dentro do
  // gráfico se perde no Recharts 3 (ele redesenha as barras no mousedown).
  const under = useRef<number | null>(null)
  return (
    <div className={`${axis} h-full ${onPick ? "cursor-pointer" : ""}`}
      onClick={() => under.current != null && data[under.current] && onPick?.(data[under.current].name)}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart accessibilityLayer={false} data={data} layout={layout} margin={{ top: 6, right: 8, left: vertical ? 0 : -18, bottom: 0 }}
          onMouseMove={(st: { activeTooltipIndex?: number | string | null }) => {
            under.current = st?.activeTooltipIndex == null ? null : Number(st.activeTooltipIndex)
          }}
          onMouseLeave={() => { under.current = null; setHover(null) }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.5} horizontal={!vertical} vertical={vertical} />
          {vertical ? (
            <>
              <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={nameWidth} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} interval={0} />
            </>
          ) : (
            <>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
            </>
          )}
          <RechartsTooltip animationDuration={ANIM} content={tooltip ?? <StackTip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
          {dividers?.map(d => (
            <ReferenceLine key={d.at} x={d.at} position="start" stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeOpacity={0.6}
              label={(p: { viewBox?: { x?: number; y?: number } }) => <ChartTag x={(p.viewBox?.x ?? 0) + 3} y={(p.viewBox?.y ?? 0) + 8} text={d.label} color={COLORS.planned} />} />
          ))}
          <Bar animationDuration={ANIM} dataKey="regular" stackId="h" fill={COLORS.regular}
            onMouseEnter={() => setHover("regular")} onMouseLeave={() => setHover(null)}>
            {data.map(d => <Cell key={d.name} fillOpacity={op("regular", d.name)} />)}
          </Bar>
          <Bar animationDuration={ANIM} dataKey="overtime" stackId="h" fill={COLORS.overtime} radius={vertical ? [0, 3, 3, 0] : [3, 3, 0, 0]}
            onMouseEnter={() => setHover("overtime")} onMouseLeave={() => setHover(null)}>
            {data.map(d => <Cell key={d.name} fillOpacity={op("overtime", d.name)} />)}
          </Bar>
          {/* Horas regulares que cabiam no período sem overtime: pessoas × horas úteis (WF-23). */}
          {/* Um traço por barra, só um pouco mais largo que ela, sem encostar no mês vizinho: barra invisível
              num eixo X próprio (mesma posição das barras), desenhando só a linha do topo. */}
          {data.some(d => d.ideal != null) && <XAxis dataKey="name" xAxisId="ideal" hide />}
          {data.some(d => d.ideal != null) && (
            <Bar xAxisId="ideal" dataKey="ideal" isAnimationActive={false} legendType="none"
              shape={(p: { x?: number; y?: number; width?: number }) => {
                const x = p.x ?? 0, w = p.width ?? 0, out = Math.min(6, w * 0.12)
                return <line x1={x - out} x2={x + w + out} y1={p.y} y2={p.y} stroke={COLORS.planned} strokeWidth={2} strokeDasharray="4 3" />
              }} />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Bloco de barras empilhadas: título à esquerda, legenda do lado oposto. */
function StackedCard({ title, help, empty, className, ...bars }: Omit<Parameters<typeof StackedBars>[0], "hover" | "setHover"> & {
  title: React.ReactNode; help?: HelpSpec; empty?: string; className?: string
}) {
  const [hover, setHover] = useState<Series | null>(null)
  return (
    <Card title={title} help={help} className={className} right={<Legend hover={hover} onHover={setHover} ideal={bars.data.some(d => d.ideal != null)} />}>
      {bars.data.length === 0 && empty
        ? <p className="py-8 text-center text-xs text-muted-foreground">{empty}</p>
        : <StackedBars {...bars} hover={hover} setHover={setHover} />}
    </Card>
  )
}

type Trend = { name: string; share: number | null }[]

/**
 * Curva da fatia de overtime em SVG puro. Dentro do tooltip de outro gráfico,
 * o Recharts 3 herda as medidas do gráfico de fora e a curva vaza.
 */
function Sparkline({ points, highlight }: { points: Trend; highlight?: string }) {
  const W = 232, H = 70, P = 6
  const vals = points.map(p => p.share ?? 0)
  const max = Math.max(10, ...vals)
  const labelStep = Math.max(1, Math.ceil(points.length / 12))
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, points.length - 1)
  const y = (v: number) => H - P - (v / max) * (H - 2 * P)
  // Curva suave: entre dois pontos, os controles ficam no meio do caminho e na altura de cada ponta, sem passar do valor real.
  const pts = points.flatMap((p, i) => (p.share == null ? [] : [[x(i), y(p.share)]]))
  const line = pts.map(([px, py], i) => {
    if (i === 0) return `M${px},${py}`
    const [qx, qy] = pts[i - 1], mx = (qx + px) / 2
    return `C${mx},${qy} ${mx},${py} ${px},${py}`
  }).join(" ")
  return (
    <svg width={W} height={H + 14} className="mt-1 overflow-visible">
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="var(--border)" />
      <path d={line} fill="none" stroke={COLORS.overtime} strokeWidth={2} strokeLinecap="round" />
      {points.map((p, i) => p.share != null && (
        <circle key={p.name} cx={x(i)} cy={y(p.share)} r={p.name === highlight ? 4 : 2} fill={COLORS.overtime}
          stroke={p.name === highlight ? "var(--popover)" : "none"} strokeWidth={1.5} />
      ))}
      {/* Todo período leva o nome no eixo (WF-29); nos pay periods, que passam de 12, um a cada tantos. */}
      {points.map((p, i) => i % labelStep === 0 && (
        <text key={p.name} x={x(i)} y={H + 12} fontSize={8} textAnchor="middle" fill="var(--muted-foreground)">{p.name}</text>
      ))}
      {/* Só o valor do período em destaque, o mesmo do topo do cartão; o teto do eixo confundia. */}
      {points.map((p, i) => p.name === highlight && p.share != null && (
        // Afastado da bolinha (acima, ou abaixo se faltar espaço) e com contorno da cor do fundo para não sumir na linha.
        <text key="v" x={i === points.length - 1 ? x(i) - 8 : x(i)} y={y(p.share) - 16 < 0 ? y(p.share) + 20 : y(p.share) - 12}
          fontSize={11} fontWeight={600} textAnchor={i === points.length - 1 ? "end" : "middle"}
          fill="var(--foreground)" stroke="var(--popover)" strokeWidth={3} paintOrder="stroke">{p.share}%</text>
      ))}
    </svg>
  )
}

/** Tooltip do ranking: horas, fatia de overtime e a curva dela ao longo do tempo. */
function RankTip({ active, payload, trends, highlight, supervisor }: {
  active?: boolean; payload?: { payload: { name: string; regular: number; overtime: number } }[]
  trends: Map<string, Trend>; highlight?: string; supervisor?: boolean
}) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload
  const total = r.regular + r.overtime
  const trend = trends.get(r.name) ?? []
  return (
    <div className="w-64 rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      {/* Nome à esquerda; sendo supervisor, o escudo e "Supervisor" do lado oposto. */}
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="truncate font-semibold">{r.name}</p>
        {supervisor && <span className="flex shrink-0 items-center gap-1 text-[11px] text-primary"><ShieldUser className="h-3.5 w-3.5" />Supervisor</span>}
      </div>
      <p className="flex justify-between"><span style={{ color: COLORS.regular }}>Regular</span><span className="tabular-nums">{fmtH(r.regular)}</span></p>
      <p className="flex justify-between"><span style={{ color: COLORS.overtime }}>Overtime</span><span className="tabular-nums">{fmtH(r.overtime)}<Sep />{pct(r.overtime, total)}%</span></p>
      <p className="mt-2 text-muted-foreground">Overtime share over time</p>
      <Sparkline points={trend} highlight={highlight} />
    </div>
  )
}

/**
 * Tabela de horas: nome, total, regular e overtime (horas no começo, fatia na ponta).
 * O cabeçalho fica parado enquanto as linhas rolam; `tip` abre um cartão no hover da linha.
 */
type SortKey = "name" | "total" | "regular" | "overtime" | "share"

function HoursTable({ label, rows, tip, hoursTip, defaultSort, isSup, onPick }: {
  label: string; rows: { name: string; regular: number; overtime: number }[]; tip?: (name: string) => React.ReactNode
  hoursTip?: (name: string) => React.ReactNode // só sobre as colunas de horas (Total, Regular, Overtime)
  defaultSort: SortKey; isSup?: (name: string) => boolean; onPick?: (name: string) => void
}) {
  const [hover, setHover] = useState<{ name: string; x: number; y: number } | null>(null)
  // Abre na ordem padrão do bloco (maior para menor). Clique no cabeçalho: crescente,
  // decrescente e de volta à padrão.
  const [picked, setPicked] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null)
  const sort = picked ?? { key: defaultSort, dir: -1 as const }
  const toggle = (key: SortKey) => setPicked(p => {
    const s = p ?? { key: defaultSort, dir: -1 as const }
    if (s.key !== key) return { key, dir: 1 }
    if (s.dir === 1) return { key, dir: -1 }
    return p ? null : { key, dir: 1 }
  })
  const value = (o: (typeof rows)[number], k: SortKey) =>
    k === "name" ? o.name : k === "total" ? o.regular + o.overtime : k === "share" ? o.overtime / (o.regular + o.overtime || 1) : o[k]
  const shown = [...rows].sort((a, b) => {
    const x = value(a, sort.key), y = value(b, sort.key)
    return (typeof x === "string" ? x.localeCompare(y as string) : x - (y as number)) * sort.dir
  })
  // Função, não componente: o botão não remonta a cada clique e mantém o foco.
  const head = (k: SortKey, children: React.ReactNode, className = "", color?: string) => {
    const Icon = sort.key !== k ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown
    return (
      <th key={k} className={`py-1 text-left font-medium ${className}`} style={{ color }}
        aria-sort={sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <button type="button" onClick={() => toggle(k)} className="group/sort inline-flex items-center gap-1 uppercase tracking-wider">
          {children}
          <Icon className={`h-3 w-3 ${sort.key === k ? "" : "opacity-0 group-hover/sort:opacity-60"}`} />
        </button>
      </th>
    )
  }
  return (
    <div className="h-full overflow-y-auto" onMouseLeave={() => setHover(null)}>
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-[color-mix(in_oklab,var(--card)_60%,var(--background))] shadow-[0_1px_0_var(--border)]">
          <tr className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {head("name", label)}
            {head("total", "Total", "w-20")}
            {head("regular", "Regular", "w-20", COLORS.regular)}
            {head("overtime", "Overtime", "w-20", COLORS.overtime)}
            {head("share", "OT %", "w-14 pe-3", COLORS.overtime)}
          </tr>
        </thead>
        <tbody>
          {shown.map(o => (
            <tr key={o.name} className={`border-t border-border/50 ${tip ? "hover:bg-muted/40" : ""} ${onPick ? "cursor-pointer" : "cursor-default"}`}
              onClick={onPick ? () => { setHover(null); onPick(o.name) } : undefined}
              onMouseMove={tip ? e => setHover({ name: o.name, x: e.clientX, y: e.clientY }) : undefined}>
              <td className="py-1.5 pr-2"><span className="inline-flex items-center gap-1">{o.name}{isSup?.(o.name) && <SupMark />}</span></td>
              {([[fmtH(o.regular + o.overtime), "text-left font-medium"], [fmtH(o.regular), "text-left"], [fmtH(o.overtime), ""]] as const).map(([v, cls], i) => (
                <td key={i} className={`py-1.5 tabular-nums ${cls} ${hoursTip ? "cursor-help" : ""}`}
                  onMouseMove={hoursTip ? e => setHover({ name: o.name, x: e.clientX, y: e.clientY }) : undefined}
                  onMouseLeave={hoursTip ? () => setHover(null) : undefined}>{v}</td>
              ))}
              <td className="py-1.5 pe-3 tabular-nums text-red-500/70 dark:text-red-400/70">{pct(o.overtime, o.regular + o.overtime)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(tip ?? hoursTip) && hover && (
        <div className={`pointer-events-none fixed z-50 -translate-y-full ${tip ? "" : "-translate-x-full"}`} style={{ left: tip ? hover.x - 272 : hover.x - 8, top: hover.y - 8 }}>{(tip ?? hoursTip)!(hover.name)}</div>
      )}
    </div>
  )
}

/** Horas de uma obra por work type, mais horas primeiro (hover das colunas de horas): uma linha por work type. */
function WorktypeTip({ name, worktypes }: { name: string; worktypes: Record<string, { regular: number; overtime: number }> }) {
  const rows = Object.entries(worktypes).map(([w, h]) => ({ w: w || "No work type", ...h, total: h.regular + h.overtime }))
    .filter(r => r.total > 0.005).sort((a, b) => b.total - a.total)
  const all = rows.reduce((t, r) => t + r.total, 0)
  return (
    <div className="w-max min-w-[320px] whitespace-nowrap rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1.5 truncate font-semibold">{name}</p>
      <table className="w-full">
        <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
          <tr>
            <th className="pb-1 text-left font-medium">Work type</th>
            <th className="pb-1 pl-5 text-right font-medium" style={{ color: COLORS.regular }}>Regular</th>
            <th className="pb-1 pl-5 text-right font-medium" style={{ color: COLORS.overtime }}>Overtime</th>
            <th className="pb-1 pl-5 text-right font-medium">Total</th>
            <th className="pb-1 pl-5 text-right font-medium">%</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(r => (
            <tr key={r.w} className="border-t border-border/50">
              <td className="py-1 pr-3">{r.w}</td>
              <td className="py-1 pl-5 text-right">{fmtH(r.regular)}</td>
              <td className="py-1 pl-5 text-right">{r.overtime > 0.005 ? fmtH(r.overtime) : "-"}</td>
              <td className="py-1 pl-5 text-right font-medium">{fmtH(r.total)}</td>
              <td className="py-1 pl-5 text-right text-muted-foreground">{pct(r.total, all)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ─── Building budget (EVM) ───────────────────────────────────────────────────

const toT = (iso: string) => Date.parse(iso + "T00:00:00Z")
const fromT = (t: number) => new Date(t).toISOString().slice(0, 10)

/** Etiqueta de linha do gráfico ("Limit", "Estimate"): x é a borda esquerda (ou o centro, com center), y o centro. */
function ChartTag({ x, y, text, color, center = false, maxX = Infinity }: {
  x: number; y: number; text: string; color: string; center?: boolean; maxX?: number
}) {
  // Largura estimada da fonte de 9 px em negrito, com folga dos dois lados.
  const w = text.length * 5.2 + 12
  // Centrada, a etiqueta não passa da borda direita do gráfico (maxX), senão é cortada.
  const left = center ? Math.min(x - w / 2, maxX - w) : x
  return (
    <g transform={`translate(${left}, ${y - 7.5})`}>
      {/* Cor maciça: 15% da cor sobre o fundo, sem transparência, para cobrir a linha. */}
      <rect width={w} height={15} rx={3} style={{ fill: `color-mix(in oklab, ${color} 15%, var(--background))`, stroke: `color-mix(in oklab, ${color} 40%, var(--background))` }} />
      <text x={w / 2} y={10.5} fontSize={9} fontWeight={600} textAnchor="middle" fill={color}>{text}</text>
    </g>
  )
}

/** Marca de supervisor ao lado do nome: as horas dele contam como as de todo mundo, só ganham destaque. */
function SupMark() {
  return <ShieldUser className="h-3 w-3 shrink-0 text-primary" aria-label="Supervisor" />
}

/** Tooltip da curva do prédio: valores do dia e, embaixo, o detalhe do prédio (antes texto fixo sob o gráfico). */
function BudgetTip({ active, payload, label, f, isSup }: {
  active?: boolean; payload?: { name: string; value: number | null; color: string }[]; label?: number | string; f: BuildingForecast
  isSup?: (name: string) => boolean
}) {
  if (!active || !payload?.length) return null
  // Quem trabalhou até a data do mouse: o gráfico é acumulado, então a lista também é.
  const upTo = label != null ? fromT(Number(label)) : ""
  const workers = (f.workers ?? []).map(w => {
    if (!w.days) return w
    const d = w.days.filter(x => x.date <= upTo)
    return { ...w, regular: d.reduce((s, x) => s + x.regular, 0), overtime: d.reduce((s, x) => s + x.overtime, 0) }
  }).filter(w => w.regular + w.overtime > 0.01).sort((a, b) => b.regular + b.overtime - (a.regular + a.overtime))
  return (
    <div className="w-80 -translate-y-full rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold">{label != null && day(fromT(Number(label)))}</p>
      {payload.filter(p => p.value != null).map(p => (
        <p key={p.name} className="flex justify-between gap-6"><span style={{ color: p.color }}>{p.name}</span><span className="tabular-nums">{fmtH(p.value!)}</span></p>
      ))}
      {/* Quem trabalhou no prédio, mais horas primeiro; os tipos excluídos no settings (Panels) já vêm fora. */}
      {workers.length > 0 && (
        <div className="mt-2 grid gap-0.5 border-t border-border pt-2">
          <p className="mb-0.5 text-muted-foreground">Who worked here until {day(upTo)}<Sep />{workers.length}</p>
          {/* Lista inteira com rolagem discreta; a roda do mouse sobre o gráfico rola esta lista (o tooltip não recebe o ponteiro). */}
          {/* Barra fina sem as setas: o global põe scrollbar-width thin em tudo, e aí o Chrome ignora o estilo webkit; aqui volta a auto (com !, porque a regra global fica fora das camadas do Tailwind) para ele valer. Encaixe nome a nome. */}
          <div data-workers-list className="grid max-h-36 snap-y snap-mandatory [scrollbar-color:auto]! [scrollbar-width:auto]! gap-0.5 overflow-y-auto pr-1.5 [&::-webkit-scrollbar]:w-0.5! [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-track]:bg-transparent">
          {workers.map(w => (
            <p key={w.employee} className="flex snap-start justify-between gap-3">
              <span className="flex min-w-0 items-center gap-1"><span className="truncate">{w.employee}</span>{isSup?.(w.employee) && <SupMark />}</span>
              <span className="shrink-0 tabular-nums">{fmtH(w.regular)}{w.overtime > 0 && <span className="text-red-500/70 dark:text-red-400/70"> + {fmtH(w.overtime)} OT</span>}</span>
            </p>
          ))}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Dias que o gráfico do prédio mostra: o fechamento de cada mês (Month) ou de cada
 * pay period (Pay period), nunca dia a dia. Os pontos especiais entram por fora:
 * o primeiro, hoje, o fim previsto e o último. Pay periods futuros seguem de 14 em 14 dias.
 */
function samplePoints(series: { date: string }[], g: Granularity, periods: InsightsPeriod[], extra: string[]) {
  const dates = new Set(series.map(p => p.date))
  const grid: string[] = []
  if (g === "month") {
    series.forEach((p, i) => { if (series[i + 1] && series[i + 1].date.slice(0, 7) !== p.date.slice(0, 7)) grid.push(p.date) })
  } else {
    const ends = periods.map(p => p.to).sort()
    const last = series[series.length - 1]?.date ?? ""
    let next = ends.at(-1)
    while (next && next < last) { next = fromT(toT(next) + 14 * 864e5); ends.push(next) }
    grid.push(...ends.filter(d => dates.has(d)))
  }
  const keep = new Set([...extra, ...grid])
  if (series.length) keep.add(series[0].date).add(series[series.length - 1].date)
  // grid: os fechamentos (mês ou pay period), que também são as datas escritas no eixo X.
  return { keep, grid }
}

/** Ícone com a leitura do gráfico do prédio: o que aconteceu e o que a estimativa diz. */
function ReadingTip({ lines }: { lines: string[] }) {
  return (
    <TooltipProvider delay={150}>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex cursor-help items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground" />}>
          <Lightbulb className="h-3.5 w-3.5" />Reading
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" className="max-w-none border border-border bg-popover px-3 py-2.5 text-popover-foreground shadow-md [&>:last-child]:hidden">
          <ul className="grid w-80 gap-1.5 text-xs leading-relaxed">
            {lines.map(l => <li key={l} className="flex gap-1.5"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />{l}</li>)}
          </ul>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

/** "Coppersmith at Canton, MA - Building 1": lote só com número vira "Building N". */
const buildingName = (b: { jobSite: string; lot: string; type?: string }) => `${b.jobSite} - ${/^\d+$/.test(b.lot) ? `${b.type || "Building"} ${b.lot}` : b.lot}`

/** Horas do prédio mês a mês, com a meta mensal constante: o orçamento em horas dividido pelos meses do prédio (WF-27). */
function monthlyOf(f: BuildingForecast) {
  const by = new Map<string, { regular: number; overtime: number }>()
  for (const w of f.workers ?? []) for (const d of w.days ?? []) {
    const k = d.date.slice(0, 7), t = by.get(k) ?? { regular: 0, overtime: 0 }
    t.regular += d.regular; t.overtime += d.overtime; by.set(k, t)
  }
  const ym = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1
  const first = ym(f.start), endM = ym(f.end)
  const last = Math.max(endM, ...[...by.keys()].map(k => ym(k + "-01")))
  const goal = f.budgetHours / (endM - first + 1)
  // Hora avulsa de antes do início do Forecast entra no primeiro mês, como na curva acumulada (WF-35).
  const before = { regular: 0, overtime: 0 }
  for (const [k, t] of by) if (ym(k + "-01") < first) { before.regular += t.regular; before.overtime += t.overtime }
  let used = 0
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const m = first + i, key = `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}`
    const own = by.get(key) ?? { regular: 0, overtime: 0 }
    const t = i === 0 ? { regular: own.regular + before.regular, overtime: own.overtime + before.overtime } : own
    used += t.regular + t.overtime
    return { name: `${MONTHS[m % 12]} ${String(Math.floor(m / 12)).slice(2)}`, ...t, ideal: m <= endM ? goal : undefined, used }
  })
}

/** Tooltip do modo By month: o mês contra a meta mensal e o acumulado até ele contra a meta total do prédio. */
function MonthTip({ active, payload, budget }: {
  active?: boolean; payload?: { payload: { name: string; regular: number; overtime: number; ideal?: number; used: number } }[]; budget: number
}) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload, total = r.regular + r.overtime
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold">{r.name}</p>
      <p className="flex justify-between gap-6"><span style={{ color: COLORS.regular }}>Regular</span><span className="tabular-nums">{fmtH(r.regular)}</span></p>
      <p className="flex justify-between gap-6"><span style={{ color: COLORS.overtime }}>Overtime</span><span className="tabular-nums">{fmtH(r.overtime)}</span></p>
      {r.ideal != null && <LimitRow label="Monthly limit" limit={r.ideal} total={total} />}
      <p className="mt-1 border-t border-border pt-1 text-muted-foreground">Total goal {fmtH(budget)}</p>
      <p className="text-muted-foreground">Used until {r.name} {fmtH(r.used)}<Sep />
        <span className={r.used > budget ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}>{pct(r.used, budget)}%</span>
      </p>
    </div>
  )
}

/** Dias úteis (seg a sex) de hoje até o fim previsto, os dois inclusive. */
// ponytail: sem calendário de feriados; entra se a conta precisar fechar no dia.
function workdaysUntil(end: string, today = new Date().toISOString().slice(0, 10)) {
  let n = 0
  for (let t = toT(today); t <= toT(end); t += 864e5) { const wd = new Date(t).getUTCDay(); if (wd > 0 && wd < 6) n++ }
  return n
}

/**
 * Quanto ainda cabe por dia útil até o fim previsto sem estourar a meta (WF-34). Pessoas em número
 * inteiro, arredondado para baixo: a equipe que cabe no orçamento, a 8 h por pessoa.
 */
function BudgetPace({ f }: { f: BuildingForecast }) {
  const days = workdaysUntil(f.end)
  const perDay = days ? f.remainingHours / days : 0
  const people = Math.floor(perDay / 8)
  // Orçamento estourado ou prazo vencido: os quatro blocos continuam, com o que não se aplica em branco.
  const none = f.remainingHours <= 0 || !days
  const items: [string, string, string?][] = [
    ["Budget left", f.remainingHours <= 0 ? "Used up" : fmtH(f.remainingHours)],
    ["Workdays left", days ? String(days) : "Overdue", days ? "Monday to Friday, until the expected end" : "The expected end date has passed"],
    ["Hours per day", none ? "-" : fmtH(perDay), "What fits per workday without going over the budget"],
    ["People per day", none ? "-" : people ? String(people) : "Less than 1", "Whole people at 8 h a day, rounded down to stay within the budget"]]
  return (
    <div className="flex w-36 shrink-0 flex-col gap-1.5 max-sm:order-first max-sm:grid max-sm:w-full max-sm:grid-cols-2">
      {items.map(([l, v, hint]) => (
        // Rótulo à esquerda em duas linhas (primeira palavra, depois o resto); valor à direita.
        <div key={l} title={hint} className="flex max-h-16 min-h-0 flex-1 items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-2.5 py-1">
          <p className="text-[11px] leading-tight text-muted-foreground">{l.slice(0, l.indexOf(" "))}<br />{l.slice(l.indexOf(" ") + 1)}</p>
          <p className="shrink-0 text-right text-sm font-semibold tabular-nums">{v}</p>
        </div>
      ))}
    </div>
  )
}

/** Work types que ficam de fora do orçamento do prédio, editados ali mesmo (WF-33). Grava no settings da página. */
function BudgetWorktypes({ building }: { building: BuildingView }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ["workforce-insights", "settings"], queryFn: workforceInsightsService.settings })
  const settingsKey = ["workforce-insights", "settings"]
  const save = useMutation({
    mutationKey: ["budget-worktypes"],
    // Grava só no vínculo deste prédio (WF-39); os outros prédios não mudam.
    // Fila única: cliques rápidos gravam na ordem, o último vence.
    scope: { id: "budget-worktypes" },
    mutationFn: (settings: InsightsSettings) => workforceInsightsService.saveSettings(settings),
    // O checkbox vira na hora; o gráfico só recarrega depois do último clique, senão cada
    // marcação esperava a página inteira recalcular.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ["budget-worktypes"] }) === 1) qc.invalidateQueries({ queryKey: ["workforce-insights"] })
    },
  })
  const toggle = (ignored: string[]) => {
    const settings = {
      ...data!.settings,
      links: data!.settings.links.map(l => l.forecastId === building.building.id ? { ...l, ignoredWorktypes: ignored } : l),
    }
    qc.setQueryData(settingsKey, { ...data!, settings })
    save.mutate(settings)
  }
  if (!data) return null
  const link = data.settings.links.find(l => l.forecastId === building.building.id)
  const ignored = link?.ignoredWorktypes ?? data.settings.ignoredWorktypes
  const off = new Set(ignored.map(w => w.toLowerCase()))
  // Só os work types do prédio aberto; um item por nome sem olhar maiúscula, como a API compara.
  const all = [...new Map((building.worktypes ?? []).map(w => [w.toLowerCase(), w])).values()].sort()
  return (
    <Popover>
      <PopoverTrigger render={<button type="button" className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:text-foreground" />}>
        <ListChecks className="h-3.5 w-3.5" />Work types
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        <p className="px-1 pb-1.5 text-xs text-muted-foreground">Work types logged on this building.</p>
        {/* Rolagem só em lista longa: a área de clique do checkbox passa da linha e já faria aparecer a barra. */}
        <div className={`grid gap-0.5 ${all.length > 8 ? "max-h-64 overflow-y-auto" : ""}`}>
          {all.map(w => (
            <label key={w} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs hover:bg-muted">
              <Checkbox checked={!off.has(w.toLowerCase())}
                onCheckedChange={on => toggle(on ? ignored.filter(x => x.toLowerCase() !== w.toLowerCase()) : [...ignored, w])} />
              {w}
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

type BudgetMode = "cumulative" | "monthly"

function BuildingBudget({ buildings, granularity, periods, isSup, canManage }: {
  buildings: BuildingView[]; granularity: Granularity; periods: InsightsPeriod[]; isSup?: (name: string) => boolean
  canManage: boolean
}) {
  const ready = buildings.filter(b => b.forecast)
  const [open, setOpen] = useState<string | null>(null)
  const [mode, setMode] = useState<BudgetMode>("cumulative")
  const [hover, setHover] = useState<Series | null>(null)
  const [chartH, setChartH] = useState(180)
  const [chartW, setChartW] = useState(Infinity)
  const openB = ready.find(b => b.building.id === open)
  const [big, setBig] = useState(false)
  useEffect(() => {
    if (!big) return
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setBig(false) }
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [big])
  const Icon = big ? Minimize2 : Maximize2
  return (
    // Expandido, o bloco vira um modal no meio da tela; Esc, o fundo ou o botão voltam.
    <>
    {big && <div className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm" onClick={() => setBig(false)} />}
    <div className={big ? "fixed left-1/2 top-1/2 z-50 h-[min(620px,85vh)] w-[min(1080px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-card shadow-2xl" : "h-full"}>
    {/* Escolhido um prédio, o bloco inteiro passa a detalhar só ele; o botão volta à lista. */}
    <Card className="h-full" after={
      <button type="button" onClick={() => setBig(!big)} aria-label={big ? "Collapse" : "Expand"} title={big ? "Collapse" : "Expand"}
        className="inline-flex text-muted-foreground/70 transition-colors hover:text-foreground">
        <Icon className="h-3.5 w-3.5" />
      </button>
    } title={<>
      {open && (
        <button type="button" onClick={() => setOpen(null)}
          className="mr-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-normal text-muted-foreground hover:bg-muted hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" />Back
        </button>
      )}
      {/* Aberto, o título passa a ser o prédio; o nome do gráfico desce para a linha de baixo. */}
      {openB ? <span className="truncate">{buildingName(openB.building)}</span>
        : <>Building Labor Budget<Scope>Select a Building</Scope></>}
    </>}
      help={{
        what: "Hours of everyone who worked on each Forecast building, added up since its start date in the Forecast, against its labor budget. The budget is turned into hours with the workers' rates, so no money is shown.",
        items: [
          { label: "Goal", color: COLORS.planned, text: "The budget spread evenly from the start date in the Forecast to the expected end date." },
          { label: "Accumulated hours", color: COLORS.regular, text: "Hours worked on the building, added up day by day." },
          { label: "Estimated hours", color: COLORS.projected, text: "The average pace so far carried forward from today's line: up to the expected end date or, when the building is late, for as many days as it is late (60 at most)." },
          { label: "Limit", color: COLORS.overtime, text: "The budget. Anything above it is shaded red." },
        ],
        note: "Work types left out in the settings (e.g. Panels) are cut only here; the Work types button picks them among the ones logged on the buildings. By month shows the hours of each month against the budget split evenly across the months of the building. Someone without a pay rate counts at the average rate of the others. The period filter does not apply: the curve starts on the Forecast start date (or on the first hours logged, when the Forecast has none), hours logged before it count on that first day, and a dashed line marks each new year. Below the buttons, what still fits per workday until the expected end without going over the budget.",
        action: "Click a building to see only its curve. Back returns to the list. Switch between Cumulative and By month at the top of the chart.",
      }}>
      {ready.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">No building has hours yet. Link the buildings to their QB Time job sites in the settings.</p>
      ) : (
        <div className={open ? "flex h-full min-h-0 flex-col" : "grid h-full grid-cols-[minmax(0,1fr)] content-start gap-0.5 overflow-y-auto"}>
          {ready.filter(b => !open || b.building.id === open).map(b => {
            const f = b.forecast!
            const isOpen = open === b.building.id
            // Eixo de tempo de verdade (não categoria): a data de fim entra como ponto próprio,
            // e a meta é uma reta do primeiro ponto até ela, sem dobrar na semana seguinte.
            const endT = toT(f.end)
            const proj = f.series.filter(p => p.projected != null)
            const { keep, grid } = samplePoints(f.series, granularity, periods, proj.length > 1 ? [proj[0].date] : [])
            // Toda data de fechamento vira legenda do eixo; se não couber, uma a cada tantas, sem pular de forma irregular.
            const step = Math.max(1, Math.ceil(grid.length / Math.max(1, Math.floor((chartW - 60) / 42))))
            const ticks = grid.filter((_, i) => i % step === 0).map(toT)
            // O último dia (fim da estimativa) também leva data; se ficar colado na data anterior do eixo, toma o lugar dela.
            const lastT = toT(f.series[f.series.length - 1].date)
            if (ticks.at(-1) !== lastT) {
              const pxPerMs = (chartW - 60) / Math.max(1, lastT - toT(f.series[0].date))
              if (ticks.length && (lastT - ticks[ticks.length - 1]) * pxPerMs < 42) ticks.pop()
              ticks.push(lastT)
            }
            const data = [
              ...f.series.filter(p => p.date !== f.end && keep.has(p.date)).map(p => ({ ...p, t: toT(p.date), planned: p.date < f.end ? p.planned : null })),
              { ...(f.series.find(p => p.date === f.end) ?? { actual: null, projected: null }), date: f.end, t: endT, planned: f.budgetHours },
            ].sort((a, b) => a.t - b.t)
            const tMin = data[0].t, tMax = data[data.length - 1].t
            // Onde a projeção começa (hoje): separa o que já aconteceu do que é estimativa.
            const nowPoint = proj.length > 1 ? toT(proj[0].date) : undefined
            const yMax = Math.ceil(Math.max(f.budgetHours, f.projectedHours) * 1.05)
            // Virada de ano colada no Estimate: a etiqueta do ano sobe uma linha (a linha dela estica até lá), para não ficarem lado a lado.
            const years = Array.from({ length: new Date(tMax).getUTCFullYear() - new Date(tMin).getUTCFullYear() }, (_, i) => new Date(tMin).getUTCFullYear() + 1 + i)
            const pxPerMs = (chartW - 46) / Math.max(1, tMax - tMin)
            const raised = new Set(years.filter(y => nowPoint != null && Math.abs(toT(y + "-01-01") - nowPoint) * pxPerMs < 52))
            return (
              <div key={b.building.id} className={isOpen ? "flex min-h-0 flex-1 flex-col px-1.5 py-1" : ""}>
                {isOpen ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 items-center rounded-md border border-border p-0.5 text-xs" role="group" aria-label="Chart mode">
                        {([["cumulative", "Cumulative"], ["monthly", "By month"]] as const).map(([v, l]) => (
                          <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}
                            className={`h-full rounded px-2 ${mode === v ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{l}</button>
                        ))}
                      </div>
                      {canManage && <BudgetWorktypes building={b} />}
                    </div>
                    {mode === "cumulative" && <ReadingTip lines={interpret({ status: b.building.status.toLowerCase(), end: f.end, today: new Date().toISOString().slice(0, 10), budgetHours: f.budgetHours, exceedsOn: f.exceedsOn, series: f.series })} />}
                  </div>
                ) : (
                  <button type="button" onClick={() => setOpen(b.building.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-left text-xs font-medium hover:border-primary/40 hover:bg-primary/10">
                    <span className="truncate">{buildingName(b.building)}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                )}
                {/* Gráfico à esquerda, coluna de métricas do ritmo à direita (WF-34). */}
                {isOpen && (
                <div className="mt-2 flex min-h-0 flex-1 gap-3 border-t border-border pt-2 max-sm:flex-col">
                {isOpen && mode === "monthly" && (() => {
                  const rows = monthlyOf(f)
                  return (
                    <div className="min-h-0 min-w-0 flex-1">
                      <StackedBars data={rows} hover={hover} setHover={setHover} tooltip={<MonthTip budget={f.budgetHours} />}
                        dividers={rows.filter((r, i) => i > 0 && r.name.startsWith("Jan ")).map(r => ({ at: r.name, label: "20" + r.name.slice(4) }))} />
                    </div>
                  )
                })()}
                {isOpen && mode === "cumulative" && (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div ref={el => { if (el) { setChartH(el.clientHeight); setChartW(el.clientWidth) } }} className={`min-h-0 flex-1 ${axis}`}
                      onWheel={e => {
                        // Um nome por giro da roda: avança a altura de uma linha, na direção do giro.
                        const list = e.currentTarget.querySelector<HTMLElement>("[data-workers-list]")
                        const row = list?.firstElementChild as HTMLElement | null
                        if (list && row) list.scrollBy({ top: Math.sign(e.deltaY) * (row.offsetHeight + 2) })
                      }}>
                      <ResponsiveContainer width="100%" height="100%">
                        {/* A meta sobe de zero até o orçamento na data estimada de fim e para ali, marcada por uma bolinha. */}
                        <LineChart accessibilityLayer={false} data={data} margin={{ top: raised.size ? 42 : 24, right: 6, left: 0, bottom: 0 }}>
                          <XAxis dataKey="t" type="number" scale="time" domain={[tMin, tMax]} ticks={ticks} interval={0} axisLine={false} tickLine={false}
                            // A última data encosta na borda direita: alinhada pelo fim, para não ser cortada.
                            tick={(p: { x: string | number; y: string | number; payload: { value: unknown } }) => (
                              <text x={p.x} y={p.y} dy={10} fontSize={10} fill="var(--muted-foreground)" textAnchor={Number(p.payload.value) === lastT ? "end" : "middle"}>{day(fromT(Number(p.payload.value)))}</text>
                            )} />
                          <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} width={40} tickFormatter={(v: number) => v.toLocaleString("en-US")}
                            domain={[0, yMax]} />
                          <RechartsTooltip animationDuration={ANIM} content={<BudgetTip f={f} isSup={isSup} />} allowEscapeViewBox={{ x: false, y: true }} position={{ y: chartH }} />
                          {/* Acima do limite, o fundo fica levemente avermelhado. */}
                          <ReferenceArea y1={f.budgetHours} y2={yMax} fill={COLORS.overtime} fillOpacity={0.05} ifOverflow="hidden" />
                          <ReferenceLine y={f.budgetHours} stroke={COLORS.overtime} strokeDasharray="2 3" strokeOpacity={0.5} />
                          {/* A etiqueta vai numa linha invisível à parte, acima de todas as outras camadas. */}
                          <ReferenceLine zIndex={1100} y={f.budgetHours} stroke="none"
                            label={(p: { viewBox?: { x?: number; y?: number } }) => <ChartTag x={p.viewBox?.x ?? 0} y={p.viewBox?.y ?? 0} text="Limit" color={COLORS.overtime} />} />
                          {/* Virada do ano: linha vertical com o ano novo (WF-36). */}
                          {years.map(y => (
                            <ReferenceLine key={y} zIndex={1100} x={toT(y + "-01-01")} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeOpacity={0.6}
                              label={(p: { viewBox?: { x?: number; y?: number } }) => {
                                const x = p.viewBox?.x ?? 0, top = p.viewBox?.y ?? 0
                                if (!raised.has(y)) return <ChartTag center maxX={chartW} x={x} y={top - 10} text={String(y)} color={COLORS.planned} />
                                return (
                                  <g>
                                    <line x1={x} x2={x} y1={top - 28} y2={top} stroke="var(--muted-foreground)" strokeDasharray="3 3" strokeOpacity={0.6} />
                                    <ChartTag center maxX={chartW} x={x} y={top - 28} text={String(y)} color={COLORS.planned} />
                                  </g>
                                )
                              }} />
                          ))}
                          {nowPoint && (
                            <ReferenceLine zIndex={1100} x={nowPoint} stroke={COLORS.projected} strokeDasharray="3 3" strokeOpacity={0.8}
                              label={(p: { viewBox?: { x?: number; y?: number } }) => <ChartTag center maxX={chartW} x={p.viewBox?.x ?? 0} y={(p.viewBox?.y ?? 0) - 10} text="Estimate" color={COLORS.projected} />} />
                          )}
                          {(
                            <ReferenceDot zIndex={1100} x={endT} y={f.budgetHours} r={4} fill={COLORS.planned} stroke="var(--popover)" strokeWidth={1.5}
                              label={{ value: b.endSource === "manual" ? "Expected end · Manual" : "Expected end", fontSize: 10, fill: "var(--foreground)",
                                // Perto da borda direita o rótulo vai para a esquerda da bolinha, senão é cortado.
                                position: (endT - tMin) > (tMax - tMin) * 0.7 ? "left" : "top" }} />
                          )}
                          {/* Meta: a informação principal, sólida e por cima das outras linhas. */}
                          <Line zIndex={1000} animationDuration={ANIM} type="linear" dataKey="planned" name="Goal" stroke={COLORS.planned} strokeWidth={2} dot={false} />
                          <Line animationDuration={ANIM} type="monotone" dataKey="actual" name="Accumulated hours" stroke={COLORS.regular} strokeWidth={2} dot={false} connectNulls />
                          <Line animationDuration={ANIM} type="linear" dataKey="projected" name="Estimated hours" stroke={COLORS.projected} strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
                <BudgetPace f={f} />
                </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Card>
    </div>
    </>
  )
}

// ─── Page ────────────────────────────────────────────────────────────────────

function Filter({ label, icon: Icon, value, options, onChange, width = 150 }: {
  label: string; icon: React.ElementType; value: string; options: { value: string; label: string }[]
  onChange: (v: string) => void; width?: number
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
      <Select value={value} onValueChange={v => v && onChange(v)}>
        <SelectTrigger className="h-8 gap-1.5 text-sm" style={{ width }}>
          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="flex-1 truncate text-left">{options.find(o => o.value === value)?.label}</span>
        </SelectTrigger>
        <SelectContent className="max-h-64">
          {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

type Part = {
  label: string; icon?: React.ElementType; value: string
  options: { value: string; label: React.ReactNode }[]; onChange: (v: string) => void
}

/** Seletores colados: um título em cima de cada um, borda arredondada só no começo e no fim. */
function JoinedFilter({ parts }: { parts: Part[] }) {
  return (
    <div className="flex items-end">
      {parts.map((p, i) => {
        const Icon = p.icon
        // Uma linha só entre os blocos: o do meio não tem borda lateral (as pontas fazem a divisão);
        // com dois blocos, o último dispensa a borda esquerda.
        const last = i === parts.length - 1
        const edge = parts.length === 1 ? "rounded-lg"
          : i === 0 ? "rounded-l-lg rounded-r-none"
          : last ? `rounded-r-lg rounded-l-none ${parts.length === 2 ? "border-l-0" : ""}`
          : "rounded-none border-x-0"
        return (
          <div key={p.label} className="flex flex-col gap-1">
            <span className="px-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{p.label}</span>
            <Select value={p.value} onValueChange={v => v && p.onChange(v)}>
              <SelectTrigger className={`h-8 w-auto gap-1.5 text-sm focus-visible:z-10 ${edge}`}>
                {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                <span className="whitespace-nowrap text-left">{p.options.find(o => o.value === p.value)?.label}</span>
              </SelectTrigger>
              <SelectContent className="max-h-64 w-max min-w-(--anchor-width) [&_[data-slot=select-scroll-up-button]]:hidden" alignItemWithTrigger={false} align="start">
                {/* "All" fica preso no topo enquanto a lista rola: top-1 é o respiro da lista,
                    para ele não subir; a sombra cobre esse respiro, e a seta de rolar para
                    cima sai porque ficaria por cima dele. */}
                {p.options.map(o => (
                  <SelectItem key={o.value} value={o.value} className={o.value === ALL ? "sticky top-1 z-20 mb-1 rounded-b-none border-b border-border bg-popover shadow-[0_-4px_0_var(--popover)]" : ""}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )
      })}
    </div>
  )
}

/** Filtro do Overtime Ranking pelos supervisores marcados no settings (WF-30). */
function SupFilter({ value, onChange }: { value: "all" | "sup" | "crew"; onChange: (v: "all" | "sup" | "crew") => void }) {
  const options = [{ value: "all", label: "Everyone" }, { value: "sup", label: "Supervisors" }, { value: "crew", label: "Not supervisors" }] as const
  return (
    <Select value={value} onValueChange={v => v && onChange(v as typeof value)}>
      <SelectTrigger size="sm" className="h-7 gap-1.5 text-xs" aria-label="Supervisor filter">
        <ShieldUser className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="whitespace-nowrap">{options.find(o => o.value === value)?.label}</span>
      </SelectTrigger>
      <SelectContent>
        {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

const sumBy = <T,>(rows: T[], key: (r: T) => string) => {
  const out = new Map<string, { name: string; regular: number; overtime: number }>()
  for (const r of rows as (T & { regular: number; overtime: number })[]) {
    const k = key(r)
    const o = out.get(k) ?? { name: k, regular: 0, overtime: 0 }
    o.regular += r.regular
    o.overtime += r.overtime
    out.set(k, o)
  }
  return [...out.values()]
}

export default function WorkforceProductivityPage() {
  const params = useSearchParams()
  const raw = (params.get("company") ?? "framing").toLowerCase()
  const company = raw === "hvac" || raw === "pcg" ? raw : "framing"
  const { canEdit } = usePermission()
  const [year, setYear] = useState(YEAR)
  const [granularity, setGranularity] = useState<Granularity>("month")
  const [period, setPeriod] = useState(ALL)
  const [obraType, setObraType] = useState<ObraType>("all")
  // Cliente e job site recortam a página inteira (gráfico, KPIs, tabelas); vazio = todos.
  const [client, setClient] = useState(ALL)
  const [jobsite, setJobsite] = useState(ALL)
  // Obra (lote ou prédio) do job site escolhido (WF-24).
  const [lot, setLot] = useState(ALL)
  // Overtime Ranking: todos, só supervisores ou só quem não é (WF-30).
  const [supFilter, setSupFilter] = useState<"all" | "sup" | "crew">("all")
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Pessoa aberta nas semanas (WF-16): barras por semana com a linha das 40 h e o "o que aconteceu?".
  const [weeksOf, setWeeksOf] = useState<string | null>(null)

  const allYears = Array.from({ length: YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i)
  const queries = useQueries({
    queries: (granularity === "month" ? [year] : allYears).map(y => ({
      queryKey: ["workforce-insights", "overview", company, y, granularity, client, jobsite, lot],
      queryFn: () => workforceInsightsService.overview(company, y, granularity, client === ALL ? "" : client, jobsite === ALL ? "" : jobsite, lot === ALL ? "" : lot),
    })),
  })
  const isLoading = queries.some(q => q.isLoading)
  // O pay period que cruza a virada do ano vem nos dois anos: entra uma vez só.
  const overview = useMemo(() => {
    const seen = new Set<string>()
    const out = { periods: [] as InsightsPeriod[], obras: [] as ObraHours[], employees: [] as EmployeeHours[], sites: [] as SiteOption[], lots: [] as string[], capacity: [] as PeriodCapacity[] }
    const siteSeen = new Set<string>()
    for (const q of queries) {
      if (!q.data) continue
      for (const so of q.data.sites ?? []) {
        const k = so.client + "|" + so.jobsite
        if (!siteSeen.has(k)) { siteSeen.add(k); out.sites.push(so) }
      }
      const fresh = new Set(q.data.periods.map(p => p.key).filter(k => !seen.has(k)))
      out.periods.push(...q.data.periods.filter(p => fresh.has(p.key)))
      out.obras.push(...q.data.obras.filter(o => fresh.has(o.period)))
      out.employees.push(...q.data.employees.filter(e => fresh.has(e.period)))
      fresh.forEach(k => seen.add(k))
      out.lots = [...new Set([...out.lots, ...(q.data.lots ?? [])])].sort()
      out.capacity.push(...(q.data.capacity ?? []).filter(c => fresh.has(c.period)))
    }
    out.periods.sort((a, b) => a.from.localeCompare(b.from))
    return out
  }, [queries.map(q => q.dataUpdatedAt).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  // Supervisores marcados no settings: só para destacar o nome onde aparecem horas por pessoa.
  const { data: settingsView } = useQuery({ queryKey: ["workforce-insights", "settings"], queryFn: workforceInsightsService.settings })
  const supSet = useMemo(() => new Set((settingsView?.settings.supervisors ?? []).map(n => n.trim().toLowerCase())), [settingsView])
  const isSup = (name: string) => supSet.has(name.trim().toLowerCase())
  const { data: buildings = [] } = useQuery({
    queryKey: ["workforce-insights", "buildings"],
    queryFn: () => workforceInsightsService.buildings(),
    placeholderData: prev => prev,
    enabled: company === "framing",
  })

  const periods = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return (overview?.periods ?? []).filter(p => p.from <= today)
  }, [overview])
  const inPeriod = (r: { period: string }) => period === ALL || r.period === period
  const obras = useMemo(() => (overview?.obras ?? []).filter(o =>
    obraType === "all" || (obraType === "building" ? o.isBuilding : !o.isBuilding)), [overview, obraType])
  // Pessoas no mesmo recorte das obras (Type): KPIs, ranking e gráfico somam a mesma base.
  const people = useMemo(() => (overview?.employees ?? []).filter(e =>
    obraType === "all" || (obraType === "building" ? e.isBuilding : !e.isBuilding)), [overview, obraType])

  const scopedPeople = people.filter(inPeriod)
  const reg = scopedPeople.reduce((s, e) => s + e.regular, 0)
  const ot = scopedPeople.reduce((s, e) => s + e.overtime, 0)
  const withOt = new Set(scopedPeople.filter(e => e.overtime > 0.01).map(e => e.employee)).size
  const headcount = new Set(scopedPeople.map(e => e.employee)).size

  // Overtime contra o período anterior (WF-15).
  const prevKey = period !== ALL ? periods[periods.findIndex(p => p.key === period) - 1]?.key : undefined
  const prevShare = (() => {
    if (!prevKey) return null
    const rows = people.filter(e => e.period === prevKey)
    const r = rows.reduce((s, e) => s + e.regular, 0), o = rows.reduce((s, e) => s + e.overtime, 0)
    return r + o > 0 ? pct(o, r + o) : null
  })()

  const label = (k: string) => {
    const p = periods.find(x => x.key === k)
    return p ? periodShort(p, granularity) : k
  }
  const longLabel = (k: string) => {
    const p = periods.find(x => x.key === k)
    return p ? <PeriodName p={p} g={granularity} /> : k
  }
  // Limite sem overtime (WF-23): 8 h por dia útil em que cada pessoa lançou hora (pessoa-dia vem da API, no filtro Type).
  const capacity = new Map(overview.capacity.map(c => [c.period, obraType === "all" ? c.all : obraType === "building" ? c.building : c.house]))
  const obraSeries = periods.map(p => {
    const rows = obras.filter(o => o.period === p.key)
    const headcount = new Set(people.filter(e => e.period === p.key).map(e => e.employee)).size
    const days = capacity.get(p.key)
    return {
      name: label(p.key), key: p.key, regular: rows.reduce((s, o) => s + o.regular, 0), overtime: rows.reduce((s, o) => s + o.overtime, 0),
      ideal: days != null ? days * 8 : undefined, people: headcount,
    }
  }).map((p, i, all) => {
    const prev = all[i - 1]
    const prevTotal = prev ? prev.regular + prev.overtime : 0
    return { ...p, prevName: prev?.name, prevShare: prevTotal > 0 ? pct(prev.overtime, prevTotal) : null }
  })
  const obraName = (o: ObraHours) => (o.lot ? `${o.jobsite} · ${o.lot}` : o.jobsite)
  const topObras = sumBy(obras.filter(inPeriod), obraName).sort((a, b) => b.regular - a.regular).slice(0, 10)
  // Work types de cada obra no período, somados, para o hover das horas da tabela.
  const worktypesOf = (name: string) => {
    const out: Record<string, { regular: number; overtime: number }> = {}
    for (const o of obras) {
      if (!inPeriod(o) || obraName(o) !== name) continue
      for (const [w, h] of Object.entries(o.worktypes ?? {})) {
        const t = (out[w] ??= { regular: 0, overtime: 0 })
        t.regular += h.regular; t.overtime += h.overtime
      }
    }
    return out
  }
  const ranking = sumBy(scopedPeople, (e: EmployeeHours) => e.employee)
    .filter(r => supFilter === "all" || isSup(r.name) === (supFilter === "sup"))
    .sort((a, b) => b.overtime - a.overtime || b.regular - a.regular)
  // Período em destaque: o escolhido ou, no ano todo, o último.
  const focusKey = period !== ALL ? period : periods.at(-1)?.key
  const focusName = focusKey ? label(focusKey) : undefined
  // Fatia de overtime de cada funcionário em cada período, para o hover do ranking.
  const trends = useMemo(() => {
    const by = new Map<string, { regular: number; overtime: number }>()
    for (const e of people) {
      const k = e.employee + "|" + e.period, t = by.get(k) ?? { regular: 0, overtime: 0 }
      t.regular += e.regular; t.overtime += e.overtime; by.set(k, t)
    }
    // Com um período escolhido, a curva para nele: o que vem depois ainda não aconteceu.
    const upTo = period === ALL ? periods : periods.slice(0, periods.findIndex(p => p.key === period) + 1)
    const out = new Map<string, Trend>()
    for (const name of new Set(people.map(e => e.employee))) {
      out.set(name, upTo.map(p => {
        const t = by.get(name + "|" + p.key), tot = t ? t.regular + t.overtime : 0
        return { name: label(p.key), share: tot > 0 ? pct(t!.overtime, tot) : null }
      }))
    }
    return out
  }, [periods, people, period]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <PageSkeleton />

  const periodOptions = [{ value: ALL, label: granularity === "month" ? `All of ${year}` : "All pay periods" }, ...periods.map(p => ({ value: p.key, label: longLabel(p.key) }))]
  const scopeLabel = period === ALL ? (granularity === "month" ? `${year}` : "All pay periods") : longLabel(period)
  const years = Array.from({ length: YEAR - FIRST_YEAR + 1 }, (_, i) => String(FIRST_YEAR + i))
  const typeLabel = obraType === "building" ? "Buildings" : obraType === "house" ? "Houses" : "All job sites"

  const topCard = (
    <Card title={<>Job Sites with the Most Hours<Scope>{scopeLabel}</Scope></>}
      help={{
        what: `The ten job sites with the most regular hours in the chosen period, for ${typeLabel.toLowerCase()}, most regular hours first.`,
        items: [
          { label: "Total", text: "Regular plus overtime." },
          { label: "Regular", color: COLORS.regular, text: "Hours within the weekly 40 h." },
          { label: "Overtime", color: COLORS.overtime, text: "Hours worked past 40 in the week (Sunday to Saturday), as in QuickBooks Time." },
          { label: "OT %", text: "Share of the job site's hours that were overtime." },
        ],
        note: "Hours logged at a job site without a lot are spread across its lots. Hover the hours to see them by work type.",
        action: "Click a column title to sort; click again to flip, and once more to go back.",
      }}>
      {topObras.length === 0 ? (
        <p className="py-8 text-center text-xs text-muted-foreground">No hours in this period.</p>
      ) : (
        <HoursTable label="Job site" rows={topObras} defaultSort="regular" hoursTip={name => <WorktypeTip name={name} worktypes={worktypesOf(name)} />} />
      )}
    </Card>
  )

  return (
    // Toda mudança visual da página leva meio segundo; os gráficos seguem a mesma duração.
    <div className="flex h-full flex-col gap-3 max-xl:overflow-y-auto max-xl:pr-1 [&_*]:transition-[color,background-color,border-color,opacity,fill,fill-opacity,stroke,box-shadow,transform,width] [&_*]:duration-500 [&_*]:ease-out">
      <div className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="flex items-center text-xl font-semibold tracking-tight">Workforce Productivity<Scope>{company === "framing" ? "Framing" : company.toUpperCase()}</Scope></h1>
          <p className="text-sm text-muted-foreground">Hours, overtime and labor budget from QB Time</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <JoinedFilter parts={[
            { label: "Period", icon: Calendar, value: granularity,
              options: [{ value: "month", label: "Month" }, { value: "payperiod", label: "Pay period" }],
              onChange: v => { setGranularity(v as Granularity); setPeriod(ALL) } },
            ...(granularity === "month"
              ? [{ label: "Year", value: String(year), options: years.map(y => ({ value: y, label: y })),
                   onChange: (v: string) => { setYear(Number(v)); setPeriod(ALL) } }]
              : []),
            { label: granularity === "month" ? "Month" : "Pay period", value: period,
              options: periodOptions, onChange: setPeriod },
          ]} />
          <JoinedFilter parts={[
            { label: "Client", icon: Users, value: client,
              options: [{ value: ALL, label: "All clients" }, ...[...new Set(overview.sites.map(x => x.client).filter(Boolean))].sort().map(c => ({ value: c, label: c }))],
              onChange: v => { setClient(v); setJobsite(ALL); setLot(ALL); setPeriod(ALL) } },
            { label: "Job site", value: jobsite,
              options: [{ value: ALL, label: "All job sites" }, ...[...new Set(overview.sites.filter(x => client === ALL || x.client === client).map(x => x.jobsite))].sort().map(j => ({ value: j, label: j }))],
              onChange: v => { setJobsite(v); setLot(ALL); setPeriod(ALL) } },
            ...(jobsite !== ALL && overview.lots.length > 0
              ? [{ label: "Lot", value: lot,
                   options: [{ value: ALL, label: "All lots" }, ...overview.lots.map(l => ({ value: l, label: l }))],
                   onChange: (v: string) => { setLot(v); setPeriod(ALL) } }]
              : []),
          ]} />
          <Filter label="Type" icon={Layers} value={obraType} width={140}
            options={[{ value: "all", label: "All job sites" }, { value: "building", label: "Buildings" }, { value: "house", label: "Houses" }]}
            onChange={v => setObraType(v as ObraType)} />
          {canEdit("workforce") && (
            <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Workforce settings" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Clock} label={<>Hours<Scope>{scopeLabel}</Scope></>} value={fmtH(reg + ot)} sub={`${headcount} employees`} />
        {/* Regular e Overtime são a mesma conta (as horas) dividida em duas: blocos colados, uma linha só entre eles. */}
        <div className="col-span-2 grid grid-cols-2 max-lg:order-last">
          <Kpi icon={Users} label="Regular" value={fmtH(reg)} sub={`${pct(reg, reg + ot)}% of the hours`} className="rounded-r-none" />
          <Kpi icon={AlarmClockPlus} label="Overtime" value={fmtH(ot)} tone={ot > 0 ? "red" : undefined} className="rounded-l-none border-l-0"
            sub={`${pct(ot, reg + ot)}% of the hours`}
            extra={prevShare != null && reg + ot > 0 && (() => {
              // Variação da fatia de overtime contra o período anterior, em pontos (como no tooltip do gráfico).
              const change = pct(ot, reg + ot) - prevShare
              return (
                <span className={`inline-flex items-center gap-1 ${change > 0 ? "text-red-600 dark:text-red-400" : change < 0 ? "text-emerald-600 dark:text-emerald-400" : ""}`}>
                  {change > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  {change > 0 ? "+" : ""}{change}% vs {prevKey && label(prevKey)}
                </span>
              )
            })()} />
        </div>
        <Kpi icon={Flame} label="Employees with overtime" value={String(withOt)} sub={`of ${headcount} · ${pct(withOt, headcount)}% of the employees`} />
      </div>

      {/* Hours by Month mais largo que a tabela (WF-25). Sem o orçamento do prédio (HVAC, PCG) ele fica com a linha toda e as duas tabelas descem lado a lado. */}
      <div className={`grid gap-3 max-xl:auto-rows-[24rem] xl:min-h-0 xl:flex-1 ${company === "framing" ? "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}>
        <StackedCard title={`Hours by ${granularity === "month" ? "Month" : "Pay Period"}`}
          help={{
            what: `Hours worked on ${typeLabel.toLowerCase()} each ${granularity === "month" ? "month" : "pay period"}, split into regular and overtime.`,
            items: [
              { label: "Regular", color: COLORS.regular, text: "Monday to Friday hours up to 40 h in the week." },
              { label: "Overtime", color: COLORS.overtime, text: "Hours worked past 40 in the week (Sunday to Saturday), as in QuickBooks Time." },
            ],
            note: "Every work type counts here; the ones left out in the settings only leave the building labor budget. Same rule as QuickBooks Time: the week runs Sunday to Saturday and overtime is every hour worked past 40 in the week, weekends included as normal days. Time off (Sick, Holiday) and unpaid lunch do not count; paid breaks do. The dashed line is the no-overtime limit: 8 h for every weekday each person logged hours in the period.",
            action: "Hover a bar for the overtime share and how it moved from the period before. Click it to filter the page by that period.",
          }}
          data={obraSeries} highlight={focusName} onPick={name => {
            const p = obraSeries.find(s => s.name === name)
            if (p) setPeriod(p.key)
          }} />
        {company === "framing" && topCard}
      </div>

      {/* Mesma divisão de largura da linha de cima na Framing (orçamento do prédio largo, ranking estreito). */}
      <div className={`grid gap-3 max-xl:auto-rows-[26rem] xl:min-h-0 xl:flex-1 ${company === "framing" ? "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "xl:grid-cols-2"}`}>
        {company === "framing" ? <BuildingBudget buildings={buildings} granularity={granularity} periods={periods} isSup={isSup} canManage={canEdit("workforce")} /> : topCard}
        <Card title={<>Overtime Ranking<Scope>{scopeLabel}</Scope></>} className="h-full"
          right={<SupFilter value={supFilter} onChange={setSupFilter} />}
          help={{
            what: "Every employee with hours in the chosen period, most overtime first.",
            items: [
              { label: "Total", text: "Regular plus overtime." },
              { label: "Regular", color: COLORS.regular, text: "Hours within the weekly 40 h." },
              { label: "Overtime", color: COLORS.overtime, text: "Hours worked past 40 in the week (Sunday to Saturday), as in QuickBooks Time." },
              { label: "OT %", text: "Share of the employee's hours that were overtime." },
              { label: "Shield", text: "Supervisor, as marked in the settings. Their hours count like anyone else's." },
            ],
            action: "Hover a row for the overtime share period by period; click it for the weeks over 40 h and what happened. Click a column title to sort.",
          }}>
          {ranking.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">No hours in this period.</p>
          ) : (
            <HoursTable label="Employee" rows={ranking} defaultSort="overtime" isSup={isSup} onPick={setWeeksOf} tip={name => <RankTip active payload={[{ payload: ranking.find(x => x.name === name)! }]} trends={trends} highlight={period === ALL ? undefined : focusName} supervisor={isSup(name)} />} />
          )}
        </Card>
      </div>

      {company === "framing" && buildings.length > 0 && buildings.every(b => !b.forecast) && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <TriangleAlert className="h-3.5 w-3.5" />Link the buildings to their QB Time job sites in the settings to see the budgets.
        </p>
      )}

      <WorkforceSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <EmployeeWeeksDialog company={company} year={year} employee={weeksOf} supervisor={!!weeksOf && isSup(weeksOf)}
        canEdit={canEdit("workforce")} onClose={() => setWeeksOf(null)} />
    </div>
  )
}
