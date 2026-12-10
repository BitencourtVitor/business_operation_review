import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"

// O vazio do Team Planner: ícone, o que está faltando e, quando há, o próximo
// passo. `compact` é para dentro de bloco (tabela, painel), sem o quadro.
export function EmptyView({ icon: Icon, title, text, action, compact = false }: {
  icon: React.ElementType; title: string; text?: string; action?: React.ReactNode; compact?: boolean
}) {
  return (
    <Empty className={compact ? "gap-2 p-4" : "border bg-card"}>
      <EmptyHeader>
        <EmptyMedia variant="icon"><Icon /></EmptyMedia>
        <EmptyTitle className={compact ? "text-sm" : ""}>{title}</EmptyTitle>
        {text && <EmptyDescription className="text-xs">{text}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  )
}
