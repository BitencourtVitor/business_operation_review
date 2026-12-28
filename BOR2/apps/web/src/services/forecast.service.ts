import { api } from "@/lib/api"
import type { ForecastFilters, ForecastObsEntry,
  ForecastDateEntry, ForecastProject, ForecastPurchase } from "@bor2/shared"
import { useAuthStore } from "@/store/auth.store"

function getToken() {
  return useAuthStore.getState().token ?? ""
}

/** Uma etapa da HVAC como ela aconteceu. Ausência de linha quer dizer "nem
 *  começou" — não existe registro vazio. */
/** Jobsite do catálogo, com o que a HVAC anota nele. */
export interface HVACJobsite {
  id: number
  clientId: number
  client: string
  name: string
  /** O nome que vem do SupplyPro, guardado quando o jobsite é renomeado. */
  sourceName: string | null
  responsibles: string[]
  /** Criado ou editado pela tela da HVAC: aparece lá mesmo sem obra. */
  hvac: boolean
}

export interface HVACActual {
  projectId: string
  /** rough | air_handler | condenser | finish */
  stage: string
  actualStart: string | null
  actualEnd: string | null
  /** Quando o material da etapa foi comprado. Vazio é "ainda não comprado". */
  purchasedOn?: string | null
  note: string
  updatedBy?: string
}

export const forecastService = {
  list: (filters?: Partial<ForecastFilters>) => {
    const params = new URLSearchParams()
    if (filters?.company) params.set("company", filters.company)
    if (filters?.status) params.set("status", filters.status)
    if (filters?.year) params.set("year", String(filters.year))
    if (filters?.month !== undefined) params.set("month", String(filters.month))
    return api.get<ForecastProject[]>(`/api/v1/forecast?${params}`, getToken())
  },

  get: (id: string) =>
    api.get<ForecastProject>(`/api/v1/forecast/${id}`, getToken()),

  listObs: (id: string) =>
    api.get<ForecastObsEntry[]>(`/api/v1/forecast/${id}/obs`, getToken()),

  /** Publica um comentário na obra. Quem assina sai da sessão, no servidor. */
  addObs: (id: string, body: string) =>
    api.post<ForecastObsEntry>(`/api/v1/forecast/${id}/obs`, { body }, getToken()),

  /** Editar e apagar só valem para o próprio autor, e quem confere é o servidor. */
  editObs: (id: string, obsId: number, body: string) =>
    api.patch<{ id: number; body: string }>(`/api/v1/forecast/${id}/obs/${obsId}`, { body }, getToken()),

  removeObs: (id: string, obsId: number) =>
    api.delete<void>(`/api/v1/forecast/${id}/obs/${obsId}`, getToken()),

  listDateHistory: (id: string) =>
    api.get<ForecastDateEntry[]>(`/api/v1/forecast/${id}/date-history`, getToken()),

  create: (data: Omit<ForecastProject, "id" | "createdAt" | "updatedAt" | "startDate" | "endDate">) =>
    api.post<ForecastProject>("/api/v1/forecast", data, getToken()),

  update: (id: string, data: Partial<ForecastProject>) =>
    api.put<ForecastProject>(`/api/v1/forecast/${id}`, data, getToken()),

  delete: (id: string) =>
    api.delete<void>(`/api/v1/forecast/${id}`, getToken()),

  toggleBuilderLog: (id: number, status: string) =>
    api.patch<{ ok: boolean }>(`/api/v1/forecast/builderlog/${id}`, { status }, getToken()),


  toggleMachine: (machId: number, status: string) =>
    api.patch<{ ok: boolean }>(`/api/v1/forecast/machine/${machId}`, { status }, getToken()),

  updateMachineUnit: (machId: number, unit: string) =>
    api.patch<{ ok: boolean }>(`/api/v1/forecast/machine/${machId}/unit`, { unit }, getToken()),

  // O que a obra de fato fez, por etapa. Vem de tabela própria, separada do
  // planejado: o planejado é escrito pela rotina de atualização, o real por
  // quem usa o BOR.
  listHVACActuals: () =>
    api.get<HVACActual[]>("/api/v1/forecast/hvac-actuals", getToken()).then(r => r ?? []),

  listHVACJobsites: () =>
    api.get<HVACJobsite[]>("/api/v1/forecast/hvac-jobsites", getToken()).then(r => r ?? []),

  /** Cria (name vazio) ou edita o jobsite. Renomear troca também o das obras. */
  saveHVACJobsite: (body: { name: string; newName: string; client?: string; responsibles: string[] }) =>
    api.put<{ id: number }>("/api/v1/forecast/hvac-jobsites", body, getToken()),

  // Preparo da HVAC (HS-32): ISO com hora, "YYYY-MM-DD" (só o dia) ou null para desmarcar.
  setPrepStep: (id: string, step: string, doneAt: string | null) =>
    api.patch<{ step: string }>(`/api/v1/forecast/${id}/prep`, { step, doneAt }, getToken()),

  // Compras de material da HVAC (HS-32).
  addPurchase: (id: string, body: Omit<ForecastPurchase, "id">) =>
    api.post<{ id: number }>(`/api/v1/forecast/${id}/purchases`, body, getToken()),
  updatePurchase: (pid: number, body: Omit<ForecastPurchase, "id">) =>
    api.put<{ id: string }>(`/api/v1/forecast/purchases/${pid}`, body, getToken()),
  deletePurchase: (pid: number) =>
    api.delete<null>(`/api/v1/forecast/purchases/${pid}`, getToken()),

  setHVACPurchase: (id: string, stage: string, purchasedOn: string | null) =>
    api.put<{ projectId: string }>(`/api/v1/forecast/${id}/hvac-purchase/${stage}`, { purchasedOn }, getToken()),

  setHVACActual: (id: string, stage: string, actual: Pick<HVACActual, "actualStart" | "actualEnd" | "note">) =>
    api.put<{ projectId: string }>(`/api/v1/forecast/${id}/hvac-actuals/${stage}`, actual, getToken()),

  // Datas de etapa da HVAC mexidas à mão. Rota própria porque a justificativa é
  // obrigatória: é ela que vai parar no histórico junto com quem mudou e quando.
  updateHVACStages: (id: string, dates: Record<string, string | null>, note: string) =>
    api.patch<{ id: string; changed: number }>(
      `/api/v1/forecast/${id}/hvac-stages`,
      { dates, note },
      getToken(),
    ),

  toggleContractStep: (stepId: number, status: boolean) =>
    api.patch<{ ok: boolean }>(`/api/v1/forecast/contract/${stepId}`, { status }, getToken()),

  createContractStep: (projectId: string, team: string, step: string) =>
    api.post<{ id: number }>(`/api/v1/forecast/contract`, { projectId, team, step }, getToken()),

  deleteContractTeam: (projectId: string, team: string) =>
    api.delete<{ ok: boolean }>(`/api/v1/forecast/contract/team?projectId=${encodeURIComponent(projectId)}&team=${encodeURIComponent(team)}`, getToken()),

  addContractTeam: (projectId: string, team: string) =>
    api.post<{ ok: boolean }>(`/api/v1/forecast/contract/team`, { projectId, team }, getToken()),
}
