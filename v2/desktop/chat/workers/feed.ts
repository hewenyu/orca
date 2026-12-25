import { tr } from '../../i18n/language'
import { approvalLists } from './approval-list'
import { cleanup, computed, signal } from 'nsh'
import {
  WorkerDockSnapshot,
  type WorkerDockEntry,
  workerDockNeedsAttention
} from '../../../../src/shared/orchestration/dock/worker-dock'
import {
  WorkerApprovalsFrame,
  type OrchestrationWorkerApprovalEntry
} from '../../../../src/shared/orchestration/orchestration-crew'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../../../src/shared/agent-session/identity/orca-session-address'
import { RuntimeRefusal, type RuntimeRpcClient } from '../../runtime'

export type Approval = OrchestrationWorkerApprovalEntry
export function approvalKey(item: Approval) {
  const { worker, approvalId } = item.approval
  return JSON.stringify([worker.dispatchId, approvalId])
}

function listen(
  client: RuntimeRpcClient,
  method: string,
  params: object,
  receive: (value: unknown) => void,
  lost: () => void
) {
  const error = signal('')
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let close: (() => Promise<void>) | undefined
  let generation = 0
  function start() {
    if (disposed) {
      return
    }
    const load = ++generation
    const valid = () => !disposed && load === generation
    function fail(reason: Error) {
      if (!valid()) {
        return
      }
      generation++
      void close?.().catch(() => {})
      close = undefined
      lost()
      error.set(reason.message)
      if (
        reason instanceof RuntimeRefusal &&
        ['forbidden', 'method_not_found', 'method_not_supported', 'unauthorized'].includes(
          reason.code ?? ''
        )
      ) {
        return
      }
      timer = setTimeout(start, 5000)
    }
    try {
      close = client.subscribe(
        method,
        params,
        (event) => {
          if (!valid()) {
            return
          }
          receive(event)
          error.set('')
        },
        fail
      )
    } catch (cause) {
      fail(cause instanceof Error ? cause : new Error(tr('Worker updates unavailable.')))
    }
  }
  cleanup(() => {
    disposed = true
    clearTimeout(timer)
    void close?.().catch(() => {})
  })
  start()
  return error
}

export function workerFeed(client: RuntimeRpcClient, sessionId: string) {
  const snapshot = signal<WorkerDockSnapshot>()
  const details = signal(new Map<string, WorkerDockEntry>())
  const approvals = signal<Approval[]>([])
  const live = signal(false)
  const current = signal(false)
  const history = signal(false)
  const expanded = signal(false)
  const party = isOrcaSessionId(sessionId) ? formatOrcaSessionAddress(sessionId) : undefined
  const ready = () => live() && !!snapshot() && !snapshot()?.unavailable && !snapshot()?.expired
  const entries = computed(() => {
    const byId = details()
    return (snapshot()?.identities ?? []).map((identity) => {
      const row = byId.get(identity.id)
      const fresh =
        row &&
        row.dispatchId === identity.dispatchId &&
        row.settlement === identity.settlement &&
        row.state === identity.state &&
        row.changedAt === identity.changedAt &&
        row.ownerActionsAvailable === identity.ownerActionsAvailable
      return { id: identity.id, row: fresh ? row : undefined }
    })
  })
  const attention = () =>
    snapshot()?.identities.filter((item) => workerDockNeedsAttention(item.state)).length ?? 0
  const { pending, receipts } = approvalLists(approvals)
  let active = true
  let losses = 0
  let staging: Approval[] | undefined
  let version = 0
  const loading = signal('')
  function publish(next: WorkerDockSnapshot, page = false) {
    const kept = new Map(details())
    const allowed = new Set(next.identities.map((item) => item.id))
    for (const key of kept.keys()) {
      if (!allowed.has(key)) {
        kept.delete(key)
      }
    }
    for (const row of next.rows) {
      kept.set(row.id, row)
    }
    details.set(kept)
    if (!page) {
      version++
      snapshot.set(next)
      live.set(true)
    }
  }
  const invalid = () => {
    throw new Error(tr('Could not verify the worker list.'))
  }
  const dockError = party
    ? listen(
        client,
        'orchestration.workerDockSubscribe',
        { party, includeRows: true, currentOnly: true },
        (event) => {
          const next = WorkerDockSnapshot.safeParse(event)
          if (!next.success || next.data.expired || next.data.unavailable) {
            return invalid()
          }
          publish(next.data)
        },
        () => {
          losses++
          live.set(false)
        }
      )
    : () => ''

  const promptError = party
    ? listen(
        client,
        'orchestration.workerApprovalsSubscribe',
        { party },
        (event) => {
          const result = WorkerApprovalsFrame.safeParse(event)
          if (!result.success) {
            return invalid()
          }
          const frame = result.data
          if (frame.type === 'begin') {
            staging = []
            current.set(false)
          } else if (frame.type === 'approval' && staging) {
            staging.push(frame.entry)
          } else if (frame.type === 'complete' && staging) {
            approvals.set(staging)
            staging = undefined
            current.set(true)
          } else {
            invalid()
          }
        },
        () => {
          losses++
          staging = undefined
          current.set(false)
        }
      )
    : () => ''
  async function load(anchor: string) {
    if (!party || !ready() || loading()) {
      return
    }
    const captured = version
    loading.set(anchor)
    try {
      const value = await client.call('orchestration.workerDockRead', {
        party,
        includeRows: true,
        currentOnly: true,
        revision: snapshot()?.revision,
        anchor,
        direction: 'around'
      })
      if (!active || !ready() || version !== captured) {
        return
      }
      const result = WorkerDockSnapshot.safeParse(value)
      if (
        !result.success ||
        result.data.expired ||
        result.data.unavailable ||
        result.data.revision !== snapshot()?.revision
      ) {
        return invalid()
      }
      publish(result.data, true)
    } finally {
      loading.set('')
    }
  }
  cleanup(() => {
    active = false
    losses++
    live.set(false)
    current.set(false)
  })
  return {
    party,
    ready,
    current,
    snapshot,
    entries,
    approvals,
    pending,
    receipts,
    history,
    expanded,
    attention,
    load,
    loading,
    dockError,
    promptError,
    losses: () => losses,
    active: () => active
  }
}
export type WorkerFeed = ReturnType<typeof workerFeed>
