import { api } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"
import type { ThreadComment } from "@/components/common/comment-thread"

function getToken() {
  return useAuthStore.getState().token ?? ""
}

export type TeamRole = "manager" | "lead" | "member"
export type TaskStatus = "todo" | "doing" | "blocked" | "review" | "done"
export type Urgency = "high" | "medium" | "low"
export type Frequency = "daily" | "weekly" | "biweekly" | "monthly"
export type AbsenceKind = "vacation" | "day_off" | "holiday" | "sick_leave" | "other_leave"

export interface TeamMember {
  userId: string
  name: string
  role: TeamRole
  weeklyHours: number
  companies: string[]
}

export interface MemberLoad {
  userId: string
  available: number
  routineHours: number
  taskHours: number
  free: number
  occupancy: number
}

export interface TeamTask {
  id: string
  title: string
  notes: string
  assigneeId: string
  companies: string[]
  urgency: Urgency
  dueDate: string | null
  estHours: number
  status: TaskStatus
  blockedReason: string
  createdBy: string
  createdByName: string
  createdAt: string
  assignedAt: string
  startedAt: string | null
  blockedAt: string | null
  doneAt: string | null
  hasComments: boolean
}

export interface TeamRoutine {
  id: string
  userId: string
  title: string
  companies: string[]
  frequency: Frequency
  weekday: number | null
  monthDay: number | null
  anchorDate: string | null
  estHours: number
  procedureUrl: string
  createdBy: string
  createdByName: string
}

export interface RoutineOccurrence {
  routineId: string
  date: string
  done: boolean
  hasComments: boolean
}

export interface TeamAbsence {
  id: string
  userId: string
  startDate: string
  endDate: string
  kind: AbsenceKind
  note: string
}

export interface TeamBoard {
  me: TeamMember
  from: string
  to: string
  members: TeamMember[]
  load: MemberLoad[]
  tasks: TeamTask[]
  routines: TeamRoutine[]
  occurrences: RoutineOccurrence[]
  absences: TeamAbsence[]
}

export type TaskInput = Pick<TeamTask, "title" | "notes" | "assigneeId" | "companies" | "urgency" | "dueDate" | "estHours" | "status" | "blockedReason">
export type RoutineInput = Omit<TeamRoutine, "id" | "createdBy" | "createdByName">

const BASE = "/api/v1/team-planner"

export const teamPlannerService = {
  board: (from: string, to: string) => api.get<TeamBoard>(`${BASE}/board?from=${from}&to=${to}`, getToken()),
  saveTask: (id: string | null, t: TaskInput) =>
    id ? api.put<{ id: string }>(`${BASE}/tasks/${id}`, t, getToken()) : api.post<{ id: string }>(`${BASE}/tasks`, t, getToken()),
  deleteTask: (id: string) => api.delete<void>(`${BASE}/tasks/${id}`, getToken()),
  saveRoutine: (id: string | null, r: RoutineInput) =>
    id ? api.put<{ id: string }>(`${BASE}/routines/${id}`, r, getToken()) : api.post<{ id: string }>(`${BASE}/routines`, r, getToken()),
  deleteRoutine: (id: string) => api.delete<void>(`${BASE}/routines/${id}`, getToken()),
  setDone: (id: string, date: string, done: boolean) => api.put<void>(`${BASE}/routines/${id}/done`, { date, done }, getToken()),
  people: () => api.get<{ userId: string; name: string }[]>(`${BASE}/people`, getToken()),
  setAccess: (userId: string, level: "read" | "write" | "") => api.put<void>(`${BASE}/members/${userId}/access`, { level }, getToken()),
  taskComments: (id: string) => api.get<ThreadComment[]>(`${BASE}/tasks/${id}/comments`, getToken()),
  addTaskComment: (id: string, body: string) => api.post<ThreadComment>(`${BASE}/tasks/${id}/comments`, { body }, getToken()),
  occurrenceComments: (id: string, date: string) => api.get<ThreadComment[]>(`${BASE}/routines/${id}/occurrences/${date}/comments`, getToken()),
  addOccurrenceComment: (id: string, date: string, body: string) => api.post<ThreadComment>(`${BASE}/routines/${id}/occurrences/${date}/comments`, { body }, getToken()),
  updateComment: (id: number, body: string) => api.put<void>(`${BASE}/comments/${id}`, { body }, getToken()),
  deleteComment: (id: number) => api.delete<void>(`${BASE}/comments/${id}`, getToken()),
  setMember: (userId: string, weeklyHours: number, companies: string[]) => api.put<void>(`${BASE}/members/${userId}`, { weeklyHours, companies }, getToken()),
  absences: (from: string, to: string) => api.get<TeamAbsence[]>(`${BASE}/absences?from=${from}&to=${to}`, getToken()),
  addAbsence: (a: Omit<TeamAbsence, "id">) => api.post<TeamAbsence>(`${BASE}/absences`, a, getToken()),
  deleteAbsence: (id: string) => api.delete<void>(`${BASE}/absences/${id}`, getToken()),
}
