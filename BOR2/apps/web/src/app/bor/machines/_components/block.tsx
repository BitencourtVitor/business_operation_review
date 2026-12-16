// Bloco com borda e cabeçalho de fundo próprio, o mesmo desenho do Progress Release.
export function Block({ icon: Icon, title, count, actions, className, children }: {
  icon: React.ElementType; title: React.ReactNode; count?: number; actions?: React.ReactNode; className?: string; children: React.ReactNode
}) {
  return (
    <section className={`flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card ${className ?? ""}`}>
      <header className="flex shrink-0 items-center gap-2 border-b bg-muted px-4 py-2.5">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 truncate text-sm font-semibold">{title}</h2>
        {count !== undefined && <span className="rounded-md bg-background px-1.5 text-xs tabular-nums text-muted-foreground">{count}</span>}
        <div className="ml-auto flex items-center gap-2">{actions}</div>
      </header>
      {children}
    </section>
  )
}
