"use client"

import { useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileText, Paperclip, Trash2, Upload, X } from "lucide-react"
import { toast } from "sonner"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { HoldButton } from "@/components/common/hold-button"
import { API_URL } from "@/lib/api"
import { useAuthStore } from "@/store/auth.store"

export type EventFile = { name: string; path: string; size: number }
const auth = () => ({ Authorization: `Bearer ${useAuthStore.getState().token ?? ""}` })
const BASE = `${API_URL}/api/v1/machines`
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/")

// Caminho de um arquivo do bucket "Allocation Documents". Aceita o caminho puro ou a URL pública antiga do
// Supabase, que o Machines guardou nos recibos e nas confirmações (MA-17).
export function filePath(pathOrUrl: string) {
  const i = pathOrUrl.indexOf("/Allocation%20Documents/")
  return i >= 0 ? decodeURIComponent(pathOrUrl.slice(i + "/Allocation%20Documents/".length)) : pathOrUrl
}

export async function uploadEventFile(eventId: string, file: File, kind?: "receipt" | "confirmation"): Promise<EventFile> {
  const body = new FormData()
  body.append("file", file)
  const r = await fetch(`${BASE}/event-files/${eventId}${kind ? `?kind=${kind}` : ""}`, { method: "POST", headers: auth(), body })
  if (!r.ok) throw new Error(`Upload of ${file.name} failed`)
  return (await r.json()).data
}

// Visualizador: PDF e imagem abrem dentro do BOR; outros tipos só baixam.
export function FileViewer({ file, onClose }: { file: { name: string; path: string }; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["machines", "file", file.path],
    staleTime: Infinity,
    queryFn: async () => {
      const r = await fetch(`${BASE}/files/Allocation%20Documents/${enc(file.path)}`, { headers: auth() })
      if (!r.ok) throw new Error("File not found")
      const blob = await r.blob()
      return { url: URL.createObjectURL(blob), type: blob.type }
    },
  })
  const pdf = data?.type.includes("pdf"), img = data?.type.startsWith("image/")
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8">
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 break-words">{file.name}</span>
            {data && <a href={data.url} download={file.name} className={buttonVariants({ size: "sm", variant: "outline" })}><Download className="h-4 w-4" /> Download</a>}
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border bg-muted/30">
          {isLoading && <p className="p-4 text-sm text-muted-foreground">Loading...</p>}
          {pdf && <iframe src={data!.url} title={file.name} className="h-full w-full" />}
          {img && <img src={data!.url} alt={file.name} className="mx-auto max-h-full object-contain" />}
          {data && !pdf && !img && <p className="p-4 text-sm text-muted-foreground">No preview for this file type. Use Download.</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function FileRow({ name, size, onOpen, onRemove }: { name: string; size?: number; onOpen?: () => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
      <button type="button" onClick={onOpen} disabled={!onOpen} className="flex min-w-0 flex-1 items-center gap-2 text-left enabled:hover:underline">
        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 break-words">{name}</span>
      </button>
      {size !== undefined && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{Math.max(1, Math.round(size / 1024))} KB</span>}
      {onOpen
        ? <HoldButton tone="danger" aria-label={`Hold to delete ${name}`} onConfirmar={onRemove} className="h-7 w-7"><Trash2 className="h-3.5 w-3.5" /></HoldButton>
        : <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${name}`} onClick={onRemove}><X className="h-4 w-4" /></Button>}
    </div>
  )
}

export function PickFiles({ label, onPick, busy }: { label: string; onPick: (files: File[]) => void; busy?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={ref} type="file" multiple hidden onChange={e => { onPick([...(e.target.files ?? [])]); e.target.value = "" }} />
      <Button type="button" size="sm" variant="outline" className="w-fit" disabled={busy} onClick={() => ref.current?.click()}>
        <Upload className="h-4 w-4" /> {busy ? "Uploading..." : label}
      </Button>
    </>
  )
}

// Quantos documentos cada evento tem, numa consulta só para a lista inteira (MA-29).
export function useEventFileCounts() {
  return useQuery({
    queryKey: COUNTS,
    queryFn: async () => {
      const r = await fetch(`${BASE}/event-file-counts`, { headers: auth() })
      return r.ok ? ((await r.json()).data as Record<string, number>) : {}
    },
  })
}
const COUNTS = ["machines", "event-file-counts"]

// Clipe de anexos do evento (EventDocumentPopover do Machines): só aparece quando o evento tem documento,
// com o número deles (MA-29); a lista só é buscada quando abre.
export function EventFilesButton({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<EventFile | null>(null)
  const counts = useEventFileCounts()
  const n = counts.data?.[eventId] ?? 0
  const { data, isLoading } = useQuery({
    queryKey: ["machines", "event-files", eventId],
    enabled: open,
    queryFn: async () => {
      const r = await fetch(`${BASE}/event-files/${eventId}`, { headers: auth() })
      return r.ok ? ((await r.json()).data as EventFile[]) : []
    },
  })
  if (!n) return null
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger aria-label={`${n} ${n === 1 ? "document" : "documents"}`} className={buttonVariants({ size: "sm", variant: "outline", className: "h-7 gap-1 px-2 tabular-nums" })}>
          <Paperclip className="h-3.5 w-3.5" />{n}
        </PopoverTrigger>
        <PopoverContent align="end" className="grid w-72 gap-1 p-2">
          <p className="px-1 text-xs font-medium text-muted-foreground">Documents</p>
          {isLoading && <p className="px-1 text-sm text-muted-foreground">Loading...</p>}
          {data?.length === 0 && <p className="px-1 text-sm text-muted-foreground">No document attached.</p>}
          {data?.map(f => (
            <button key={f.path} type="button" onClick={() => { setOpen(false); setView(f) }}
              className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-muted">
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 break-words">{f.name}</span>
            </button>
          ))}
        </PopoverContent>
      </Popover>
      {view && <FileViewer file={view} onClose={() => setView(null)} />}
    </>
  )
}

// Documentos do evento: no evento já gravado, envia e apaga na hora; no evento novo, guarda os arquivos
// escolhidos em `pending` e o formulário envia depois de criar o evento (a pasta leva o id dele).
export function EventDocuments({ eventId, pending, setPending, onCount }: { eventId?: string; pending: File[]; setPending: (f: File[]) => void; onCount?: (n: number) => void }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<EventFile | null>(null)
  const key = ["machines", "event-files", eventId]
  const { data = [] } = useQuery({
    queryKey: key,
    enabled: !!eventId,
    queryFn: async () => {
      const r = await fetch(`${BASE}/event-files/${eventId}`, { headers: auth() })
      return r.ok ? ((await r.json()).data as EventFile[]) : []
    },
  })
  useEffect(() => { onCount?.(data.length + pending.length) }, [data.length, pending.length, onCount])
  const enviar = async (files: File[]) => {
    if (!eventId) return setPending([...pending, ...files])
    setBusy(true)
    try {
      for (const f of files) await uploadEventFile(eventId, f)
      toast.success(files.length === 1 ? "Document added" : `${files.length} documents added`)
    } catch (e) { toast.error((e as Error).message) }
    setBusy(false)
    qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: COUNTS })
  }
  const apagar = async (f: EventFile) => {
    const r = await fetch(`${BASE}/event-files/${eventId}/${encodeURIComponent(f.path.split("/").pop()!)}`, { method: "DELETE", headers: auth() })
    if (r.ok) { toast.success("Document deleted"); qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: COUNTS }) } else toast.error("Could not delete the document")
  }
  return (
    <div className="grid gap-1.5 sm:col-span-2">
      <p className="flex items-center gap-1.5 text-sm font-medium"><Paperclip className="h-4 w-4 text-muted-foreground" /> Documents</p>
      <div className="grid gap-1">
        {data.map(f => <FileRow key={f.path} name={f.name} size={f.size} onOpen={() => setView(f)} onRemove={() => apagar(f)} />)}
        {pending.map((f, i) => <FileRow key={i} name={f.name} size={f.size} onRemove={() => setPending(pending.filter((_, j) => j !== i))} />)}
      </div>
      <PickFiles label="Add documents" onPick={enviar} busy={busy} />
      {view && <FileViewer file={view} onClose={() => setView(null)} />}
    </div>
  )
}
