import type { Company } from "./common"

export type ForecastStatus = "planned" | "active" | "completed" | "cancelled"

export interface ForecastFieldwireDoc {
  id?: number
  status?: string | null
  category?: string
  document?: string
  /** false: aparece na lista mas não conta em nota. Vem do catálogo. */
  scored?: boolean
}

export interface ForecastPermitStep {
  id?: number
  step?: string
  status?: string | null
  /** Quando a etapa foi feita (HS-32). Meia-noite em Massachusetts = só o dia. */
  doneAt?: string | null
}

export type HVACPurchaseStage = "rough" | "air_handler" | "condenser" | "finish"

export interface ForecastPurchase {
  id: number
  stage: HVACPurchaseStage | null
  description: string
  estimatedOn: string | null
  purchasedOn: string | null
}

export interface ForecastMachineItem {
  id?: number
  title?: string | null
  unit?: string | null
  status?: string | null   // "scheduled" | "dispensed" | "true" | "yes" | "1" → active
}

export interface ForecastContractStep {
  id?: number
  team?: string | null
  step?: string | null
  status?: string | null
}

/**
 * Um documento esperado da obra no BuilderLog, marcado à mão no Data Control
 * (F-18): o BuilderLog é outro sistema e o Forecast não lê o banco dele. A linha
 * "On BuilderLog" diz se a obra já está lá. Mesmos estados do Fieldwire. Nada
 * aqui entra no OFI.
 */
export interface ForecastBuilderLogDoc {
  id: number
  document: string
  status: string | null
}

/** A linha que diz se a obra está no BuilderLog; as outras são categorias. */
export const ON_BUILDERLOG = "On BuilderLog"

export type ForecastDisplayStatus = "active" | "planned" | "overdue" | "completed" | "cancelled"

export interface ForecastProject {
  id: string
  company: Company
  name: string
  status: ForecastStatus
  startDate: string
  endDate: string
  contractValue: number
  team: string
  qbTime: boolean
  // Extended fields
  cliente: string
  jobSite: string
  type: string
  loteBld: string
  address: string
  obs: string
  obsAuthor?: string
  obsRole?: string
  obsAt?: string | null
  /** @deprecated marcação manual legada — o selo agora vem de linkedCompanies */
  hvac: boolean
  /** Etapas do ciclo de HVAC — só a company 'hvac' as usa. */
  hvacRoughDate?: string | null
  hvacAirHandlerDate?: string | null
  hvacCondenserDate?: string | null
  hvacFinishDate?: string | null
  /** Fim de cada etapa — as Orders trazem RS e RE por task. */
  hvacRoughEndDate?: string | null
  hvacAirHandlerEndDate?: string | null
  hvacCondenserEndDate?: string | null
  hvacFinishEndDate?: string | null
  /** Abertura do job na conta do cliente — referência, não cronograma. */
  jobOpenedDate?: string | null
  /** Obra física compartilhada entre empresas (forecast_sites). */
  siteId?: string
  /** Outras empresas que atuam nesta mesma obra. Origem do selo de HVAC. */
  linkedCompanies?: string[]
  buildertrend: boolean
  storage: boolean
  hasOrders: boolean
  machineProvider: string
  previousBeamsDate?: string | null
  previousStartDate?: string | null
  previousEndDate?: string | null
  // Tracked item arrays (from backend sub-resources)
  fieldwire?: ForecastFieldwireDoc[]
  machines?: ForecastMachineItem[]
  contractSteps?: ForecastContractStep[]
  permit?: ForecastPermitStep[]
  /** Compras de material da HVAC (HS-32). */
  purchases?: ForecastPurchase[]
  builderlog?: ForecastBuilderLogDoc[]
  createdAt: string
  updatedAt: string
}

export interface ForecastObsEntry {
  id: number
  projectId: string
  body: string
  authorId: string
  authorName: string
  authorRole: string
  createdAt: string
}

export interface ForecastFilters {
  company?: Company
  status?: ForecastStatus
  year?: number
  month?: number
}

export function getForecastDisplayStatus(
  p: ForecastProject,
  dateMode?: "start" | "beams",
): ForecastDisplayStatus {
  if (p.status === "completed" || p.status === "cancelled") return p.status
  if (p.status === "active") return "active"
  if (p.status === "planned") {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    // Which date(s) to check depends on the active grouping mode.
    // If dateMode is provided, only the matching date qualifies a project as overdue.
    // Without dateMode (e.g. detail panels) both dates are considered.
    const candidates =
      dateMode === "start"  ? [p.previousStartDate] :
      dateMode === "beams"  ? [p.previousBeamsDate]  :
      [p.previousStartDate, p.previousBeamsDate]
    const dates = candidates
      .filter(Boolean)
      .map(s => {
        // parseInt stops at "T" in "YYYY-MM-DDTHH:mm:ssZ", avoiding NaN from Number()
        const [y, m, d] = s!.split("-").map(n => parseInt(n, 10))
        return new Date(y, m - 1, d)
      })
    if (dates.some(date => date <= today)) return "overdue"
  }
  return p.status
}

/** Uma mudança de data registrada pelo banco (trigger da migração 000117). */
export interface ForecastDateEntry {
  id: number
  projectId: string
  company: string
  field: string
  oldValue?: string | null
  newValue?: string | null
  source: string
  changedBy: string
  /** Por que a data mudou. Só a edição à mão exige; a rotina grava vazio. */
  note?: string
  changedAt: string
}
