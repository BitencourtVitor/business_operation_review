import { api } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"

const token = () => useAuthStore.getState().token ?? ""

export type ReleaseStatus = "open" | "check" | "awaiting_payment" | "send" | "awaiting_signature" | "done"
export type ReleaseCompany = "framing" | "hvac" | "pcg"

export interface ReleaseSub {
  vendorId: string
  vendorName: string
  billed: number
  open: number
  openPOs: number
  lastBill: string
  sentOn: string | null
  signedOn: string | null
}

export interface ReleaseProject {
  company: ReleaseCompany
  customerId: string
  name: string
  lastBill: string
  expectedEnd: string | null
  closedOn: string | null
  note: string
  subs: ReleaseSub[]
  status: ReleaseStatus
}

const BASE = "/api/v1/progress-release"

export const progressReleaseService = {
  list: () => api.get<ReleaseProject[]>(`${BASE}/`, token()),
  saveProject: (p: Pick<ReleaseProject, "company" | "customerId" | "expectedEnd" | "closedOn" | "note">) =>
    api.put<void>(`${BASE}/${p.company}/${p.customerId}`, { expectedEnd: p.expectedEnd, closedOn: p.closedOn, note: p.note }, token()),
  saveSub: (company: string, customerId: string, s: Pick<ReleaseSub, "vendorId" | "sentOn" | "signedOn">) =>
    api.put<void>(`${BASE}/${company}/${customerId}/subs/${s.vendorId}`, { sentOn: s.sentOn, signedOn: s.signedOn }, token()),
}
