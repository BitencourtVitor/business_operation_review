import { cn } from "@/lib/utils"

// O nome da obra no Machines vem "Cliente - Jobsite". Cliente em cima, menor; jobsite em destaque e inteiro,
// quebrando linha em vez de cortar. Obra particular sem cliente mostra só o nome.
export function splitSite(title?: string | null) {
  const t = (title ?? "").trim()
  const i = t.indexOf(" - ")
  return i > 0 ? { client: t.slice(0, i).trim(), jobsite: t.slice(i + 3).trim() } : { client: "", jobsite: t }
}

export function SiteName({ title, className }: { title?: string | null; className?: string }) {
  const { client, jobsite } = splitSite(title)
  return (
    <span className={cn("block min-w-0", className)}>
      {client && <span className="block text-[11px] font-normal leading-tight text-muted-foreground">{client}</span>}
      <span className="block break-words leading-snug">{jobsite || "-"}</span>
    </span>
  )
}
