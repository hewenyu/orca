import { tr } from '../i18n/language'
import { effect, signal, untracked } from 'nsh'
import type {
  AgentSessionMutationResult,
  AgentSessionSendResult
} from '../../../src/shared/agent-session/agent-session-wire'
import { isAgentSessionWireRefusalCode } from '../../../src/shared/agent-session/failures/agent-session-wire-refusals'
import { structuredAgentSessionSendEvidence } from '../../../src/shared/agent-session/requests/structured-agent-session-send-evidence'
import { structuredAgentSessionSettledSends } from '../../../src/shared/agent-session/requests/structured-agent-session-send-settlement'
import type { StructuredAgentSessionSendMutation } from '../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import { record } from '../shell/records'
import type { Desktop } from '../shell/desktop'
import type { Attachment } from './attachments'
import type { journal } from './journal'

export type Delivery = {
  request: StructuredAgentSessionSendMutation
  message: string
  images: Attachment[]
}

function isReceipt(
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

export function delivery(app: Desktop, sessionId: string, stream: ReturnType<typeof journal>) {
  const { drafts } = app
  const sent = signal(0)
  const current = () => drafts.pending()[sessionId]
  function finish(entry: Delivery, clear: boolean) {
    if (entry !== current()) {
      return
    }
    drafts.pending.update((all) => ({ ...all, [sessionId]: undefined }))
    drafts.mark(sessionId, false)
    if (!clear) {
      return
    }
    sent.update((n) => n + 1)
    if (drafts.get(sessionId) === entry.message) {
      drafts.set(sessionId, '')
      drafts.skills.delete(sessionId)
    }
    if (drafts.files(sessionId) === entry.images) {
      drafts.setFiles(sessionId, [])
    }
  }
  effect(() => {
    const entry = current()
    if (!entry) {
      return
    }
    const state = stream.state()
    const { cards, recorded } = structuredAgentSessionSettledSends(
      state.submissions,
      state.queuedMessages?.map((item) => item.messageId) ?? []
    )
    const id = entry.request.envelope.clientOperationId
    if (cards.has(id) || recorded.has(id)) {
      untracked(() => finish(entry, true))
    }
  })
  let checked: Delivery | undefined
  let fence: number | null
  effect(() => {
    const entry = current()
    const state = stream.state()
    if (state.status !== 'ready' || !entry) {
      checked = undefined
    }
    if (
      !entry ||
      drafts.sending().has(sessionId) ||
      state.status !== 'ready' ||
      state.fence === null
    ) {
      return
    }
    const clientMessageId = entry.request.envelope.clientOperationId
    if (checked === entry && fence === state.fence) {
      return
    }
    checked = entry
    fence = state.fence
    void app.client
      .call('agentSession.sendRecorded', { sessionId, clientMessageId })
      .then((result) => {
        if (record(result) && result.recorded === true) {
          finish(entry, true)
        }
      })
      .catch(() => {})
  })
  async function transmit(entry: Delivery, retry = false) {
    if (drafts.sending().has(sessionId) || (current() && current() !== entry)) {
      return
    }
    drafts.mark(sessionId, true)
    drafts.pending.update((all) => ({ ...all, [sessionId]: entry }))
    try {
      let result: unknown
      try {
        result = await app.client.call('agentSession.send', entry.request, 90000)
      } catch (error) {
        if (entry === current()) {
          throw error
        }
        return
      }
      if (entry !== current()) {
        return
      }
      if (!isReceipt(result, entry.request.envelope.clientOperationId)) {
        return
      }
      const evidence = structuredAgentSessionSendEvidence({ kind: 'result', result })
      if (evidence.kind === 'recorded') {
        finish(entry, true)
      }
      if (evidence.kind === 'not-recorded' && !result.ok) {
        // A later refusal cannot disprove an earlier request with no receipt.
        if (!retry) {
          finish(entry, false)
        }
        throw new Error(result.refusal.message)
      }
    } finally {
      if (entry === current()) {
        drafts.mark(sessionId, false)
      }
    }
  }
  const uncertain = () => !!current() && !drafts.sending().has(sessionId)
  function retry() {
    const entry = current()
    if (!entry || !uncertain()) {
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Retry the original message?'),
      description: tr(
        'Review the timeline and queue first. The host will receive the original draft with the same operation ID. New edits stay in the composer.'
      ),
      action: tr('Retry original'),
      danger: false,
      run: async () => {
        if (current() !== entry || !uncertain()) {
          return
        }
        if (stream.fence() !== entry.request.envelope.expectedRuntimeFence) {
          throw new Error(
            tr('The session owner changed. Check the timeline before discarding this draft.')
          )
        }
        if (current() === entry) {
          await transmit(entry, true)
        }
      }
    })
  }
  function discard() {
    const entry = current()
    if (!entry || !uncertain()) {
      return
    }
    app.open({
      kind: 'confirm',
      title: tr('Discard this local copy?'),
      description: tr(
        'This cannot cancel a message already accepted by the host. Check the timeline and queue first.'
      ),
      action: tr('Discard copy'),
      run: async () => {
        if (current() === entry && uncertain()) {
          finish(entry, true)
        }
      }
    })
  }
  return { sent, transmit, uncertain, retry, discard }
}
