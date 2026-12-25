import { computed, effect, signal } from 'nsh'
import { workerApprovalLapsesAt } from '../../../../src/shared/orchestration/approvals/worker-approval-time-left'
import type { Approval } from './feed'

export function terminalOnly(entry: Approval) {
  return entry.approval.outcome?.by === 'terminal-only'
}
function pinned(entry: Approval) {
  return entry.approval.state === 'open' || terminalOnly(entry)
}
export function approvalLists(approvals: () => Approval[]) {
  const time = signal(Date.now())
  const pending = computed(() =>
    approvals().filter((entry) => pinned(entry) && workerApprovalLapsesAt(entry.approval) > time())
  )
  const receipts = computed(() => approvals().filter((entry) => !pinned(entry)))
  effect(() => {
    let next = Number.POSITIVE_INFINITY
    for (const { approval } of pending()) {
      next = Math.min(next, workerApprovalLapsesAt(approval))
    }
    if (!Number.isFinite(next)) {
      return
    }
    const timer = setTimeout(
      () => time.set(Date.now()),
      Math.max(1, Math.min(2147483647, next - Date.now()))
    )
    return () => clearTimeout(timer)
  })
  return { pending, receipts }
}
