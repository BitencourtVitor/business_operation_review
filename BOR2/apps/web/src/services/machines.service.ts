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

// Linhas das tabelas oficiais do Machine Management (schema machines no banco do BOR), iguais às do Premium Machines.
export type MachineEvent = {
  id: string; event_type: string; machine_id: string | null; site_id: string | null; extension_id: string | null
  event_date: string; end_date: string | null; status: string; downtime_reason: string | null; downtime_description: string | null
  notas: string | null; created_by: string | null; requested_by_name: string | null; validated_by_name: string | null; created_at: string
  construction_type?: string | null; lot_building_number?: string | null; gera_backcharge?: boolean
}
export type MachineUser = { id: string; nome: string; role: string }
export type MachineRow = {
  id: string; unit_number: string; machine_type_id: string; ownership_type: string; supplier_id: string | null; billing_type: string | null
  daily_rate: number | null; weekly_rate: number | null; monthly_rate: number | null; notas: string | null; ativo: boolean
}
export type MachineTypeRow = { id: string; nome: string; is_attachment: boolean }
export type SiteRow = {
  id: string; title: string; address: string; latitude: number; longitude: number; city: string | null; state: string | null
  ativo: boolean; notas: string | null; is_headquarters: boolean; forecast_job_site: string | null
}
export type EmailRecipient = { id: string; email: string; nome: string | null; lista: string; active: boolean }
export type SupplierRow = { id: string; nome: string }

export const machinesService = {
  table: <T,>(name: string) => api.get<T[]>(`/api/v1/machines/table/${name}`, useAuthStore.getState().token ?? ""),
  // Grava (cria ou altera, conforme o id) e apaga linhas das tabelas do Machine Management.
  save: <T,>(name: string, row: Record<string, unknown>, id?: string) => id
    ? api.put<T>(`/api/v1/machines/rows/${name}/${id}`, row, useAuthStore.getState().token ?? "")
    : api.post<T>(`/api/v1/machines/rows/${name}`, row, useAuthStore.getState().token ?? ""),
  remove: (name: string, id: string) => api.delete<void>(`/api/v1/machines/rows/${name}/${id}`, useAuthStore.getState().token ?? ""),
  load: async (): Promise<MachinesData> => {
    const d = await api.get<{ sites: MachineSite[]; machines: Machine[]; allocations: ApiPeriod[] }>("/api/v1/machines/data", useAuthStore.getState().token ?? "")
    // ponytail: no Machines a sede (Premium Group Inc.) está cadastrada sem is_headquarters, e a sincronização
    // desfaria a correção no banco. Corrigir o dado em machines.sites depois do desligamento e apagar esta linha.
    const sites = d.sites.map(s => ({ ...s, isHeadquarters: s.isHeadquarters || s.title === "Premium Group Inc." }))
    // Trecho "moved" (a máquina mudou de obra dentro do mesmo ciclo) vem sem fim: sem isto o calendário o
    // estendia até hoje, por cima da obra nova. Ele termina onde começa o trecho seguinte da mesma máquina.
    // Dias e custo do ciclo não mudam: são da alocação inteira.
    const next = (a: ApiPeriod) => d.allocations
      .filter(b => b.machineId === a.machineId && b.start > a.start)
      .reduce<string | null>((min, b) => (min === null || b.start < min ? b.start : min), null)
    const allocations = d.allocations.map(a => (a.status === "moved" && !a.actualEnd ? { ...a, actualEnd: next(a) } : a))
    return { sites, machines: d.machines, periods: allocations.map(toPeriod) }
  },
}
