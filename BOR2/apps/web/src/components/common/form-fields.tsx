"use client"

import { useState } from "react"
import { NumberField } from "@base-ui/react/number-field"
import { Clock, Minus, Plus, X } from "lucide-react"
import { Calendar } from "@/components/ui/calendar"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupTextarea } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { formatAmount, parseMoneyInput } from "@/lib/money"

// Peças de formulário dos modais do BOR: rótulo em cima, ícone como prefixo
// dentro do campo, e na data o limpar como sufixo.

export function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`grid gap-1.5 ${className ?? ""}`}>
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  )
}

export function FieldInput({ icon: Icon, onChange, ...props }: { icon: React.ElementType; onChange: (v: string) => void } & Omit<React.ComponentProps<"input">, "onChange">) {
  return (
    <InputGroup>
      <InputGroupAddon><Icon /></InputGroupAddon>
      <InputGroupInput {...props} onChange={e => onChange(e.target.value)} />
    </InputGroup>
  )
}

/** Dinheiro com máscara (nunca input numérico nativo): digitar 123456 vira 1,234.56, preenchendo da direita. */
export function MoneyInput({ icon: Icon, value, onChange, placeholder = "0.00" }: {
  icon: React.ElementType; value: number | null; onChange: (v: number | null) => void; placeholder?: string
}) {
  return (
    <InputGroup>
      <InputGroupAddon><Icon /></InputGroupAddon>
      <InputGroupInput inputMode="numeric" value={formatAmount(value)} placeholder={placeholder}
        onChange={e => onChange(parseMoneyInput(e.target.value))} className="tabular-nums" />
    </InputGroup>
  )
}

/** Hora HH:MM com máscara (o seletor nativo de hora não entra no design system). */
const maskTime = (raw: string) => {
  const d = raw.replace(/\D/g, "").slice(0, 4)
  if (d.length < 3) return d
  const h = Math.min(23, Number(d.slice(0, 2))), m = Math.min(59, Number(d.slice(2).padEnd(2, "0")))
  return d.length === 4 ? `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` : `${d.slice(0, 2)}:${d.slice(2)}`
}

/** Texto de várias linhas com o mesmo ícone de prefixo dos outros campos, preso no alto. */
export function FieldTextarea({ icon: Icon, onChange, ...props }: { icon: React.ElementType; onChange: (v: string) => void } & Omit<React.ComponentProps<"textarea">, "onChange">) {
  return (
    <InputGroup className="items-start">
      <InputGroupAddon className="pt-2.5"><Icon /></InputGroupAddon>
      <InputGroupTextarea {...props} className="pl-1.5" onChange={e => onChange(e.target.value)} />
    </InputGroup>
  )
}

const usDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${m}/${d}/${y}` }

/** Calendário que abre ao clicar na data; o gatilho mostra a data ou "Pick a date". */
function DatePick({ value, onChange, defaultOpen = false, className }: {
  value: string | null; onChange: (v: string | null) => void; defaultOpen?: boolean; className: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  const date = value ? new Date(`${value}T12:00:00`) : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={`h-full px-1.5 text-left text-sm tabular-nums outline-none ${className}`}>
        {value ? usDate(value) : <span className="text-muted-foreground">Pick a date</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0" positionerStyle={{ width: "auto" }}>
        <Calendar
          mode="single" selected={date} defaultMonth={date}
          onSelect={d => {
            if (!d) return
            onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** Campo de data: ícone do que a data é, calendário ao clicar, limpar dentro do campo. Com `time`, a hora vem
 *  no mesmo campo, depois da data (data e hora são um dado só). */
export function DateInput({ icon: Icon, value, onChange, defaultOpen = false, time, onTime }: {
  icon: React.ElementType; value: string | null; onChange: (v: string | null) => void; defaultOpen?: boolean
  time?: string; onTime?: (v: string) => void
}) {
  return (
    <InputGroup>
      <InputGroupAddon><Icon /></InputGroupAddon>
      <DatePick value={value} onChange={onChange} defaultOpen={defaultOpen} className="flex-1" />
      {onTime && (
        <>
          <span className="h-4 w-px shrink-0 bg-border" />
          <Clock className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
          <input inputMode="numeric" aria-label="Time" placeholder="HH:MM" value={time ?? ""} onChange={e => onTime(maskTime(e.target.value))}
            className="h-full w-16 shrink-0 bg-transparent px-1.5 text-sm tabular-nums outline-none placeholder:text-muted-foreground" />
        </>
      )}
      {value && !onTime && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label="Clear date" onClick={() => onChange(null)}><X /></InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}

/** Nome e data num campo só (quem fez e quando): ícone da pessoa, nome, divisória, ícone da data, data. */
export function NameDateInput({ icon: Icon, dateIcon: DateIcon, name, onName, date, onDate, placeholder = "Name" }: {
  icon: React.ElementType; dateIcon: React.ElementType; name: string; onName: (v: string) => void
  date: string | null; onDate: (v: string | null) => void; placeholder?: string
}) {
  return (
    <InputGroup>
      <InputGroupAddon><Icon /></InputGroupAddon>
      <InputGroupInput value={name} onChange={e => onName(e.target.value)} placeholder={placeholder} />
      <span className="h-4 w-px shrink-0 bg-border" />
      <DateIcon className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
      <DatePick value={date} onChange={onDate} className="w-28 shrink-0" />
    </InputGroup>
  )
}

/** Escolha de uma lista curta, com o ícone do campo no gatilho; a opção pode trazer o próprio ícone. */
/** A lista aberta sem opção: diz o porquê em vez de abrir uma caixa vazia. */
function NoOptions({ text }: { text: string }) {
  return <p className="px-2 py-1.5 text-xs text-muted-foreground">{text}</p>
}

export function IconSelect<T extends string>({ icon: Icon, value, onChange, options, className, empty = "Nothing to choose yet." }: {
  icon: React.ElementType; value: T; onChange: (v: T) => void
  options: { value: T; label: string; Icon?: React.ElementType }[]; className?: string; empty?: string
}) {
  return (
    <Select value={value} onValueChange={v => v && onChange(v as T)}>
      <SelectTrigger className={`w-full ${className ?? ""}`}>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{options.find(o => o.value === value)?.label ?? <span className="text-muted-foreground">Choose</span>}</span>
        </span>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {options.length === 0 && <NoOptions text={empty} />}
        {options.map(o => (
          <SelectItem key={o.value} value={o.value}>
            {o.Icon && <o.Icon className="h-4 w-4 text-muted-foreground" />}{o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Número com ícone, − e + dentro do campo (nunca o spinner nativo do navegador). */
export function NumberInput({ icon: Icon, value, onChange, min = 0, max, step = 1, className, "aria-label": ariaLabel }: {
  icon: React.ElementType; value: number; onChange: (v: number) => void
  min?: number; max?: number; step?: number; className?: string; "aria-label"?: string
}) {
  return (
    <NumberField.Root value={value} onValueChange={v => onChange(v ?? min)} min={min} max={max} step={step} locale="en-US" className={`min-w-0 ${className ?? ""}`}>
      {/* No limite o − (ou o +) fica desativado; isso não pode apagar o campo inteiro. */}
      <InputGroup className="has-disabled:bg-transparent has-disabled:opacity-100 dark:has-disabled:bg-input/30">
        <InputGroupAddon><Icon /></InputGroupAddon>
        <NumberField.Input
          data-slot="input-group-control" aria-label={ariaLabel}
          className="h-full w-0 min-w-0 flex-1 bg-transparent px-1.5 text-sm tabular-nums outline-none"
        />
        <InputGroupAddon align="inline-end" className="gap-0.5">
          <NumberField.Decrement render={<InputGroupButton size="icon-xs" aria-label="Less" />}><Minus /></NumberField.Decrement>
          <NumberField.Increment render={<InputGroupButton size="icon-xs" aria-label="More" />}><Plus /></NumberField.Increment>
        </InputGroupAddon>
      </InputGroup>
    </NumberField.Root>
  )
}

/** Várias escolhas de uma lista curta: o gatilho mostra o nome de uma só, ou "N selected". */
export function IconMultiSelect({ icon: Icon, value, onChange, options, placeholder = "Choose", className, disabled, empty = "Nothing to choose yet." }: {
  icon: React.ElementType; value: string[]; onChange: (v: string[]) => void
  options: { value: string; label: string }[]; placeholder?: string; className?: string; disabled?: boolean; empty?: string
}) {
  // Valor que não está mais na lista (empresa renomeada, por exemplo) não conta
  // nem fica marcado: sem isso o gatilho dizia "5 selected" com 3 marcadas.
  const picked = options.filter(o => value.includes(o.value))
  const known = picked.map(o => o.value)
  const labels = picked.map(o => o.label).join(", ")
  const shown = picked.length > 1 ? `${picked.length} selected` : labels
  return (
    <Select multiple value={known} onValueChange={v => onChange(v as string[])} disabled={disabled}>
      <SelectTrigger className={`w-full ${className ?? ""}`}>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
          {labels
            ? <span className="truncate" title={labels}>{shown}</span>
            : <span className="text-muted-foreground">{placeholder}</span>}
        </span>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="w-auto min-w-(--anchor-width)">
        {options.length === 0 && <NoOptions text={empty} />}
        {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/**
 * Duração em horas e minutos. O valor é em horas (1.5 = 1 h 30 min), que é como
 * a capacidade é contada; o − e o + andam de 15 em 15 minutos.
 */
export function DurationInput({ icon: Icon, value, onChange, className, "aria-label": ariaLabel }: {
  icon: React.ElementType; value: number; onChange: (hours: number) => void; className?: string; "aria-label"?: string
}) {
  const total = Math.max(0, Math.round(value * 60))
  const h = Math.floor(total / 60), m = total % 60
  const set = (mins: number) => onChange(Math.max(0, mins) / 60)
  const num = (s: string) => Math.max(0, parseInt(s.replace(/\D/g, ""), 10) || 0)
  const part = "w-5 bg-transparent text-right text-sm tabular-nums outline-none"
  return (
    <InputGroup className={className} aria-label={ariaLabel}>
      <InputGroupAddon><Icon /></InputGroupAddon>
      <div className="flex min-w-0 flex-1 items-center gap-0.5 px-1 text-sm">
        <input data-slot="input-group-control" inputMode="numeric" aria-label="Hours" value={h}
          onChange={e => set(num(e.target.value) * 60 + m)} className={part} />
        <span className="text-muted-foreground">h</span>
        <input data-slot="input-group-control" inputMode="numeric" aria-label="Minutes" value={m}
          onChange={e => set(h * 60 + Math.min(59, num(e.target.value)))} className={part} />
        <span className="text-muted-foreground">m</span>
      </div>
      <InputGroupAddon align="inline-end" className="gap-0.5">
        <InputGroupButton size="icon-xs" aria-label="15 minutes less" onClick={() => set(total - 15)}><Minus /></InputGroupButton>
        <InputGroupButton size="icon-xs" aria-label="15 minutes more" onClick={() => set(total + 15)}><Plus /></InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
