"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { BadgeDollarSign, Banknote, Building2, CircleDollarSign, Hash, NotebookPen, Repeat, Save, Tractor, Truck, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldInput, FieldTextarea, IconSelect, MoneyInput } from "@/components/common/form-fields"
import { MODAL, MODAL_BODY, MODAL_FOOT, MODAL_HEAD } from "./block"
import { SearchableSelect } from "@/components/common/searchable-select"
import { machinesService, type MachineRow, type MachineTypeRow, type SupplierRow } from "@/services/machines.service"

// Cadastro de máquina como no Machines: unidade, tipo, própria ou alugada (fornecedor, cobrança e tarifas).
export function MachineForm({ machine, types, onClose }: { machine: MachineRow | null; types: MachineTypeRow[]; onClose: () => void }) {
  const qc = useQueryClient()
  const suppliers = useQuery({ queryKey: ["machines", "suppliers"], queryFn: () => machinesService.table<SupplierRow>("suppliers") })
  const [m, setM] = useState<Partial<MachineRow>>(() => machine ?? { ownership_type: "rented", billing_type: "daily", ativo: true })
  const set = (k: keyof MachineRow, v: unknown) => setM(x => ({ ...x, [k]: v }))
  const alugada = m.ownership_type === "rented"
  const save = useMutation({
    mutationFn: () => machinesService.save("machines", {
      unit_number: m.unit_number?.trim(), machine_type_id: m.machine_type_id, ownership_type: m.ownership_type,
      supplier_id: alugada ? m.supplier_id || null : null, billing_type: alugada ? m.billing_type : null,
      daily_rate: alugada ? m.daily_rate ?? null : null, weekly_rate: alugada ? m.weekly_rate ?? null : null,
      monthly_rate: alugada ? m.monthly_rate ?? null : null, notas: m.notas || null, ativo: m.ativo ?? true,
    }, machine?.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success(machine ? "Machine updated" : "Machine created"); onClose() },
    onError: (e: Error) => toast.error(e.message),
  })
  const ok = !!m.unit_number?.trim() && !!m.machine_type_id && (!alugada || !!m.supplier_id)

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className={`${MODAL} sm:max-w-lg`}>
        <DialogHeader className={MODAL_HEAD}>
          <Tractor className="h-4 w-4 shrink-0 text-muted-foreground" />
          <DialogTitle className="text-base">{machine ? `Edit ${machine.unit_number}` : "New Machine"}</DialogTitle>
        </DialogHeader>
        <div className={`${MODAL_BODY} grid content-start gap-3 sm:grid-cols-2`}>
          <Field label="Unit number"><FieldInput icon={Hash} value={m.unit_number ?? ""} onChange={v => set("unit_number", v)} placeholder="B854804" /></Field>
          <Field label="Ownership">
            <IconSelect icon={Building2} value={m.ownership_type ?? "rented"} onChange={v => set("ownership_type", v)}
              options={[{ value: "rented", label: "Rented" }, { value: "owned", label: "Owned" }]} />
          </Field>
          <Field label="Type" className="sm:col-span-2">
            <SearchableSelect icon={Tractor} className="w-full max-w-none" value={m.machine_type_id || "All"} onValueChange={v => set("machine_type_id", v === "All" ? null : v)}
              allLabel="Choose" placeholder="Choose" options={types.map(t => ({ value: t.id, label: t.is_attachment ? `${t.nome} (extension)` : t.nome }))} />
          </Field>
          {alugada && (
            <>
              <Field label="Supplier">
                <IconSelect icon={Truck} value={m.supplier_id ?? ""} onChange={v => set("supplier_id", v || null)}
                  options={[{ value: "", label: "Choose" }, ...(suppliers.data ?? []).map(s => ({ value: s.id, label: s.nome }))]} />
              </Field>
              <Field label="Billing">
                <IconSelect icon={Repeat} value={m.billing_type ?? "daily"} onChange={v => set("billing_type", v)}
                  options={[{ value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }]} />
              </Field>
              {/* As três tarifas numa linha, com máscara de dinheiro. */}
              <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
                <Field label="Daily rate"><MoneyInput icon={BadgeDollarSign} value={m.daily_rate ?? null} onChange={v => set("daily_rate", v)} /></Field>
                <Field label="Weekly rate"><MoneyInput icon={CircleDollarSign} value={m.weekly_rate ?? null} onChange={v => set("weekly_rate", v)} /></Field>
                <Field label="Monthly rate"><MoneyInput icon={Banknote} value={m.monthly_rate ?? null} onChange={v => set("monthly_rate", v)} /></Field>
              </div>
            </>
          )}
          <Field label="Notes" className="sm:col-span-2"><FieldTextarea icon={NotebookPen} rows={2} value={m.notas ?? ""} onChange={v => set("notas", v)} /></Field>
        </div>
        <DialogFooter className={MODAL_FOOT}>
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={!ok || save.isPending}><Save className="h-4 w-4" /> {save.isPending ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
