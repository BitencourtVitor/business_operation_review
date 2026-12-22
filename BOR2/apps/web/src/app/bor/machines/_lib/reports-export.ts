import * as XLSX from "xlsx"
import { toast } from "sonner"
import { EVENT_TYPES } from "./event-types"
import { STATUS } from "./status"

// PDF e Excel dos relatórios do Machine Management (MA-15), com as colunas e o agrupamento de
// lib/reportGenerator.ts e lib/excelGenerator.ts do Premium Machines. O PDF segue o padrão do BOR
// (HTML numa janela e a impressão do navegador), sem biblioteca de PDF.

type Money = number | null
type Ext = { unitNumber: string; type: string }
export type AllocationRow = {
  unitNumber: string; description: string; machineType: string; ownershipType: string; siteTitle: string
  constructionType: string | null; lotBuildingNumber: string | null; status: string; inDowntime: boolean
  extensions: Ext[]; allocationStart: string | null; endDate: string | null; daysRemaining: number | null
  daysInState: number | null; validCost: Money; creditAmount: Money
}
type HistoryEvent = {
  id: string; eventType: string; status: string; date: string; siteTitle: string | null; constructionType: string | null
  lotBuildingNumber: string | null; createdBy: string; notes: string; cycleCost: Money; cycleCredit: Money; cycleOpen: boolean
}
export type MachineHistory = {
  unitNumber: string; machineType: string; ownershipType: string; supplier: string; currentStatus: string; events: HistoryEvent[]
}
type Additional = { type: string; title: string; description: string }
export type MaintenanceRow = {
  machineId: string; unitNumber: string; machineType: string; start: string; end: string | null; durationDays: number
  ongoing: boolean; siteTitle: string; category: string; description: string; startNotes: string; endNotes: string
  additional: Additional[]; createdBy: string; closedBy: string
}
export type CreditRow = {
  unitNumber: string; supplier: string; machineType: string; siteTitle: string; siteAddress: string; start: string
  dueDate: string | null; end: string | null; ongoing: boolean; totalDays: number; validDays: number; invalidDays: number
  maintenancePeriods: { start: string; end: string; days: number; description: string }[]; validCost: Money; creditAmount: Money
}
export type BackchargeRow = {
  date: string; unitNumber: string; machineType: string; siteTitle: string; siteAddress: string; subcontractors: string[]
  problemDescription: string; correctionDescription: string; notes: string; createdBy: string; createdAt: string
  receiptLinks: string[]; allocationCost: Money
}
export type SiteEvents = {
  title: string; address: string; city: string
  events: { eventType: string; date: string; unitNumber: string; backcharge: boolean; allocationCost: Money }[]
}

const usd = (n: Money) => (n == null ? "-" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }))
const day = (s: string | null) => (s ? `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}` : "-")
const dateTime = (s: string | null) =>
  s ? new Date(s).toLocaleString("en-US", { month: "2-digit", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" }) : "-"
const eventLabel = (t: string) => EVENT_TYPES[t]?.label ?? (t === "extension_detach" ? "End of extension allocation" : t)
const house = (ct: string | null, n: string | null) =>
  ct === "house" ? (n ? `House ${n}` : "House") : ct === "building" && n ? `Building ${n}` : ""
const reason = (c: string) => (c === "preventive" ? "Preventive" : c === "corrective" ? "Corrective" : "Other")
const additionalText = (items: Additional[]) =>
  items.map(a => `${reason(a.type)}: ${a.title || "-"}${a.description ? ` - ${a.description}` : ""}`).join(" | ")
const statusLabel = (s: string, ownership: string) =>
  s === "available" && ownership === "rented" ? "Returned" : (STATUS[s as keyof typeof STATUS]?.label ?? s)
const today = () => new Date().toISOString().slice(0, 10)

// O texto vem de evento digitado por gente: escapa antes de ir para o HTML.
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

function printHtml(title: string, period: string, body: string) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,Arial,sans-serif;font-size:11px;color:#1f2937;padding:24px}
h1{font-size:18px;margin-bottom:2px}.sub{color:#6b7280;margin-bottom:16px}
.group{background:#f0f0f0;padding:6px 8px;font-weight:700;margin:14px 0 6px;border-radius:4px;display:flex;justify-content:space-between}
.group small{font-weight:400;color:#6b7280}.lot{background:#f8f8f8;padding:4px 8px;margin:6px 0 4px 10px;font-weight:700;color:#6b7280}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0 4px 20px;border-bottom:1px solid #f3f4f6}
.chips{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.chip{border:1px solid currentColor;border-radius:4px;padding:1px 6px;font-size:9px;white-space:nowrap}
.ext{color:#8c8c8c;font-size:10px;padding-left:28px}
.card{border:1px solid #e5e7eb;border-radius:6px;padding:8px 10px;margin-bottom:6px;break-inside:avoid}
.muted{color:#6b7280}.bold{font-weight:700}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.badge{background:#fef3c7;color:#92400e;border-radius:3px;padding:0 4px;font-size:9px;margin-right:6px}
table{width:100%;border-collapse:collapse;font-size:10px;margin-bottom:8px}
th{background:#f3f4f6;text-align:left;padding:5px;border:1px solid #e5e7eb}td{padding:5px;border:1px solid #e5e7eb;vertical-align:top;white-space:pre-line}
.boxes{display:flex;gap:8px;margin:6px 0}.box{border:1px solid;border-radius:4px;padding:4px 8px;min-width:120px}
.bar{display:flex;height:8px;border-radius:4px;overflow:hidden;background:#e5e7eb;margin-top:3px}
@media print{body{padding:0}@page{margin:1cm}}
</style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(period)} &nbsp;·&nbsp; Generated: ${esc(dateTime(new Date().toISOString()))}</div>${body}</body></html>`
  const win = window.open("", "_blank", "width=1000,height=800")
  if (!win) {
    toast.error("Popup blocked. Allow popups to export the PDF.")
    return
  }
  win.document.write(html)
  win.document.close()
  win.onload = () => win.print()
}

function writeExcel(sheet: string, file: string, rows: Record<string, unknown>[]) {
  const ws = XLSX.utils.json_to_sheet(rows)
  const keys = Object.keys(rows[0] ?? {})
  ws["!cols"] = keys.map(k => ({ wch: Math.min(70, Math.max(10, k.length + 2, ...rows.map(r => String(r[k] ?? "").length + 2))) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, sheet)
  XLSX.writeFile(wb, `${file}_${today()}.xlsx`)
}

const chip = (text: string, color: string) => `<span class="chip" style="color:${color}">${esc(text)}</span>`

// ── Allocations ──────────────────────────────────────────────────────────────

const STATUS_PDF: Record<string, [string, string]> = {
  allocated: ["Active", "#16a34a"], in_transit: ["In transport", "#9333ea"], maintenance: ["In maintenance", "#ea580c"],
  exceeded: ["Active, due date exceeded", "#dc2626"],
}

export function allocationsPdf(rows: AllocationRow[], period: string) {
  const bySite = new Map<string, Map<string, AllocationRow[]>>()
  for (const r of rows) {
    const lot = house(r.constructionType, r.lotBuildingNumber) || "General / no house or building"
    const site = bySite.get(r.siteTitle) ?? new Map<string, AllocationRow[]>()
    site.set(lot, [...(site.get(lot) ?? []), r])
    bySite.set(r.siteTitle, site)
  }
  let body = ""
  for (const [site, lots] of bySite) {
    body += `<div class="group">${esc(site.toUpperCase())}</div>`
    for (const [lot, machines] of lots) {
      body += `<div class="lot">${esc(lot)}</div>`
      for (const r of machines) {
        const [label, color] = r.inDowntime ? STATUS_PDF.maintenance : (STATUS_PDF[r.status] ?? [r.status, "#646464"])
        const chips = [chip(label, color)]
        if (r.endDate) {
          chips.push(chip(`Due ${day(r.endDate)}`, "#646464"))
          if (r.daysRemaining != null) {
            chips.push(r.daysRemaining < 0
              ? chip(`Overdue by ${-r.daysRemaining} days`, "#dc2626")
              : chip(`${r.daysRemaining} days left`, "#16a34a"))
          }
        } else if (r.daysInState != null) chips.push(chip(`${r.daysInState} days in this state`, "#646464"))
        if (r.validCost != null) chips.push(chip(usd(r.validCost), "#1e1e1e"))
        body += `<div class="row"><span class="bold">${esc(`${r.unitNumber} - ${r.description || r.machineType}`)}</span><span class="chips">${chips.join("")}</span></div>`
        for (const x of r.extensions) body += `<div class="ext">+ Extension: ${esc(x.unitNumber)} (${esc(x.type)})</div>`
      }
    }
  }
  printHtml("Allocation Status", period, body || `<p class="muted">No allocations at the end of the period.</p>`)
}

export function allocationsExcel(rows: AllocationRow[]) {
  writeExcel("Allocation Status", "allocation_status", rows.map(r => ({
    Unit: r.unitNumber, Description: r.description, Type: r.machineType, Site: r.siteTitle,
    "House/Building": house(r.constructionType, r.lotBuildingNumber) || "-",
    Status: statusLabel(r.status, r.ownershipType) + (r.inDowntime ? " (Downtime)" : ""),
    Start: day(r.allocationStart), "Due date": day(r.endDate), "Days left": r.daysRemaining ?? "-",
    "Estimated cost": usd(r.validCost),
  })))
}

// ── Machine History ──────────────────────────────────────────────────────────

const STATUS_TEXT: Record<string, string> = { approved: "Approved", pending: "Pending", rejected: "Rejected" }

export function historyPdf(h: MachineHistory, period: string) {
  let body = `<div class="card"><div style="font-size:15px" class="bold">${esc(h.unitNumber)}</div><div class="muted">${esc(h.machineType)}</div>
<div class="boxes"><div><div class="muted">Ownership</div>${h.ownershipType === "owned" ? "Owned" : "Rented"}</div>
<div><div class="muted">Supplier</div>${esc(h.supplier || "N/A")}</div><div><div class="muted">Current status</div>${esc(statusLabel(h.currentStatus, h.ownershipType))}</div></div></div>
<div class="group">Event timeline</div>`
  if (!h.events.length) body += `<p class="muted">No events in the period.</p>`
  for (const e of h.events) {
    const where = [e.siteTitle && `Site: ${e.siteTitle}`, house(e.constructionType, e.lotBuildingNumber)].filter(Boolean).join(" | ")
    const flag = e.status === "rejected" ? `<span style="color:#dc2626">REJECTED</span>` : e.status === "pending" ? `<span style="color:#ea580c">PENDING</span>` : ""
    const cost = e.cycleCost != null
      ? `<div class="bold">${e.cycleOpen ? "Estimated cost of this allocation (open)" : "Final cost of this allocation"}: ${usd(e.cycleCost)}${e.cycleCredit ? ` &nbsp;·&nbsp; Maintenance credit: ${usd(e.cycleCredit)}` : ""}</div>`
      : ""
    body += `<div class="card" style="border-left:3px solid #e6e6e6"><div style="display:flex;justify-content:space-between"><span class="bold">${esc(eventLabel(e.eventType))}</span><span class="muted">${day(e.date)}</span></div>
${where ? `<div>${esc(where)}</div>` : ""}<div style="display:flex;justify-content:space-between" class="muted"><span>By: ${esc(e.createdBy || "N/A")}</span>${flag}</div>${cost}</div>`
  }
  printHtml("Machine History", period, body)
}

export function historyExcel(h: MachineHistory) {
  writeExcel("History", `history_${h.unitNumber}`, h.events.map(e => ({
    Date: ["transport_start", "transport_arrival", "downtime_start", "downtime_end"].includes(e.eventType) ? dateTime(e.date) : day(e.date),
    Event: eventLabel(e.eventType), Site: e.siteTitle ?? "-", "House/Building": house(e.constructionType, e.lotBuildingNumber) || "-",
    By: e.createdBy || "-", Status: STATUS_TEXT[e.status] ?? e.status, "Allocation cost": usd(e.cycleCost),
    "Credit (maintenance)": usd(e.cycleCredit), Notes: e.notes,
  })))
}

// ── Maintenance Time ─────────────────────────────────────────────────────────

const byUnitThenNewest = (rows: MaintenanceRow[]) =>
  [...rows].sort((a, b) => a.unitNumber.localeCompare(b.unitNumber, undefined, { numeric: true, sensitivity: "base" }) || b.start.localeCompare(a.start))
const duration = (r: MaintenanceRow) => `${r.durationDays} days${r.ongoing ? " (open)" : ""}`

export function maintenancePdf(rows: MaintenanceRow[], period: string) {
  const groups = new Map<string, MaintenanceRow[]>()
  for (const r of byUnitThenNewest(rows)) groups.set(r.machineId, [...(groups.get(r.machineId) ?? []), r])
  let body = groups.size ? "" : `<p class="muted">No maintenance found for the selected period.</p>`
  for (const items of groups.values()) {
    body += `<div class="group" style="background:#2d3748;color:#fff">${esc(`${items[0].unitNumber} - ${items[0].machineType || "Machine"}`)}<span>${items.length} maintenance record(s)</span></div>
<table><thead><tr><th>Period</th><th>Duration</th><th>Reason</th><th>Site</th><th>Details</th><th>Created by</th></tr></thead><tbody>`
    for (const r of items) {
      const details = [`Description: ${r.description || "-"}`, r.startNotes && `Start notes: ${r.startNotes}`, r.endNotes && `End notes: ${r.endNotes}`,
        r.additional.length ? `Additional maintenance:\n${additionalText(r.additional).replaceAll(" | ", "\n")}` : ""].filter(Boolean).join("\n")
      const corrective = r.category === "corrective" ? ` style="background:#fff7ed;color:#92400e;font-weight:700"` : ""
      body += `<tr><td>${esc(`${dateTime(r.start)}\n${r.end ? dateTime(r.end) : "Open"}`)}</td><td>${esc(duration(r))}</td><td${corrective}>${reason(r.category)}</td><td>${esc(r.siteTitle)}</td><td>${esc(details)}</td><td>${esc(r.createdBy || "-")}</td></tr>`
    }
    body += "</tbody></table>"
  }
  printHtml("Maintenance by Machine", period, body)
}

export function maintenanceExcel(rows: MaintenanceRow[]) {
  writeExcel("Maintenance", "maintenance_report", byUnitThenNewest(rows).map(r => ({
    Machine: r.unitNumber, Type: r.machineType, Site: r.siteTitle, Start: day(r.start), End: day(r.end), Duration: duration(r),
    Reason: reason(r.category), Description: r.description || "-", "Additional maintenance": additionalText(r.additional) || "-",
    "Start notes": r.startNotes || "-", "End notes": r.endNotes || "-", "Requested by": r.createdBy || "-", "Closed by": r.closedBy || "-",
  })))
}

// ── Allocation Credits ───────────────────────────────────────────────────────

export function creditsPdf(rows: CreditRow[], period: string) {
  let body = `<div class="group">Allocations in the period<small><span class="dot" style="background:#2e86c1"></span>Allocated &nbsp; <span class="dot" style="background:#ea580c"></span>Maintenance</small></div>`
  if (!rows.length) body += `<p class="muted">No allocations in the period.</p>`
  for (const a of rows) {
    const total = Math.max(1, a.totalDays)
    const maint = Math.min(100, (a.invalidDays / total) * 100)
    const periods = a.maintenancePeriods.map(p => `<div class="muted">${esc(`${day(p.start)} to ${day(p.end)} (${p.days}d): ${p.description}`)}</div>`).join("")
    body += `<div class="card"><div class="bold">${esc(`${a.unitNumber} - ${a.machineType}`)}</div>
<div class="muted">${esc(`${a.siteTitle}, ${a.siteAddress}`)}</div><div class="muted">Supplier: ${esc(a.supplier)}</div>
<div class="muted">${day(a.start)} to ${a.ongoing ? "ongoing" : day(a.end)}${a.dueDate ? ` &nbsp;·&nbsp; due ${day(a.dueDate)}` : ""}</div>
<div class="boxes"><div class="box" style="border-color:#2e86c1;color:#2e86c1">Active days<br><b>${a.validDays} days</b></div>
<div class="box" style="border-color:#ea580c;color:#ea580c">Inactive days (maint.)<br><b>${a.invalidDays} days</b></div></div>
${a.validCost != null ? `<div class="bold">Cost: ${usd(a.validCost)}${a.creditAmount ? ` &nbsp;·&nbsp; Maintenance credit: ${usd(a.creditAmount)}` : ""}</div>` : ""}
<div class="muted" style="margin-top:4px">Rental progress: ${a.totalDays} days</div>
<div class="bar"><div style="width:${100 - maint}%;background:#2e86c1"></div><div style="width:${maint}%;background:#ea580c"></div></div>${periods}</div>`
  }
  printHtml("Payments by Allocation", period, body)
}

export function creditsExcel(rows: CreditRow[]) {
  const data = rows.map(a => ({
    Supplier: a.supplier, Unit: a.unitNumber, Type: a.machineType, Site: a.siteTitle, Address: a.siteAddress,
    Start: day(a.start), "Due date": day(a.dueDate), End: a.ongoing ? "Ongoing" : day(a.end), "Total days": a.totalDays,
    "Active days": a.validDays, "Inactive days (maintenance)": a.invalidDays, Cost: usd(a.validCost),
    "Credit (maintenance)": usd(a.creditAmount),
    "Maintenance periods": a.maintenancePeriods.map(p => `${day(p.start)} to ${day(p.end)} (${p.days}d)`).join("; ") || "-",
  }))
  writeExcel("Allocations", "payments_by_allocation", data)
}

// ── Backcharges ──────────────────────────────────────────────────────────────

export function backchargesPdf(rows: BackchargeRow[], period: string) {
  const body = `<div class="sub">Total: ${rows.length} backcharge(s)</div><table><thead><tr style="background:#f59e0b"><th>Date</th><th>Machine</th><th>Site</th><th>Subcontractors</th><th>Description</th><th>Allocation cost</th></tr></thead><tbody>${
    rows.map(b => `<tr><td>${day(b.date)}</td><td>${esc(b.unitNumber || "-")}</td><td>${esc(b.siteTitle)}</td><td>${esc(b.subcontractors.join(", ") || "-")}</td><td>${esc(b.problemDescription || "-")}</td><td>${usd(b.allocationCost)}</td></tr>`).join("")
  }</tbody></table>`
  printHtml("Backcharges", period, body)
}

export function backchargesExcel(rows: BackchargeRow[]) {
  writeExcel("Backcharges", "backcharges", rows.map(b => ({
    Date: day(b.date), Machine: b.unitNumber || "-", "Machine type": b.machineType || "-", Site: b.siteTitle, Address: b.siteAddress,
    Subcontractors: b.subcontractors.join(", ") || "-", "Problem description": b.problemDescription || "-",
    "Correction description": b.correctionDescription || "-", Notes: b.notes || "-", "Registered by": b.createdBy || "-",
    "Created at": dateTime(b.createdAt), Receipts: b.receiptLinks.join(" ") || "-", "Allocation cost": usd(b.allocationCost),
  })))
}

// ── Events by Site ───────────────────────────────────────────────────────────

const EVENT_HEX: Record<string, string> = {
  start_allocation: "#2e86c1", end_allocation: "#dc2626", downtime_start: "#ea580c", downtime_end: "#16a34a",
  transport_start: "#0d9488", transport_arrival: "#06b6d4", request_allocation: "#9333ea", extension_attach: "#f39c12",
  extension_detach: "#e67e22",
}

export function eventsBySitePdf(sites: SiteEvents[], period: string) {
  let body = sites.length ? "" : `<p class="muted">No events in the period.</p>`
  for (const s of sites) {
    body += `<div class="group"><span>${esc(s.title.toUpperCase())}<br><small>${esc([s.address, s.city].filter(Boolean).join(" · "))}</small></span><small>${s.events.length} event(s)</small></div>`
    for (const e of s.events) {
      body += `<div class="row" style="padding-left:4px"><span><span class="dot" style="background:${EVENT_HEX[e.eventType] ?? "#646464"}"></span>${esc(eventLabel(e.eventType))} <b>${esc(e.unitNumber || "-")}</b></span><span>${e.backcharge ? `<span class="badge">BACKCHARGE</span>` : ""}<span class="muted">${day(e.date)}</span></span></div>`
      if (e.eventType === "start_allocation" && e.allocationCost != null) body += `<div class="ext"><i>Allocation cost: ${usd(e.allocationCost)}</i></div>`
    }
  }
  printHtml("Events by Site", period, body)
}

export function eventsBySiteExcel(sites: SiteEvents[]) {
  writeExcel("Events by Site", "events_by_site", sites.flatMap(s => s.events.map(e => ({
    Site: s.title, Address: [s.address, s.city].filter(Boolean).join(", ") || "-", Date: day(e.date), Event: eventLabel(e.eventType),
    Machine: e.unitNumber || "-", Backcharge: e.backcharge ? "Yes" : "No",
    "Allocation cost": e.eventType === "start_allocation" ? usd(e.allocationCost) : "-",
  }))))
}
