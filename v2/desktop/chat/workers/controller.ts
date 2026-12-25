import { tr } from '../../i18n/language'
import { computed, effect, signal, untracked } from 'nsh'
import {
  workerDockClearable,
  WorkerDockResult,
  type WorkerDockEntry
} from '../../../../src/shared/orchestration/dock/worker-dock'
import {
  workerApprovalOfferedDecisions,
  type WorkerApprovalAnswerDecision
} from '../../../../src/shared/orchestration/approvals/worker-approval-payload'
import type { SessionProps } from '../session'
import { record } from '../../shell/records'
import { approvalKey, workerFeed, type Approval } from './feed'
import { terminalOnly } from './approval-list'
import { checkStop } from './stop'
import { openParty } from './navigate'

export function canStop(row: WorkerDockEntry) {
  return (
    row.ownerActionsAvailable &&
    row.stoppable &&
    !row.settlement &&
    !['saving', 'stopping', 'failed'].includes(row.state)
  )
}
export function canAnswer(item: Approval, now = Date.now()) {
  const { approval } = item
  return (
    !terminalOnly(item) &&
    approval.state === 'open' &&
    (!approval.expiresAt || Date.parse(approval.expiresAt) > now)
  )
}
export function controller({ app, sessionId }: SessionProps, available: () => boolean) {
  const { client } = app
  const operations = app.drafts.workers
  const feed = workerFeed(client, sessionId)
  const { party } = feed
  const workspace = app.workspace()
  const selected = signal('')
  const folded = signal('')
  const result = signal<WorkerDockResult>()
  const loading = signal(false)
  const prefix = `${sessionId}:`
  const answerId = (entry: Approval) => `${prefix}ask:${approvalKey(entry)}`
  const rowId = (row: WorkerDockEntry) =>
    `${prefix}worker:${JSON.stringify([row.dispatchId, row.settlement])}`
  const busy = (row: WorkerDockEntry) => operations.blocked(rowId(row))
  const submitting = (entry: Approval) => operations.blocked(answerId(entry))
  const check = () => {
    if (!feed.active() || !party || app.workspace() !== workspace || !available()) {
      throw new Error(tr('Return to the active conversation before continuing.'))
    }
  }
  const current = (pressed: WorkerDockEntry) => {
    check()
    const row = feed.entries().find((item) => item.id === pressed.id)?.row
    if (
      !feed.ready() ||
      !row ||
      row.dispatchId !== pressed.dispatchId ||
      row.settlement !== pressed.settlement
    ) {
      throw new Error(tr('This worker changed. Review the latest list.'))
    }
    return row
  }
  effect(() => {
    if (!feed.ready() || !feed.current()) {
      return
    }
    const keys = new Set(feed.pending().map(answerId))
    for (const item of feed.snapshot()?.identities ?? []) {
      keys.add(`${prefix}worker:${JSON.stringify([item.dispatchId, item.settlement])}`)
    }
    untracked(() => operations.prune(prefix, keys))
  })
  async function answer(entry: Approval, decision: WorkerApprovalAnswerDecision) {
    check()
    const id = answerId(entry)
    const match = feed.pending().find((item) => answerId(item) === id)
    if (
      !feed.current() ||
      !match ||
      !canAnswer(match) ||
      JSON.stringify(entry.approval) !== JSON.stringify(match.approval) ||
      !workerApprovalOfferedDecisions(match.approval).includes(decision)
    ) {
      throw new Error(tr('Review the current permission request. This one is no longer available.'))
    }
    const { approvalId: prompt, worker } = match.approval
    const dispatch = worker.dispatchId
    await operations.write(
      client,
      id,
      'orchestration.approvalAnswer',
      {
        dispatch,
        prompt,
        decision,
        ...(decision === 'deny' ? { reason: 'Denied by the owner.' } : {})
      },
      (value) =>
        record(value) &&
        value.approvalId === prompt &&
        value.dispatchId === dispatch &&
        value.decision === decision
    )
  }
  function stop(pressed: WorkerDockEntry) {
    const loss = feed.losses()
    app.open({
      kind: 'confirm',
      title: tr('Stop this worker?'),
      description: tr(
        'Stop {{name}} and its running helpers on this computer? Any changes already made to files will remain.',
        { name: pressed.name }
      ),
      action: tr('Stop worker'),
      async run() {
        const row = current(pressed)
        if (!canStop(row) || loss !== feed.losses()) {
          throw new Error(tr('This worker can no longer be stopped. Check the list again.'))
        }
        const dispatch = row.dispatchId
        await operations.write(
          client,
          rowId(row),
          'orchestration.workerDockStop',
          { party, dispatch },
          (value) => checkStop(value, dispatch, app.toast)
        )
      }
    })
  }
  async function acknowledge(pressed: WorkerDockEntry) {
    const row = current(pressed)
    if (!workerDockClearable(row)) {
      throw new Error(tr('This worker has no new failure to clear.'))
    }
    await operations.write(
      client,
      rowId(row),
      'orchestration.workerDockAcknowledge',
      {
        party,
        settlements: [{ dispatchId: row.dispatchId, settlement: row.settlement }],
        acknowledged: true
      },
      (value) => record(value) && value.acknowledged === true
    )
  }
  let load = 0
  async function details(pressed: WorkerDockEntry) {
    const row = current(pressed)
    const approval = feed
      .pending()
      .find((item) => item.approval.worker.dispatchId === row.dispatchId)
    if (approval) {
      selected.set(approvalKey(approval))
      folded.set('')
      feed.history.set(false)
      close()
      return
    }
    if (!row.settlement) {
      close()
      return openParty(app, `dispatch:${row.dispatchId}`, row.agent ?? undefined)
    }
    if (row.kind !== 'worker') {
      result.set({
        id: row.id,
        dispatchId: row.dispatchId,
        name: row.name,
        title: row.title,
        outcome: 'failed',
        body: row.reason || tr('No additional details.'),
        report: false,
        at: row.changedAt,
        settlement: row.settlement,
        acknowledged: false,
        ownerActionsAvailable: row.ownerActionsAvailable
      })
      return
    }
    const request = ++load
    loading.set(true)
    try {
      const reply = await client.call('orchestration.workerDockResult', {
        party,
        dispatch: row.dispatchId
      })
      if (!feed.active() || request !== load) {
        return
      }
      current(row)
      const parsed = WorkerDockResult.safeParse(reply)
      if (
        !parsed.success ||
        parsed.data.dispatchId !== row.dispatchId ||
        parsed.data.settlement !== row.settlement
      ) {
        throw new Error(tr('Result unavailable. Review the current worker.'))
      }
      result.set(parsed.data)
    } finally {
      if (request === load) {
        loading.set(false)
      }
    }
  }
  function back() {
    load++
    result.set(undefined)
    loading.set(false)
  }
  function close() {
    back()
    feed.expanded.set(false)
  }
  const shown = computed(
    () => feed.pending().find((item) => approvalKey(item) === selected()) ?? feed.pending()[0]
  )
  return {
    feed,
    busy,
    submitting,
    selected,
    folded,
    shown,
    back,
    answer,
    stop,
    acknowledge,
    details,
    loading,
    result,
    close,
    available
  }
}
export type Controller = ReturnType<typeof controller>
