"use client"

import { Fragment } from "react"
import { CalendarOff, Repeat, Scale, TrendingUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { TeamBoard } from "@/services/team-planner.service"
import { balanceTips } from "../_lib/balance"
import type { Period } from "../_lib/plan"

// Cada cenário na cor com que já aparece na grade: sobrecarga é o vermelho da
// barra acima de 100%, ausência é o âmbar do dia de folga; rotina, a cor primária.
const KIND = {
  overload: { Icon: TrendingUp, label: "Overload", tone: "text-red-600 dark:text-red-400", edge: "border-l-red-500" },
  absence: { Icon: CalendarOff, label: "Absence", tone: "text-amber-600 dark:text-amber-400", edge: "border-l-amber-500" },
  routine: { Icon: Repeat, label: "Routine", tone: "text-primary", edge: "border-l-primary" },
}

// O ícone das sugestões, depois do tipo de visualização: apagado quando não há o
// que sugerir, amarelo quando há. Passando o mouse, a lista do cenário e da
// sugestão. É só dica: quem decide e mexe é o gestor, pela tarefa.
export function BalanceTips({ b, period, now }: { b: TeamBoard; period: Period; now: string }) {
  const tips = balanceTips(b, period, now)
  const has = tips.length > 0
  return (
    <Popover>
      <PopoverTrigger openOnHover delay={150} render={
        <Button size="icon" variant="outline" aria-label="Rebalance suggestions"
          className={has ? "border-amber-500/60 text-amber-600 dark:text-amber-400" : "text-muted-foreground/50"} />
      }>
        <Scale className="h-4 w-4" />
      </PopoverTrigger>
      <PopoverContent align="end" className="grid max-h-[70vh] w-96 gap-2 overflow-y-auto p-3">
        <p className="text-sm font-semibold">Rebalance Suggestions</p>
        {has ? tips.map(t => {
          const k = KIND[t.kind]
          return (
            <div key={t.id} className={`grid gap-1.5 rounded-md border border-l-2 bg-background p-2.5 ${k.edge}`}>
              <p className={`flex items-center gap-1.5 text-[11px] font-medium ${k.tone}`}>
                <k.Icon className="h-3.5 w-3.5" /> {k.label}
              </p>
              <p className="text-sm leading-snug font-medium break-words">{t.title}</p>
              {t.detail && <p className="text-xs text-muted-foreground tabular-nums">{t.detail}</p>}
              {/* Quem pega o quê: o nome só na primeira linha de cada pessoa. */}
              {t.plan && (
                <div className="mt-0.5 grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-x-2 gap-y-1 border-t pt-1.5 text-xs">
                  {t.plan.map((p, i) => (
                    <Fragment key={i}>
                      <span className={`truncate font-medium ${p.to ? "" : "text-red-600 dark:text-red-400"}`}>
                        {i > 0 && t.plan![i - 1].to === p.to ? "" : p.to || "No room"}
                      </span>
                      <span className="break-words">{p.what}</span>
                      <span className="text-right whitespace-nowrap text-muted-foreground tabular-nums">{p.note}</span>
                    </Fragment>
                  ))}
                </div>
              )}
            </div>
          )
        }) : <p className="text-xs text-muted-foreground">Nobody is overloaded and nobody&apos;s work is uncovered in this period.</p>}
      </PopoverContent>
    </Popover>
  )
}
