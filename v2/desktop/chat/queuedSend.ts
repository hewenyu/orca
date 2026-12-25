import { tr } from '../i18n/language'
import type { QueuedMessageCard } from '../../../src/shared/agent-session/view/structured-agent-session-queued-cards'
import { queuedMessageCardSendNowAction } from '../../../src/shared/agent-session/view/queued-message-send-now-action'
import { agentSessionSendBodyFingerprint } from '../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import type { Chat } from './session'
export function queuedSend(
  chat: Chat,
  cards: () => QueuedMessageCard[],
  blocked: () => boolean,
  busy: () => boolean,
  run: (job: () => Promise<unknown>) => void
) {
  const { state, stream, sessionId, menu, app } = chat
  const items = () => state().queuedMessages ?? []
  const action = (card: QueuedMessageCard) =>
    queuedMessageCardSendNowAction(card, chat.working(), menu.options()?.steering !== 'inject')
  function sendNow(card: QueuedMessageCard) {
    const { messageId } = card
    const row = items().find((item) => item.messageId === messageId)
    if (!row || busy() || blocked()) {
      return
    }
    const expected = agentSessionSendBodyFingerprint(sessionId, row.body)
    const intent = action(card)
    const turn = () => state().latestTurn?.turn
    const turnId = () => (turn()?.state === 'running' ? turn()?.turnId : undefined)
    const before = turnId()
    const owner = state().fence
    const runNow = async () => {
      const fence = stream.fence()
      const item = items().find((candidate) => candidate.messageId === messageId)
      const latest = cards().find((candidate) => candidate.messageId === messageId)
      if (
        blocked() ||
        owner !== fence ||
        !item ||
        !latest ||
        (intent === 'interrupt' && busy()) ||
        action(latest) !== intent ||
        turnId() !== before ||
        (intent === 'interrupt' && !before) ||
        agentSessionSendBodyFingerprint(sessionId, item.body) !== expected
      ) {
        throw new Error(tr('The queue or turn changed. Check the current message before sending.'))
      }
      return stream.write('agentSession.queuedMessageSend', { messageId })
    }
    if (intent === 'interrupt') {
      if (!before) {
        app.toast(tr('Wait for the active turn to start before interrupting it.'))
        return
      }
      app.open({
        kind: 'confirm',
        title: tr('Interrupt the current turn?'),
        description: tr('The agent will stop its current work to handle this message.'),
        action: tr('Interrupt and send'),
        run: runNow
      })
    } else {
      run(runNow)
    }
  }
  return { action, sendNow }
}
