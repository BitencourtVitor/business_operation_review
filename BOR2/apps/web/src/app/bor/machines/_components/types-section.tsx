"use client"

import { useMemo, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ImageUp, Pencil, Puzzle, Save, Tractor, Trash2, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { Field, FieldInput } from "@/components/common/form-fields"
import { MODAL, MODAL_BODY, MODAL_FOOT, MODAL_HEAD } from "./block"
import { API_URL } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"
import { HoldButton } from "@/components/common/hold-button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { machinesService, type MachineRow, type MachineTypeRow } from "@/services/machines.service"
import { TypeImage, typeImageKey } from "./type-image"

// Tipos de máquina e extensões (is_attachment), com a foto de cada um (MA-10) e quantas unidades tem.
export function TypesSection({ types, machines, query, edit, setEdit }: {
  types: MachineTypeRow[]; machines: MachineRow[]; query: string; edit: TypeDraft | null; setEdit: (t: TypeDraft | null) => void
}) {
  const qc = useQueryClient()
  const units = useMemo(() => machines.reduce((m, x) => m.set(x.machine_type_id, (m.get(x.machine_type_id) ?? 0) + 1), new Map<string, number>()), [machines])
  const list = types.filter(t => t.nome.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(a.is_attachment) - Number(b.is_attachment) || (units.get(b.id) ?? 0) - (units.get(a.id) ?? 0) || a.nome.localeCompare(b.nome))
  const remove = useMutation({
    mutationFn: (id: string) => machinesService.remove("machine_types", id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines"] }); toast.success("Type deleted") },
    onError: (e: Error) => toast.error(e.message.includes("foreign key") ? "This type is still in use by a machine or an allocation request." : e.message),
  })
  return (
    <>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto">
        {list.length === 0 && <p className="p-4 text-sm text-muted-foreground">No type matches.</p>}
        {list.map(t => (
          <div key={t.id} className="group flex items-center gap-3 px-4 py-2 text-sm">
            <TypeImage typeId={t.id} attachment={t.is_attachment} />
            <span className="min-w-0 flex-1 break-words">{t.nome}{t.is_attachment && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Extension</span>}</span>
            <span className="w-20 text-right text-xs tabular-nums text-muted-foreground">{units.get(t.id) ?? 0} units</span>
            <Button size="icon" variant="ghost" className="h-7 w-7 opacity-60 group-hover:opacity-100" aria-label={`Edit ${t.nome}`}
              onClick={() => setEdit({ id: t.id, nome: t.nome, is_attachment: t.is_attachment })}><Pencil className="h-3.5 w-3.5" /></Button>
            {units.get(t.id) ? (
              <TooltipProvider delay={200}>
                <Tooltip>
                  <TooltipTrigger render={<span className="inline-flex" />}>
                    <Button size="icon" variant="ghost" className="h-7 w-7" disabled aria-label={`${t.nome} is in use`}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </TooltipTrigger>
                  <TooltipContent>Used by {units.get(t.id)} {units.get(t.id) === 1 ? "machine" : "machines"}. Move them to another type first.</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ) : (
              <HoldButton tone="danger" aria-label={`Hold to delete ${t.nome}`} onConfirmar={() => remove.mutate(t.id)} className="h-7 w-7">
                <Trash2 className="h-3.5 w-3.5" />
              </HoldButton>
            )}
          </div>
        ))}
      </div>
      {edit && <TypeForm draft={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

export type TypeDraft = { id?: string; nome: string; is_attachment: boolean }

// Criar e editar tipo em modal (MA-33): nome, se é extensão e a foto, com prévia antes de salvar.
function TypeForm({ draft, onClose }: { draft: TypeDraft; onClose: () => void }) {
  const qc = useQueryClient()
  const [t, setT] = useState(draft)
  const [file, setFile] = useState<File | null>(null)
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  const save = useMutation({
    mutationFn: async () => {
      const row = await machinesService.save("machine_types", { nome: t.nome.trim(), is_attachment: t.is_attachment }, t.id) as { id?: string } | undefined
      const id = t.id ?? row?.id
      if (file && id) {
        const body = new FormData()
        body.append("file", file)
        const r = await fetch(`${API_URL}/api/v1/machines/type-image/${id}`, { method: "PUT", headers: { Authorization: `Bearer ${useAuthStore.getState().token ?? ""}` }, body })
        if (!r.ok) throw new Error("Type saved, but the image upload failed.")
        qc.invalidateQueries({ queryKey: typeImageKey(id) })
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["machines", "machine_types"] }); toast.success(t.id ? "Type updated" : "Type created"); onClose() },
    onError: (e: Error) => toast.error(e.message),
  })
  const Icon = t.is_attachment ? Puzzle : Tractor
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className={`${MODAL} sm:max-w-md`}>
        <DialogHeader className={MODAL_HEAD}>
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <DialogTitle className="min-w-0 text-base">{t.id ? `Edit ${draft.nome}` : "New Machine Type"}</DialogTitle>
        </DialogHeader>
        <form id="type-form" className={`${MODAL_BODY} grid content-start gap-4`} onSubmit={e => { e.preventDefault(); if (t.nome.trim()) save.mutate() }}>
          <div className="flex items-center gap-4 rounded-lg border bg-muted/30 p-3">
            <span className="flex h-20 w-28 shrink-0 items-center justify-center rounded-md bg-background/60">
              {preview ? <img src={preview} alt="" className="max-h-full max-w-full object-contain" />
                : t.id ? <TypeImage typeId={t.id} attachment={t.is_attachment} className="h-20 w-28" /> : <Icon className="h-6 w-6 text-muted-foreground" />}
            </span>
            <div className="grid gap-1.5">
              <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted">
                <ImageUp className="h-4 w-4" /> {file ? "Choose another image" : "Choose image"}
                <input type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} />
              </label>
              <p className="text-[11px] text-muted-foreground">PNG with transparent background works best. Up to 5 MB.</p>
            </div>
          </div>
          <Field label="Name"><FieldInput icon={Icon} autoFocus value={t.nome} onChange={v => setT({ ...t, nome: v })} placeholder="Boomlift - 85K" /></Field>
          <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
            <span><span className="block font-medium">Extension</span><span className="block text-xs text-muted-foreground">Goes on another machine, like fork extensions.</span></span>
            <Switch checked={t.is_attachment} onCheckedChange={v => setT({ ...t, is_attachment: v })} />
          </label>
        </form>
        <DialogFooter className={MODAL_FOOT}>
          <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Cancel</Button>
          <Button type="submit" form="type-form" disabled={!t.nome.trim() || save.isPending}><Save className="h-4 w-4" /> {save.isPending ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
