import { compareAgentJournalPositions } from '../../../src/shared/agent-session/journal/agent-session-journal-position'
import type { AgentJournalPosition } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'

type Position = {
  epoch: string
  newest: AgentJournalPosition
  writer?: { id: string; size: number }
  following: boolean
}

export function readingPositions() {
  const seen = new Map<string, Position>()
  function leave(
    sessionId: string,
    epoch: string,
    rows: readonly NativeChatMessage[],
    following: boolean
  ) {
    let newest = { sequence: -1, index: 0 }
    let writer
    for (const row of rows) {
      if (row.journalPosition && compareAgentJournalPositions(row.journalPosition, newest) > 0) {
        newest = row.journalPosition
      }
      if (row.journalPosition && row.role !== 'user' && row.state === 'running') {
        writer = row
      }
    }
    seen.delete(sessionId)
    seen.set(sessionId, {
      epoch,
      newest,
      following,
      writer: writer ? { id: writer.id, size: JSON.stringify(writer.blocks).length } : undefined
    })
    if (seen.size > 256) {
      const oldest = seen.keys().next()
      if (!oldest.done) {
        seen.delete(oldest.value)
      }
    }
  }
  function enter(sessionId: string, epoch: string, rows: readonly NativeChatMessage[]) {
    const previous = seen.get(sessionId)
    seen.delete(sessionId)
    if (!previous || previous.epoch !== epoch) {
      return
    }
    const index = rows.findIndex(
      (row) =>
        row.journalPosition &&
        (row.role !== 'user' || row.from) &&
        (compareAgentJournalPositions(row.journalPosition, previous.newest) > 0 ||
          (row.id === previous.writer?.id &&
            JSON.stringify(row.blocks).length !== previous.writer.size))
    )
    if (index !== -1) {
      return { id: rows[index].id, index, following: previous.following }
    }
  }
  return { leave, enter, discard: (id: string) => seen.delete(id) }
}
