import { api } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"

// Dados do Premium Machines (MA-1). A API do BOR guarda a cópia no Railway, no
// formato da API pública do Machines (docs/api-publica.md de lá), e aqui ela
// vira o formato que a página usa.

export type MachineStatus = "allocated" | "exceeded" | "available" | "maintenance" | "in_transit" | "scheduled"
export type PeriodKind = "allocation" | "maintenance" | "transit"
export type PeriodStatus = "active" | "exceeded" | "finished" | "scheduled"

export interface MachineSite {
  id: string
  title: string
  address: string
  city: string
  state: string
  latitude: number
  longitude: number
  isHeadquarters: boolean
  active: boolean
}

export interface MachineType {
  id: string
  name: string
  isAttachment: boolean
}

export interface Machine {
  id: string
  unitNumber: string
  machineType: MachineType
  ownershipType: "owned" | "rented"
  supplier: { id: string; name: string } | null
  billingType: "daily" | "weekly" | "monthly" | null
  dailyRate: number
  weeklyRate: number
  monthlyRate: number
  active: boolean
  currentStatus: MachineStatus
  currentSiteId: string | null
  currentSince: string | null
}

/** Um período já calculado pelo Machines (GET /allocations): o BOR não refaz a regra dos eventos. */
export interface AllocationPeriod {
  id: string
  machineId: string
  siteId: string
  kind: PeriodKind
  status: PeriodStatus
  start: string
  plannedEnd: string | null
  actualEnd: string | null
  lotBuildingNumber: string | null
  daysUsed: number
  daysPlanned: number
  daysExceeded: number
  cost: number
}

export interface MachinesData {
  sites: MachineSite[]
  machines: Machine[]
  periods: AllocationPeriod[]
}

// Formato de GET /allocations do Machines; dias e custo vêm nulos em manutenção e trânsito.
interface ApiPeriod extends Omit<AllocationPeriod, "siteId" | "status" | "daysUsed" | "daysPlanned" | "daysExceeded" | "cost"> {
  siteId: string | null
  status: PeriodStatus | "moved" | "maintenance"
  days: { used: number; planned: number; exceeded: number } | null
  cost: { total: number } | null
}

const toPeriod = ({ siteId, status, days, cost, ...p }: ApiPeriod): AllocationPeriod => ({
  ...p,
  siteId: siteId ?? "",
  // "moved" é a alocação encerrada pela ida a outra obra; "maintenance" só aparece em período de manutenção.
  status: status === "moved" ? "finished" : status === "maintenance" ? "active" : status,
  daysUsed: days?.used ?? 0,
  daysPlanned: days?.planned ?? 0,
  daysExceeded: days?.exceeded ?? 0,
  cost: cost?.total ?? 0,
})

export const machinesService = {
  load: async (): Promise<MachinesData> => {
    const d = await api.get<{ sites: MachineSite[]; machines: Machine[]; allocations: ApiPeriod[] }>("/api/v1/machines/data", useAuthStore.getState().token ?? "")
    return { sites: d.sites, machines: d.machines, periods: d.allocations.map(toPeriod) }
  },
}
