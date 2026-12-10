"use client"

import { CommentThread, useThread, type ThreadApi } from "@/components/common/comment-thread"
import { hvacMaintenanceService } from "@/services/hvac-maintenance.service"
import { Fold } from "./fold"

// A conversa do contrato, na sanfona do modal. O miolo é o comum a todo o BOR.
export function Comments({ contractId, open, onToggle }: { contractId: string; open: boolean; onToggle: () => void }) {
  const key = ["hvac-maintenance", contractId, "comments"]
  const api: ThreadApi = {
    list: () => hvacMaintenanceService.listComments(contractId),
    add: body => hvacMaintenanceService.addComment(contractId, body),
    update: (id, body) => hvacMaintenanceService.updateComment(contractId, id, body),
    remove: id => hvacMaintenanceService.removeComment(contractId, id),
  }
  const { data } = useThread(key, api)
  const last = data?.at(-1)
  return (
    <Fold title="Comments" count={data?.length ?? 0} open={open} onToggle={onToggle} summary={last && `${last.authorName}: ${last.body}`}>
      <CommentThread queryKey={key} api={api} />
    </Fold>
  )
}
