import { tr } from '../i18n/language'
import { cleanup, computed, effect, untracked, signal } from 'nsh'
import { isHold } from './wire'
import {
  projectQueuedMessageCards,
  queuedMessageCardLine,
  type QueuedMessageCard
} from '../../shared/agent-session/view/structured-agent-session-queued-cards'
import { queuedSend } from './queuedSend'
import {
  queueBatchOffer,
  queueBatchLive,
  QUEUE_BATCH_METHOD
} from '../../shared/agent-session/view/structured-agent-session-queue-batch'
import { agentSessionSendBodyFingerprint } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  startQueuedEditLease,
  type QueuedEditLease
} from '../../shared/native-chat/input/queued-messages/queued-message-edit-lease'
import { checkBlocks, messageSizeNotice } from './messageLimits'
import {
  queuedMessageEditableText,
  queuedMessageWithEdit
} from '../../shared/native-chat/input/queued-messages/queued-message-edit'
import { record } from '../shell/catalog'
import type { Chat } from './session'
import { operationId } from './open'
export function followUps(chat: Chat) {
  const { state, app, sessionId, stream } = chat
  const items = () => state().queuedMessages ?? []
  const paused = () => Boolean(state().queuePause)
  const cards = computed(() =>
    projectQueuedMessageCards(items(), state().submissions, {
      queuePaused: paused(),
      agentWorking: chat.working(),
      chatAgent: chat.agent,
      nextWhileMonitoring: state().nextQueuedMessageId
    })
  )
  const busy = signal(false)
  const editing = signal<{ id: string; expected: string }>()
  const draft = signal('')
  const changed = signal(false)
  const blocked = () => busy() || !chat.ready() || !!editing()
  let lease: QueuedEditLease | undefined
  let alive = true
  const edits = app.drafts.queueEdits
  function change(text: string) {
    draft.set(text)
    const value = editing()
    if (value) {
      edits.update((all) => ({ ...all, [sessionId]: { ...value, text } }))
    }
  }
  function end() {
    if (alive && editing()) {
      edits.update((all) => ({ ...all, [sessionId]: undefined }))
    }
    lease?.end()
    lease = undefined
    editing.set(undefined)
    changed.set(false)
  }
  cleanup(() => {
    alive = false
    lease?.end()
    lease = undefined
  })
  function run(job: () => Promise<unknown>) {
    if (!alive || busy()) {
      return
    }
    busy.set(true)
    app.run(job().finally(() => busy.set(false)))
  }
  async function edit(messageId: string) {
    const row = items().find((item) => item.messageId === messageId)
    if (!row || lease) {
      return
    }
    const initial = queuedMessageEditableText(row.body)
    if (initial === null) {
      throw new Error(tr('This queued message cannot be edited.'))
    }
    const expected = agentSessionSendBodyFingerprint(sessionId, row.body)
    const lock = startQueuedEditLease({
      sessionId,
      messageId,
      editId: operationId(),
      expectedBodyFingerprint: expected,
      request: async (params) => {
        const result = await app.client.call('agentSession.queuedMessageEditHold', params)
        if (!isHold(result)) {
          throw new Error(tr('Invalid queue edit lease.'))
        }
        return result
      },
      onLost: (loss) => {
        if (alive && loss.lease === lease) {
          changed.set(true)
        }
      }
    })
    lease = lock
    try {
      const held = await lock.acquired
      if (!alive || lease !== lock) {
        return
      }
      if (held.status !== 'held' || held.fingerprint !== expected) {
        throw new Error(tr('The queue changed. Check the message again.'))
      }
      const copy = edits()[sessionId]
      draft.set(copy && copy.id === messageId && copy.expected === expected ? copy.text : initial)
      editing.set({ id: messageId, expected })
    } catch (error) {
      if (lease === lock) {
        end()
      }
      throw error
    }
  }
  let restore = true
  effect(() => {
    if (!restore || !chat.ready()) {
      return
    }
    restore = false
    untracked(() => {
      const copy = edits()[sessionId]
      if (!copy) {
        return
      }
      const row = items().find((item) => item.messageId === copy.id)
      // Never publish an edit against a replacement or a message that has already gone out.
      const stale = () => {
        editing.set({ id: copy.id, expected: copy.expected })
        draft.set(copy.text)
        changed.set(true)
      }
      if (!row || agentSessionSendBodyFingerprint(sessionId, row.body) !== copy.expected) {
        stale()
      } else {
        run(() =>
          edit(copy.id).catch((error) => {
            if (alive) {
              stale()
            }
            throw error
          })
        )
      }
    })
  })
  async function save() {
    const value = editing()
    const held = lease
    const copy = edits()[sessionId]
    if (!alive || !held || !value || changed()) {
      return
    }
    const row = items().find((item) => item.messageId === value.id)
    if (row) {
      const edit = queuedMessageWithEdit(row.body, { text: draft() })
      if (edit.ok) {
        checkBlocks(edit.body.blocks)
      } else if (edit.reason === 'too-large') {
        throw new Error(messageSizeNotice())
      }
    }
    const result = await stream.write('agentSession.queuedMessageUpdate', {
      messageId: value.id,
      expectedBodyFingerprint: value.expected,
      text: draft()
    })
    if (!alive || held !== lease || value !== editing() || copy !== edits()[sessionId]) {
      return
    }
    if (!record(result.value) || !['updated', 'unchanged'].includes(String(result.value.status))) {
      changed.set(true)
      throw new Error(tr('The message changed while you were editing.'))
    }
    end()
  }
  async function move(id: string, step: 1 | -1) {
    const current = cards()
    const index = current.findIndex((row) => row.messageId === id)
    if (index === -1) {
      return
    }
    const neighbor = current[index + step]?.messageId
    if (!neighbor) {
      return
    }
    const result = await stream.write('agentSession.queuedMessageMove', {
      messageId: id,
      ...(step === 1 ? { afterMessageId: neighbor } : { beforeMessageId: neighbor })
    })
    if (!record(result.value) || !['moved', 'unchanged'].includes(String(result.value.status))) {
      throw new Error(tr('The queue changed. Try moving again.'))
    }
  }
  function remove(card: QueuedMessageCard) {
    const id = card.messageId
    const before = items().find((row) => row.messageId === id)
    if (!before) {
      return
    }
    const expected = agentSessionSendBodyFingerprint(sessionId, before.body)
    app.open({
      kind: 'confirm',
      title: tr('Delete queued message?'),
      description: queuedMessageCardLine(card),
      action: tr('Delete'),
      run: async () => {
        const row = items().find((item) => item.messageId === id)
        if (
          !alive ||
          !row ||
          blocked() ||
          agentSessionSendBodyFingerprint(sessionId, row.body) !== expected
        ) {
          throw new Error(tr('The queued message changed. Check it before deleting.'))
        }
        const result = await stream.write('agentSession.queuedMessageDelete', { messageId: id })
        if (!record(result.value) || !result.value.deleted) {
          throw new Error(tr('This message is no longer queued.'))
        }
      }
    })
  }
  const { action, sendNow } = queuedSend(
    chat,
    cards,
    () => !alive || !chat.ready() || !!editing(),
    busy,
    run
  )
  const batchOffer = computed(() => {
    const turn = state().latestTurn?.turn
    const live = queueBatchLive(
      true,
      turn?.state === 'running' ? turn.turnId : undefined,
      !!state().nextQueuedMessageId
    )
    return queueBatchOffer(
      items(),
      cards(),
      chat.working() && !live
        ? 'working'
        : items().length !== cards().length
          ? 'incomplete'
          : undefined,
      live
    )
  })
  const sendAll = () => {
    const batch = batchOffer().buildBatch?.()
    if (batch) {
      run(() => stream.write(QUEUE_BATCH_METHOD, { batch }))
    }
  }
  const resume = () => run(() => stream.write('agentSession.queuedMessagesResume'))
  return {
    cards,
    paused,
    blocked,
    run,
    editing,
    draft,
    change,
    changed,
    busy,
    edit,
    end,
    save,
    move,
    remove,
    action,
    sendNow,
    batchOffer,
    sendAll,
    resume
  }
}
