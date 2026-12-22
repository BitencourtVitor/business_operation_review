import type { AllocationPeriod, MachineStatus } from "@/services/machines.service"

// Cores do Premium Machines (MapControls.tsx): quem já usa um sistema reconhece
// o estado no outro sem ler a legenda.
export const STATUS: Record<MachineStatus, { label: string; dot: string; hex: string }> = {
  allocated: { label: "Allocated", dot: "bg-emerald-500", hex: "#10b981" },
  exceeded: { label: "Exceeded", dot: "bg-red-500", hex: "#ef4444" },
  available: { label: "Available", dot: "bg-slate-400", hex: "#94a3b8" },
  maintenance: { label: "Maintenance", dot: "bg-orange-500", hex: "#f97316" },
  in_transit: { label: "In transit", dot: "bg-purple-500", hex: "#a855f7" },
  scheduled: { label: "Scheduled", dot: "bg-blue-500", hex: "#3b82f6" },
}

/** Estado mostrado de uma máquina: a alugada que ficou livre já voltou ao fornecedor ("Devolvida" no Machines). */
export function statusOf(m: { currentStatus: MachineStatus; ownershipType: string }) {
  return m.currentStatus === "available" && m.ownershipType === "rented"
    ? { label: "Returned", dot: "bg-zinc-300 dark:bg-zinc-600", hex: "#d4d4d8" }
    : STATUS[m.currentStatus]
}

/** Cor da barra no calendário: o tipo do período e, na obra, se passou do planejado. */
export function periodTone(p: AllocationPeriod) {
  if (p.kind === "maintenance") return { label: "Maintenance", cls: "bg-orange-500/80" }
  if (p.kind === "transit") return { label: "In transit", cls: "bg-purple-500/80" }
  if (p.status === "exceeded" || p.daysExceeded > 0) return { label: "Exceeded", cls: "bg-red-500/80" }
  if (p.status === "scheduled") return { label: "Scheduled", cls: "bg-blue-500/70" }
  if (p.status === "finished") return { label: "Finished", cls: "bg-indigo-500/60" }
  return { label: "In use", cls: "bg-emerald-500/80" }
}

/** Cor de um dia: na obra, só o dia depois do fim planejado conta como excedido (como no Machines). */
export function dayTone(p: AllocationPeriod, day: string) {
  if (p.kind !== "allocation" || p.status === "scheduled") return periodTone(p)
  if (p.plannedEnd && day > p.plannedEnd) return { label: "Exceeded", cls: "bg-red-500/80" }
  return p.status === "finished" ? { label: "Finished", cls: "bg-indigo-500/60" } : { label: "In use", cls: "bg-emerald-500/80" }
}

export const CALENDAR_LEGEND = [
  { label: "In use", cls: "bg-emerald-500/80" },
  { label: "Exceeded", cls: "bg-red-500/80" },
  { label: "Scheduled", cls: "bg-blue-500/70" },
  { label: "Finished", cls: "bg-indigo-500/60" },
  { label: "Maintenance", cls: "bg-orange-500/80" },
  { label: "In transit", cls: "bg-purple-500/80" },
]

export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
export const short = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
