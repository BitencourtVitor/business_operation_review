import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

/** Toda escrita do Team Planner recarrega o quadro; o erro vira aviso. */
export function useTeamMutation<A>(fn: (a: A) => Promise<unknown>, onDone?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["team-planner"] }); onDone?.() },
    onError: (e: Error) => toast.error(e.message === "forbidden" ? "You can't change this one" : `Could not save: ${e.message}`),
  })
}
