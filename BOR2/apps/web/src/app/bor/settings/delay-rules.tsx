"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarClock, Hourglass, Loader2, Mail, Plus, Save, Trash2, Users } from "lucide-react"
import { api } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { IconMultiSelect, IconSelect } from "@/components/common/form-fields"

// Regras do e-mail de atraso da HVAC (HS-32, parte 4). Cada regra: data de referência,
// condição descumprida, N dias depois (atraso) ou antes (aviso), destinatários e o texto.
// O texto aceita variáveis; variável desconhecida aparece crua na prévia, para não sair e-mail quebrado.
type Rule = {
  id?: number; name: string; reference: string; condition: string; conditionStep: string | null
  direction: "after" | "before"; days: number; subject: string; body: string; recipients: string[]; enabled: boolean
}
type RulesData = { rules: Rule[]; references: Record<string, string>; conditions: Record<string, string> }

const STEPS = ["Manual J", "Manual J Approved", "Application Submitted", "Permit Approved"]
const VARS = ["obra", "cliente", "jobsite", "lote", "dia", "dias", "condicao", "link"]
const SAMPLE: Record<string, string> = {
  obra: "Willis Brook at Lynnfield, MA 43", cliente: "Toll Brothers", jobsite: "Willis Brook at Lynnfield, MA",
  lote: "43", dia: "Dec 4, 2026", dias: "7", condicao: "Job not closed", link: "https://pg-bor.up.railway.app/bor/hvac-schedule",
}
const render = (tpl: string) => tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => SAMPLE[k] ?? m)
const blank = (): Rule => ({
  name: "", reference: "project_end", condition: "not_closed", conditionStep: null, direction: "after", days: 7,
  subject: "", body: "The job {{obra}} was due on {{dia}} and is still open ({{dias}} days). Please update.", recipients: [], enabled: true,
})

const token = () => useAuthStore.getState().token ?? undefined

export function DelayRules({ users }: { users: { id: string; name: string }[] }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ["hvac-delay-rules"], queryFn: () => api.get<RulesData>("/api/v1/hvac-delay-rules", token()) })
  const [draft, setDraft] = useState<Rule | null>(null)
  const done = () => { qc.invalidateQueries({ queryKey: ["hvac-delay-rules"] }); setDraft(null) }
  const save = useMutation({
    mutationFn: (r: Rule) => r.id ? api.put(`/api/v1/hvac-delay-rules/${r.id}`, r, token()) : api.post("/api/v1/hvac-delay-rules", r, token()),
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: (id: number) => api.delete(`/api/v1/hvac-delay-rules/${id}`, token()), onSuccess: done })
  const refs = Object.entries(data?.references ?? {}).map(([value, label]) => ({ value, label }))
  const conds = Object.entries(data?.conditions ?? {}).map(([value, label]) => ({ value, label }))
  const set = (patch: Partial<Rule>) => setDraft(d => d && { ...d, ...patch })
  // Compra pendente só faz sentido olhando a data da compra (a API recusa a combinação errada).
  const invalid = !draft?.name.trim() || (draft.condition === "purchase_open") !== (draft.reference === "purchase_estimated")
    || (draft.condition === "prep_open" && !draft.conditionStep)

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <Hourglass className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="flex-1 text-xs font-medium">Delay rules</p>
        {!draft && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setDraft(blank())}><Plus className="h-3.5 w-3.5" />Add rule</Button>}
      </div>

      {(data?.rules ?? []).length === 0 && !draft && <p className="text-[11px] text-muted-foreground">No rules yet.</p>}
      {!draft && (data?.rules ?? []).map(r => (
        <button key={r.id} type="button" onClick={() => setDraft(r)}
          className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-left text-xs hover:bg-muted">
          <span className={r.enabled ? "h-2 w-2 rounded-full bg-emerald-500" : "h-2 w-2 rounded-full bg-muted-foreground/40"} />
          <span className="flex-1 font-medium">{r.name}</span>
          <span className="text-muted-foreground">{data?.conditions[r.condition]} · {r.days}d {r.direction} {data?.references[r.reference]}</span>
        </button>
      ))}

      {draft && (
        <div className="grid gap-3 rounded-md border bg-muted/20 p-3">
          <div className="flex items-center gap-2">
            <Input value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="Rule name" className="h-8 flex-1" />
            <Switch checked={draft.enabled} onCheckedChange={v => set({ enabled: v })} aria-label="Enabled" />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <IconSelect icon={CalendarClock} value={draft.reference} onChange={v => set({ reference: v })} options={refs} />
            <IconSelect icon={Hourglass} value={draft.condition} onChange={v => set({ condition: v, conditionStep: v === "prep_open" ? draft.conditionStep : null })} options={conds} />
          </div>
          {draft.condition === "prep_open" && (
            <IconSelect icon={Hourglass} value={draft.conditionStep ?? ""} onChange={v => set({ conditionStep: v })}
              options={STEPS.map(s => ({ value: s, label: s }))} />
          )}
          <div className="flex items-center gap-2 text-xs">
            <Input type="number" min={0} value={draft.days} onChange={e => set({ days: Math.max(0, Number(e.target.value)) })} className="h-8 w-20" />
            <span>days</span>
            <IconSelect icon={CalendarClock} value={draft.direction} onChange={v => set({ direction: v as Rule["direction"] })} className="w-40"
              options={[{ value: "after", label: "after (delay)" }, { value: "before", label: "before (warning)" }]} />
            <span className="text-muted-foreground">the reference date</span>
          </div>
          <IconMultiSelect icon={Users} value={draft.recipients} onChange={v => set({ recipients: v })} placeholder="Recipients"
            options={users.map(u => ({ value: u.id, label: u.name }))} />
          <div className="grid gap-1.5">
            <Input value={draft.subject} onChange={e => set({ subject: e.target.value })} placeholder="Subject (empty = HVAC delay alert: {{regra}} ({{total}}))" className="h-8" />
            <Textarea value={draft.body} onChange={e => set({ body: e.target.value })} rows={3} placeholder="Line for each job" />
            <p className="text-[10px] text-muted-foreground">Variables: {VARS.map(v => `{{${v}}}`).join(" ")}</p>
          </div>
          <div className="rounded-md border bg-background p-2 text-[11px]">
            <p className="mb-1 flex items-center gap-1 text-muted-foreground"><Mail className="h-3 w-3" />Preview (sample job)</p>
            <p className="whitespace-pre-wrap">{render(draft.body)}</p>
          </div>
          <div className="flex justify-end gap-2">
            {draft.id && (
              <Button size="sm" variant="ghost" className="mr-auto gap-1.5 text-destructive" disabled={remove.isPending} onClick={() => remove.mutate(draft.id!)}>
                <Trash2 className="h-3.5 w-3.5" />Delete
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button size="sm" className="gap-1.5" disabled={invalid || save.isPending} onClick={() => save.mutate(draft)}>
              {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
