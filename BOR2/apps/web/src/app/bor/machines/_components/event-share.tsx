"use client"

import { useEffect, useState } from "react"
import { Copy, Download, Share2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MODAL, MODAL_BODY, MODAL_FOOT, MODAL_HEAD } from "./block"
import { EVENT_TYPES } from "../_lib/event-types"
import { splitSite } from "./site-name"

export type ShareInfo = {
  eventType: string; unit: string; machineType: string; supplier: string; site: string
  date: string; endDate: string; construction: string; createdBy: string; recordedBy: string; validatedBy: string; notes: string
}

// Resumo do evento em imagem, para colar no WhatsApp (o EventSummaryPopover do Machines). Desenhado direto
// no canvas para não trazer biblioteca de captura de tela.
function draw(info: ShareInfo): HTMLCanvasElement {
  const t = EVENT_TYPES[info.eventType]
  const W = 720, P = 32, font = getComputedStyle(document.body).fontFamily
  const { client, jobsite } = splitSite(info.site)
  const rows: [string, string][] = ([
    ["DATE", info.endDate ? `${info.date} to ${info.endDate}` : info.date],
    ["JOBSITE", [client, jobsite].filter(Boolean).join("\n")],
    ["CONSTRUCTION", info.construction],
    ["EQUIPMENT", [info.unit, info.machineType].filter(Boolean).join(" · ")],
    ["SUPPLIER", info.supplier],
    ["CREATED BY", info.createdBy],
    ["RECORDED BY", info.recordedBy],
    ["VALIDATED BY", info.validatedBy],
    ["NOTES", info.notes],
  ] as [string, string][]).filter(([, v]) => v)
  const c = document.createElement("canvas")
  const ctx = c.getContext("2d")!
  // quebra de linha simples por palavra, na largura útil
  const wrap = (txt: string, width: number) => txt.split("\n").flatMap(par => {
    const out: string[] = []; let line = ""
    for (const w of par.split(" ")) {
      const next = line ? `${line} ${w}` : w
      if (ctx.measureText(next).width > width && line) { out.push(line); line = w } else line = next
    }
    return [...out, line]
  })
  ctx.font = `500 18px ${font}`
  const blocks = rows.map(([k, v]) => [k, wrap(v, W - P * 2)] as const)
  const H = 120 + blocks.reduce((h, [, l]) => h + 26 + l.length * 26 + 14, 0) + 56
  c.width = W * 2; c.height = H * 2
  ctx.scale(2, 2)
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = t.hex; ctx.fillRect(0, 0, W, 8)
  ctx.globalAlpha = 0.08; ctx.fillRect(0, 8, W, 100); ctx.globalAlpha = 1
  ctx.fillStyle = t.hex; ctx.font = `700 28px ${font}`; ctx.fillText(t.label, P, 56)
  ctx.fillStyle = "#475569"; ctx.font = `500 18px ${font}`; ctx.fillText(info.unit || "Request", P, 88)
  let y = 140
  for (const [k, lines] of blocks) {
    ctx.fillStyle = "#64748b"; ctx.font = `700 13px ${font}`; ctx.fillText(k, P, y)
    y += 26
    ctx.fillStyle = "#0f172a"; ctx.font = `500 18px ${font}`
    for (const l of lines) { ctx.fillText(l, P, y); y += 26 }
    y += 14
  }
  ctx.fillStyle = "#e2e8f0"; ctx.fillRect(P, H - 48, W - P * 2, 1)
  ctx.fillStyle = "#94a3b8"; ctx.font = `700 12px ${font}`; ctx.fillText("PREMIUM GROUP · MACHINE MANAGEMENT", P, H - 22)
  return c
}

export function EventShare({ info, onClose }: { info: ShareInfo; onClose: () => void }) {
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)
  useEffect(() => {
    draw(info).toBlob(b => b && setImg({ url: URL.createObjectURL(b), blob: b }), "image/png")
  }, [info])
  const nome = `event-${info.unit || "request"}-${info.date.replaceAll("/", "-")}.png`
  const copiar = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": img!.blob })])
      toast.success("Image copied, paste it on WhatsApp")
    } catch { toast.error("Could not copy; use Download") }
  }
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className={`${MODAL} sm:max-w-md`}>
        <DialogHeader className={MODAL_HEAD}>
          <Share2 className="h-4 w-4 shrink-0 text-muted-foreground" />
          <DialogTitle className="text-base">Share Event</DialogTitle>
        </DialogHeader>
        <div className={MODAL_BODY}>
          {img ? <img src={img.url} alt="Event summary" className="w-full rounded-lg border" /> : <p className="text-sm text-muted-foreground">Drawing...</p>}
        </div>
        <DialogFooter className={MODAL_FOOT}>
          <a href={img?.url} download={nome} aria-disabled={!img}><Button variant="outline" disabled={!img}><Download className="h-4 w-4" /> Download</Button></a>
          <Button onClick={copiar} disabled={!img}><Copy className="h-4 w-4" /> Copy image</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
