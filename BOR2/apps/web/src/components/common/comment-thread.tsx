"use client"

import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeftToLine, CalendarDays, Check, Loader2, MessageSquareText, Pencil, SendHorizontal, Trash2, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { ROLE_ICON } from "@/components/features/forecast/obs-history"
import { useAuthStore } from "@/store/auth.store"

export interface ThreadComment {
  id: number
  body: string
  authorId: string
  authorName: string
  authorRole: string
  createdAt: string
}

/** Onde a conversa mora: quem lê, posta, edita e apaga. */
export interface ThreadApi {
  list: () => Promise<ThreadComment[]>
  add: (body: string) => Promise<unknown>
  update: (id: number, body: string) => Promise<unknown>
  remove: (id: number) => Promise<unknown>
}

/** Data e hora no fuso de quem lê: "10/26/2026, 4:52 PM". */
const stamp = (ts: string) =>
  new Date(ts).toLocaleString("en-US", { month: "2-digit", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" })

/** Os comentários, para quem quiser mostrar a contagem ou o último. */
export function useThread(queryKey: unknown[], api: ThreadApi) {
  return useQuery({ queryKey, queryFn: api.list })
}

// A conversa de uma coisa (contrato, tarefa, ocorrência de rotina). Quem escreve
// assina pela sessão (o servidor põe nome e cargo); a tela só manda o texto.
export function CommentThread({ queryKey, api, className = "" }: { queryKey: unknown[]; api: ThreadApi; className?: string }) {
  const qc = useQueryClient()
  const me = useAuthStore(s => s.user?.id)
  const { data, isLoading } = useThread(queryKey, api)
  const refresh = () => void qc.invalidateQueries({ queryKey })
  const [text, setText] = useState("")
  const add = useMutation({
    mutationFn: () => api.add(text.trim()),
    onSuccess: () => { setText(""); refresh() },
    onError: () => toast.error("Could not post the comment"),
  })
  const send = () => { if (text.trim() && !add.isPending) add.mutate() }

  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 rounded-lg border p-3 ${className}`}>
      <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto">
        {isLoading && <p className="text-xs text-muted-foreground">Loading…</p>}
        {data?.length === 0 && <p className="text-xs text-muted-foreground">No comments yet.</p>}
        {data?.map(c => <Comment key={c.id} c={c} api={api} mine={!!me && c.authorId === me} onChanged={refresh} />)}
      </div>

      <InputGroup className="items-start">
        <InputGroupAddon className="pt-2.5"><MessageSquareText /></InputGroupAddon>
        <InputGroupTextarea
          rows={2} value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send() }}
          placeholder="Write a comment (Ctrl+Enter to post)"
        />
        <InputGroupAddon align="inline-end" className="self-end pb-1.5">
          <InputGroupButton size="icon-xs" aria-label="Post comment" disabled={!text.trim() || add.isPending} onClick={send}>
            {add.isPending ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}

/**
 * A conversa como bloco à parte, colado na lateral do modal (o mesmo desenho do
 * painel de comentários do Forecast): cabeçalho com a seta de recolher, a lista
 * rolando (abre no fim, onde está o assunto de agora) e o campo no pé. Enter
 * envia; Shift+Enter quebra linha.
 */
export function CommentPanel({ queryKey, api, onClose }: { queryKey: unknown[]; api: ThreadApi; onClose?: () => void }) {
  const qc = useQueryClient()
  const me = useAuthStore(s => s.user?.id)
  const { data = [], isLoading } = useThread(queryKey, api)
  // Recarrega a família inteira da chave (ex.: ["team-planner"]): a tela que mostra
  // o ícone de "tem comentário" também precisa saber.
  const refresh = () => void qc.invalidateQueries({ queryKey: queryKey.slice(0, 1) })
  const [text, setText] = useState("")
  const add = useMutation({
    mutationFn: () => api.add(text.trim()),
    onSuccess: () => { setText(""); refresh() },
    onError: () => toast.error("Could not post the comment"),
  })
  const send = () => { if (text.trim() && !add.isPending) add.mutate() }
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }) }, [data.length])

  return (
    <div className="flex w-full shrink-0 flex-col border-t bg-muted/20 sm:w-[320px] sm:border-t-0 sm:border-l">
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
        <MessageSquareText className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="flex-1 text-[11px] font-bold tracking-wider text-muted-foreground uppercase">Comments</span>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close comments"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <ArrowLeftToLine className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {isLoading ? (
          <div className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
        ) : data.length === 0 ? (
          <p className="px-1 py-6 text-center text-xs text-muted-foreground">No comments yet. Write the first one below.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {data.map(c => <Comment key={c.id} c={c} api={api} mine={!!me && c.authorId === me} onChanged={refresh} />)}
            <div ref={end} />
          </div>
        )}
      </div>
      <div className="shrink-0 border-t bg-background/60 p-2">
        <div className="flex items-end gap-1.5">
          <textarea
            value={text} onChange={e => setText(e.target.value)} rows={1} placeholder="Write a comment" disabled={add.isPending}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() } }}
            className="max-h-24 min-h-8 flex-1 resize-none rounded-md border bg-background px-2.5 py-1.5 text-xs leading-relaxed outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-primary/50 disabled:opacity-60"
          />
          <button type="button" onClick={send} disabled={!text.trim() || add.isPending} aria-label="Send comment"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:pointer-events-none disabled:opacity-40">
            {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SendHorizontal className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Um comentário. Editar e apagar só aparecem para quem escreveu, e o servidor
 * confere de novo pela sessão: esconder botão não é autorização. Apagar pede
 * confirmação no lugar do botão, sem diálogo por cima do texto.
 */
function Comment({ c, api, mine, onChanged }: {
  c: ThreadComment; api: ThreadApi; mine: boolean; onChanged: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const role = ROLE_ICON[c.authorRole] ?? ROLE_ICON.user
  const save = useMutation({
    mutationFn: () => api.update(c.id, draft!.trim()),
    onSuccess: () => { setDraft(null); onChanged() },
    onError: () => toast.error("Could not edit the comment"),
  })
  const remove = useMutation({
    mutationFn: () => api.remove(c.id),
    onSuccess: onChanged,
    onError: () => toast.error("Could not delete the comment"),
  })

  return (
    <div className="group rounded-lg border bg-muted/30 px-3 py-2">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <role.Icon className={`h-3.5 w-3.5 ${role.className}`} />
        <span className="font-semibold text-foreground">{c.authorName || "Unknown"}</span>
        <CalendarDays className="ml-1.5 h-3.5 w-3.5" />
        <span className="tabular-nums">{stamp(c.createdAt)}</span>
        {mine && draft === null && (
          <span className="ml-auto flex items-center gap-0.5">
            {confirming ? (
              <>
                <span className="mr-1 text-red-600 dark:text-red-400">Delete?</span>
                <Button variant="ghost" size="icon" className="h-6 w-6 text-red-600 hover:text-red-600" aria-label="Confirm delete" disabled={remove.isPending} onClick={() => remove.mutate()}>
                  {remove.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                </Button>
                <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Keep comment" onClick={() => setConfirming(false)}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Edit comment" onClick={() => setDraft(c.body)}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-6 w-6 hover:text-red-600" aria-label="Delete comment" onClick={() => setConfirming(true)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
          </span>
        )}
      </div>

      {draft === null ? (
        <p className="mt-1 text-sm break-words whitespace-pre-wrap">{c.body}</p>
      ) : (
        <InputGroup className="mt-1.5 items-start">
          <InputGroupAddon className="pt-2.5"><Pencil /></InputGroupAddon>
          <InputGroupTextarea
            autoFocus rows={2} value={draft} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Escape") { e.stopPropagation(); setDraft(null) }
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && draft.trim()) save.mutate()
            }}
          />
          <InputGroupAddon align="inline-end" className="self-end gap-0.5 pb-1.5">
            <InputGroupButton size="icon-xs" aria-label="Cancel edit" onClick={() => setDraft(null)}><X /></InputGroupButton>
            <InputGroupButton size="icon-xs" aria-label="Save comment" disabled={!draft.trim() || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? <Loader2 className="animate-spin" /> : <Check />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      )}
    </div>
  )
}
