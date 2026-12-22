import { CircleCheck, CircleX, ClipboardList, KeyRound, MapPin, Puzzle, TriangleAlert, Truck, type LucideIcon } from "lucide-react"

// Identidade de cada tipo de evento, com as cores do Premium Machines (CreateEventModal): o mesmo tipo
// tem a mesma cor e o mesmo ícone no formulário, no histórico e nos filtros. Classes escritas por
// extenso porque o Tailwind só gera o que encontra literal no código.
export type EventIdentity = {
  label: string; hint: string; group: "Allocation" | "Transport" | "Maintenance"
  icon: LucideIcon; hex: string; dot: string; text: string; box: string; card: string
}

export const EVENT_TYPES: Record<string, EventIdentity> = {
  request_allocation: {
    label: "Allocation request", hint: "Ask for a machine type at a jobsite", group: "Allocation", icon: ClipboardList,
    hex: "#9333ea", dot: "bg-purple-500", text: "text-purple-600 dark:text-purple-400", box: "bg-purple-500/10 dark:bg-purple-500/20",
    card: "hover:border-purple-500/50 hover:bg-purple-500/5",
  },
  start_allocation: {
    label: "Allocation", hint: "Machine starts at a jobsite", group: "Allocation", icon: KeyRound,
    hex: "#2563eb", dot: "bg-blue-500", text: "text-blue-600 dark:text-blue-400", box: "bg-blue-500/10 dark:bg-blue-500/20",
    card: "hover:border-blue-500/50 hover:bg-blue-500/5",
  },
  extension_attach: {
    label: "Extension allocation", hint: "Extension goes to a jobsite", group: "Allocation", icon: Puzzle,
    hex: "#4f46e5", dot: "bg-indigo-500", text: "text-indigo-600 dark:text-indigo-400", box: "bg-indigo-500/10 dark:bg-indigo-500/20",
    card: "hover:border-indigo-500/50 hover:bg-indigo-500/5",
  },
  end_allocation: {
    label: "End of allocation", hint: "Machine or extension released", group: "Allocation", icon: CircleX,
    hex: "#dc2626", dot: "bg-red-500", text: "text-red-600 dark:text-red-400", box: "bg-red-500/10 dark:bg-red-500/20",
    card: "hover:border-red-500/50 hover:bg-red-500/5",
  },
  transport_start: {
    label: "Transport start", hint: "Left for another jobsite", group: "Transport", icon: Truck,
    hex: "#0d9488", dot: "bg-teal-500", text: "text-teal-600 dark:text-teal-400", box: "bg-teal-500/10 dark:bg-teal-500/20",
    card: "hover:border-teal-500/50 hover:bg-teal-500/5",
  },
  transport_arrival: {
    label: "Arrival on site", hint: "Got to the destination", group: "Transport", icon: MapPin,
    hex: "#0891b2", dot: "bg-cyan-500", text: "text-cyan-600 dark:text-cyan-400", box: "bg-cyan-500/10 dark:bg-cyan-500/20",
    card: "hover:border-cyan-500/50 hover:bg-cyan-500/5",
  },
  downtime_start: {
    label: "Maintenance start", hint: "Machine stopped working", group: "Maintenance", icon: TriangleAlert,
    hex: "#ea580c", dot: "bg-orange-500", text: "text-orange-600 dark:text-orange-400", box: "bg-orange-500/10 dark:bg-orange-500/20",
    card: "hover:border-orange-500/50 hover:bg-orange-500/5",
  },
  downtime_end: {
    label: "Maintenance end", hint: "Machine back to work", group: "Maintenance", icon: CircleCheck,
    hex: "#16a34a", dot: "bg-green-500", text: "text-green-600 dark:text-green-400", box: "bg-green-500/10 dark:bg-green-500/20",
    card: "hover:border-green-500/50 hover:bg-green-500/5",
  },
}

export const EVENT_GROUPS = ["Allocation", "Transport", "Maintenance"] as const
