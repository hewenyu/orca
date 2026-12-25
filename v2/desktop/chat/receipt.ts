import type {
  AgentSessionMutationResult,
  AgentSessionSendResult
} from '../../../src/shared/agent-session/agent-session-wire'
import { isAgentSessionWireRefusalCode } from '../../../src/shared/agent-session/failures/agent-session-wire-refusals'
import { createStructuredAgentSessionOperationId } from '../../../src/shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { record } from '../shell/records'
import { tr } from '../i18n/language'
export function operationId() {
  return createStructuredAgentSessionOperationId(() => crypto.randomUUID())
}
export function accepted(result: unknown) {
  if (!record(result) || result.ok !== true) {
    const refusal = record(result) && record(result.refusal) ? result.refusal : result
    throw new Error(
      record(refusal)
        ? String(
            refusal.message ??
              refusal.reason ??
              refusal.code ??
              tr('The agent declined this operation.')
          )
        : tr('No agent response.')
    )
  }
  return result
}
export function isReceipt(
  reply: unknown,
  id: string
): reply is AgentSessionMutationResult<AgentSessionSendResult> {
  if (!record(reply)) {
    return false
  }
  if (reply.ok === false) {
    return (
      record(reply.refusal) &&
      isAgentSessionWireRefusalCode(reply.refusal.code) &&
      typeof reply.refusal.message === 'string'
    )
  }
  const value = reply.value
  if (reply.ok !== true || !record(value) || value.clientMessageId !== id) {
    return false
  }
  if (record(value.submission)) {
    return (
      value.submission.clientMessageId === id && typeof value.submission.dispatchState === 'string'
    )
  }
  return (
    record(value.queued) && value.queued.messageId === id && typeof value.queued.state === 'string'
  )
}
