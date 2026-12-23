"use client"

import { useState } from "react"
import { ChevronDown, Search, Tractor } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { MachineStatus } from "@/services/machines.service"
import { STATUS } from "../_lib/status"
import { TypeImage } from "./type-image"

export type PickerMachine = { id: string; unit: string; typeId: string; typeName: string; attachment: boolean; status?: MachineStatus; site?: string }

// Escolha da máquina do evento com a foto do tipo, a unidade, o tipo e onde ela está agora.
export function MachinePicker({ value, onChange, machines }: { value: string | null; onChange: (id: string) => void; machines: PickerMachine[] }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const atual = machines.find(m => m.id === value)
  const lista = machines.filter(m => `${m.unit} ${m.typeName} ${m.site ?? ""}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <Popover open={open} onOpenChange={o => { setOpen(o); if (!o) setQ("") }}>
      <PopoverTrigger className="flex min-h-12 w-full items-center gap-3 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-muted dark:bg-input/30 dark:hover:bg-input/50">
        {atual ? <Linha m={atual} /> : <><Tractor className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="flex-1 text-muted-foreground">Choose</span></>}
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--anchor-width) gap-0 p-0">
        <div className="flex items-center gap-2 border-b px-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Unit, type or site" className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {lista.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">No machine matches.</p>}
          {lista.map(m => (
            <button key={m.id} type="button" onClick={() => { onChange(m.id); setOpen(false); setQ("") }}
              className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent ${m.id === value ? "bg-accent" : ""}`}>
              <Linha m={m} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Linha({ m }: { m: PickerMachine }) {
  const st = m.status ? STATUS[m.status] : null
  return (
    <>
      <TypeImage typeId={m.typeId} attachment={m.attachment} className="h-9 w-11" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{m.unit} <span className="text-xs font-normal text-muted-foreground">{m.typeName}</span></span>
        {st && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
            <span className="truncate">{st.label}{m.site ? `, ${m.site}` : ""}</span>
          </span>
        )}
      </span>
    </>
  )
}
