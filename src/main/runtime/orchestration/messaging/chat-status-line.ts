import { randomUUID } from 'node:crypto'
import type { AgentJournalPlainStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { StructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'

export type ChatStatusLineHost = Pick<
  StructuredAgentSessionHost,
  'captureAgentStartDestination' | 'appendAgentStart'
>

export function noteInChat(sessionId: string | undefined, text: string): void {
  writeInChat(sessionId, { kind: 'status', text }, 'look-around')
}

export function writeInChat(
  sessionId: string | undefined,
  body: AgentJournalPlainStatusItem,
  idPrefix: string
): void {
  const host = getStructuredAgentSessionHost()
  if (sessionId && host) {
    void writeInChatThrough(host, sessionId, body, `${idPrefix}:`)
  }
}

export async function writeInChatThrough(
  host: ChatStatusLineHost,
  sessionId: string,
  body: AgentJournalPlainStatusItem,
  messageIdPrefix: string
): Promise<void> {
  try {
    const destination = await host.captureAgentStartDestination(sessionId)
    if (destination) {
      const line = { body, messageId: `${messageIdPrefix}${randomUUID()}` }
      await host.appendAgentStart(destination, line, Date.now())
    }
  } catch (error) {
    console.warn('[orchestration] chat status line failed', error)
  }
}
