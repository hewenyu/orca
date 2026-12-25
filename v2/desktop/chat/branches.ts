import { tr } from '../i18n/language'
import { fullMessage, sendRewind } from './rewind'
import { signal } from 'nsh'
import { Menu } from 'nsh/desktop'
import { structuredAgentSessionSendBody } from '../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  appendNativeChatQuote,
  formatNativeChatQuote
} from '../../../src/shared/native-chat/input/quotes/native-chat-quote-selection'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { record } from '../shell/records'
import { openChat, operationId } from './open'
import type { SessionProps } from './session'
import type { journal } from './journal'
import type { timeline } from './timeline'

export function historyActions(
  props: SessionProps,
  stream: ReturnType<typeof journal>,
  rows: ReturnType<typeof timeline>,
  working: () => boolean
) {
  const { app, agent, sessionId, group } = props
  const { drafts } = app
  const workspace = app.workspace()
  const { state } = stream
  const focus = signal(0)
  function quote(value: string) {
    if (!value.trim()) {
      return
    }
    drafts.set(
      sessionId,
      appendNativeChatQuote(drafts.get(sessionId), formatNativeChatQuote(value))
    )
    focus.update((n) => n + 1)
  }
  function available() {
    stream.fence()
    if (
      app.workspace() !== workspace ||
      drafts.rewinds()[sessionId] ||
      drafts.busy(sessionId) ||
      drafts.pending()[sessionId]
    ) {
      throw new Error(tr('Wait for pending operations and return to the original chat.'))
    }
  }
  async function fork(message: NativeChatMessage, question?: string) {
    available()
    const throughItemId = message.id
    const latest = rows.contents().conversation.find((item) => item.id === throughItemId)
    if (!latest || !rows.mayFork(latest) || latest.journalRevision !== message.journalRevision) {
      throw new Error(tr('Wait for the reply to finish and select it again.'))
    }
    const draft = drafts.get(sessionId)
    const files = drafts.files(sessionId)
    if (question !== undefined && files.length) {
      throw new Error(tr('Open a side chat before attaching files.'))
    }
    if (question && !rows.canAsk()) {
      throw new Error(tr('This host cannot send a question while creating a chat.'))
    }
    drafts.mark(sessionId, true)
    try {
      await openChat(
        app,
        agent,
        '',
        group,
        { sessionId, throughItemId },
        question
          ? {
              clientMessageId: operationId(),
              body: structuredAgentSessionSendBody(question, [], drafts.skills.get(sessionId))
            }
          : undefined
      )
      if (question !== undefined && drafts.get(sessionId) === draft) {
        drafts.set(sessionId, '')
        drafts.skills.delete(sessionId)
      }
    } finally {
      drafts.mark(sessionId, false)
    }
  }
  async function side(question?: string) {
    const message = rows.sidePoint()
    if (!message) {
      throw new Error(tr('Side chats are available after the first completed reply.'))
    }
    await fork(message, question)
  }
  function check(message: NativeChatMessage, captured: ReturnType<typeof state>) {
    available()
    if (
      state().epoch !== captured.epoch ||
      state().cursor?.sequence !== captured.cursor?.sequence ||
      state().fence !== captured.fence ||
      !rows.mayRewind(message) ||
      rows.index().get(message.id)?.revision !== message.journalRevision
    ) {
      throw new Error(tr('Conversation changed. Select the message again.'))
    }
    if (working() || state().queuedMessages?.length || drafts.dirty(sessionId)) {
      throw new Error(
        tr('Finish the current turn and clear drafts and queued messages before rewinding.')
      )
    }
  }
  async function rewind(message: NativeChatMessage) {
    const itemId = message.id
    available()
    const captured = state()
    const original = rows.index().get(itemId)
    if (!captured.epoch || !captured.cursor || !original) {
      throw new Error(tr('Wait for the conversation to finish loading.'))
    }
    const expectedEpoch = captured.epoch
    check(message, captured)
    const body = await fullMessage(app, sessionId, original)
    const checkpoint = rows.restoreFiles()
      ? await app.client.call('agentSession.rewindCheckpoint', { sessionId, itemId })
      : null
    check(message, captured)
    const restore = record(checkpoint) && checkpoint.canRestoreFiles === true
    function confirm(restoreFiles: boolean) {
      const title = tr(restoreFiles ? 'Rewind chat and restore files?' : 'Rewind conversation?')
      app.open({
        kind: 'confirm',
        title,
        description: restoreFiles
          ? tr(
              'The selected message and later messages will be removed. The workspace will return to its checkpoint, including changes made outside this chat.'
            )
          : tr(
              'The selected message will return to the composer. Later messages will be removed. Files will stay as they are.'
            ),
        action: restoreFiles ? tr('Rewind and restore files') : tr('Rewind conversation'),
        async run() {
          check(message, captured)
          if (restoreFiles && app.documents.dirty().size) {
            throw new Error(tr('Save or discard open edits before restoring files.'))
          }
          drafts.mark(sessionId, true)
          try {
            await sendRewind(app, sessionId, stream, body, {
              itemId,
              expectedEpoch,
              ...(restoreFiles ? { restoreFiles: true } : {})
            })
            focus.update((n) => n + 1)
          } finally {
            drafts.mark(sessionId, false)
          }
        }
      })
    }
    if (!restore) {
      return confirm(false)
    }
    await Menu.popup([
      { label: tr('Conversation only'), onSelect: () => confirm(false) },
      { label: tr('Conversation and files…'), onSelect: () => confirm(true) }
    ])
  }
  return { quote, focus, side, fork, rewind }
}
