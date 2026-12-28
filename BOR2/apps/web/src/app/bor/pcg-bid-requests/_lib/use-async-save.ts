"use client"

import { useCallback, useRef, useState } from "react"

export type SaveState = "idle" | "saving" | "saved"

/**
 * Per-item optimistic save. The value lands immediately and that item alone
 * shows a pending state until the API answers. "Saved" only shows when the
 * write was accepted; a failed write goes back to idle (the store has already
 * warned and reloaded). A second save on the same item supersedes the first.
 */
export function useAsyncSave() {
  const [states, setStates] = useState<Record<string, SaveState>>({})
  const seqs = useRef<Record<string, number>>({})

  const save = useCallback((key: string, apply: () => void | Promise<boolean>) => {
    const seq = (seqs.current[key] = (seqs.current[key] ?? 0) + 1)
    setStates(s => ({ ...s, [key]: "saving" }))
    void Promise.resolve(apply()).then(ok => {
      if (seqs.current[key] !== seq) return
      setStates(s => ({ ...s, [key]: ok === false ? "idle" : "saved" }))
    })
  }, [])

  const stateOf = useCallback((key: string): SaveState => states[key] ?? "idle", [states])
  const isSaving = useCallback((key: string) => (states[key] ?? "idle") === "saving", [states])

  return { save, stateOf, isSaving }
}
