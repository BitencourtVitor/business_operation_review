// Superfície translúcida dos containers da página (MA-35): o fundo pontilhado do BOR aparece por trás,
// com blur para o texto manter contraste. Uma só, para sidebar, blocos e métricas não terem cada um a sua.
export const GLASS = "bg-card/55 backdrop-blur-md"
// Abas no cabeçalho do bloco: com borda e fundo próprios, senão somem no cabeçalho (MA-32).
export const HEADER_TABS = "border bg-background/70"

// Bloco com borda e cabeçalho de fundo próprio, o mesmo desenho do Progress Release.
export function Block({ icon: Icon, title, count, actions, className, children }: {
  icon: React.ElementType; title: React.ReactNode; count?: number; actions?: React.ReactNode; className?: string; children: React.ReactNode
}) {
  return (
    <section className={`flex min-h-0 flex-col overflow-hidden rounded-xl border ${GLASS} ${className ?? ""}`}>
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b bg-muted/50 px-4 py-2">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 truncate text-sm font-semibold">{title}</h2>
        {count !== undefined && <span className="rounded-md bg-background px-1.5 text-xs tabular-nums text-muted-foreground">{count}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
      </header>
      {children}
    </section>
  )
}

// Barra de filtros logo abaixo do cabeçalho: uma linha só, com quebra apenas no celular.
export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2 max-sm:flex-wrap max-sm:[&>*]:w-full">{children}</div>
}
