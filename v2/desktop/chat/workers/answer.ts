import { tr } from '../../i18n/language'
import { record } from '../../shell/records'
import type { RuntimeRpcClient } from '../../runtime'
import {
  workerApprovalOfferedDecisions,
  type WorkerApprovalAnswerDecision
} from '../../../../src/shared/orchestration/approvals/worker-approval-payload'
import { terminalOnly } from './approval-list'
import type { Approval, WorkerFeed } from './feed'
import type { workerOperations } from './operations'
export function canAnswer(item: Approval, now = Date.now()) {
  const { approval } = item
  return (
    !terminalOnly(item) &&
    approval.state === 'open' &&
    (!approval.expiresAt || Date.parse(approval.expiresAt) > now)
  )
}
export async function answerWorker(
  client: RuntimeRpcClient,
  feed: WorkerFeed,
  operations: ReturnType<typeof workerOperations>,
  answerId: (entry: Approval) => string,
  entry: Approval,
  decision: WorkerApprovalAnswerDecision
) {
  const id = answerId(entry)
  const match = feed.pending().find((item) => answerId(item) === id)
  if (
    !feed.active() ||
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
