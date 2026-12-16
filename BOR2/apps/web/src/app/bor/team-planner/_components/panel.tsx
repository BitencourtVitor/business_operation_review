"use client"

import { useEffect, useState } from "react"
import { ChevronDown } from "lucide-react"

const SLIDE = "grid transition-[grid-template-rows,opacity] duration-300 ease-out"

/**
 * Abre e fecha deslizando: a linha da grade vai de 0 à altura do conteúdo.
 * Ao montar já aberto, também desliza (`starting:`).
 */
export function Slide({ open, children }: { open: boolean; children: React.ReactNode }) {
  // Corta só enquanto desliza ou fechado: aberto e parado, o que flutua por cima
  // (o hover dos itens da grade, um popover) não fica preso dentro do bloco.
  const [settled, setSettled] = useState(false)
  const [was, setWas] = useState(open)
  if (open !== was) { setWas(open); setSettled(false) }
  return (
    <div inert={!open} onTransitionEnd={e => { if (e.target === e.currentTarget && open) setSettled(true) }}
      className={`${SLIDE} starting:grid-rows-[0fr] starting:opacity-0 ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
      <div className={`min-h-0 min-w-0 ${open && settled ? "" : "overflow-hidden"}`}>{children}</div>
    </div>
  )
}

/** Guarda o último valor por `ms` depois de ele virar null, para a saída deslizar com o conteúdo ainda na tela. */
export function useLinger<T>(value: T | null, ms = 300): T | null {
  const [last, setLast] = useState(value)
  const [prev, setPrev] = useState(value)
  if (value !== prev) {
    setPrev(value)
    if (value !== null) setLast(value)
  }
  useEffect(() => {
    if (value !== null) return
    const t = setTimeout(() => setLast(null), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return value ?? last
}

/**
 * Bloco retrátil do modal: o cabeçalho abre e fecha; fechado, mostra o resumo.
 * `actions` fica à direita do cabeçalho e não dispara o abrir e fechar.
 * `top` aparece aberto ou fechado (o formulário de adicionar), deslizando.
 */
export function Panel({ title, hint, summary, open, onToggle, actions, top, children }: {
  title: string; hint: string; summary: string; open: boolean; onToggle: () => void
  actions?: React.ReactNode; top?: React.ReactNode; children: React.ReactNode
}) {
  const shownTop = useLinger(top || null)
  return (
    <section className="rounded-lg border bg-card">
      <div className="flex items-center gap-3 p-3 max-sm:flex-wrap">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 items-start gap-2 text-left">
          <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ${open ? "" : "-rotate-90"}`} />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{title}</span>
            <span className="block text-[11px] text-muted-foreground tabular-nums">{open ? hint : summary}</span>
          </span>
        </button>
        {actions}
      </div>
      <Slide open={!!top}>{shownTop && <div className="px-3 pb-3">{shownTop}</div>}</Slide>
      <div inert={!open} className={`${SLIDE} ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className="overflow-hidden">
          <div className="grid gap-2 px-3 pb-3">{children}</div>
        </div>
      </div>
    </section>
  )
}
