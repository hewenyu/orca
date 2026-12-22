// @vitest-environment happy-dom
import { cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { agentSessionFailureWords } from '../../../../../../shared/agent-session/failures/agent-session-failure-words'
import type {
  AgentJournalRenderItem,
  AgentJournalStatusItem
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { structuredAgentSessionStatusBlock } from '../../../../../../shared/agent-session/view/structured-agent-session-status-block'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatSlotCopyText } from '../../messages/actions/native-chat-message-copy-text'
import { NativeChatNoticeRow } from '../../messages/notices/NativeChatNoticeRow'
import { useNativeChatTranscriptSlots } from './use-native-chat-transcript-slots'
import { nativeChatUsageLimitNoticeBlock } from './native-chat-usage-limit-notice-row'

afterEach(cleanup)

let sequence = 0
const item = (
  itemId: string,
  body: AgentJournalRenderItem['body'],
  turnItemId?: string
): AgentJournalRenderItem => {
  const entry: AgentJournalRenderItem = {
    itemId,
    revision: 1,
    sequence: (sequence += 1),
    observedAt: sequence,
    body
  }
  if (turnItemId) {
    entry.turnScope = { kind: 'turn', turnItemId }
  }
  return entry
}
const QUOTA_SENTENCE = 'Claude hit its usage limit.'
const QUOTA_DETAIL = 'Weekly limit reached for this account.'
const QUOTA_STATUS: AgentJournalStatusItem = {
  kind: 'status',
  tone: 'warning',
  ...agentSessionFailureWords(
    {
      kind: 'usageLimitReached',
      usageLimit: { resetsAt: 1_800_000_000_000 },
      detail: { text: QUOTA_DETAIL, audience: 'person' }
    },
    { surface: 'row', agentName: 'Claude' }
  )
}
const quotaRow = (turnItemId: string): AgentJournalRenderItem =>
  item(`${turnItemId}-quota`, QUOTA_STATUS, turnItemId)

function transcript(
  items: readonly AgentJournalRenderItem[]
): { id: string; shown: string; copied: string | null }[] {
  const messages = items.flatMap((entry): NativeChatMessage[] =>
    entry.body.kind === 'status'
      ? [
          {
            id: entry.itemId,
            role: 'system',
            source: 'transcript',
            timestamp: entry.observedAt,
            blocks: [structuredAgentSessionStatusBlock(entry.body, entry.turnScope, entry.itemId)]
          }
        ]
      : []
  )
  const { result } = renderHook(() =>
    useNativeChatTranscriptSlots({
      messages,
      turnKeys: messages.map(() => undefined),
      liveTurnKey: undefined,
      receipts: new Map(),
      turnStatuses: { active: null, completedByTurn: {} },
      turnDiffs: new Map(),
      expandedTurnKeys: new Set(),
      isWorking: false,
      lifecycleWorking: false,
      line: { tailRow: null, thinking: false }
    })
  )
  const { slots } = result.current
  const rows = slots.flatMap((slot) => {
    const block =
      slot.kind === 'message' && slot.drawsMessage
        ? nativeChatUsageLimitNoticeBlock(slot.message)
        : null
    if (slot.kind !== 'message' || block === null) {
      return []
    }
    const { container } = render(<NativeChatNoticeRow block={block} messageId={slot.message.id} />)
    const marked = container.querySelector(`[data-native-chat-message-id="${slot.message.id}"]`)
    return [
      {
        id: slot.message.id,
        shown: marked?.textContent ?? '',
        copied: nativeChatSlotCopyText(slots, slot.message.id)
      }
    ]
  })
  return rows
}

const shown = (id: string) => ({
  id,
  shown: expect.stringContaining(QUOTA_SENTENCE),
  copied: `${QUOTA_SENTENCE}\n\n${QUOTA_DETAIL}`
})

describe('host failure messages', () => {
  it('keeps the original CLI errors in the transcript and in copied text without account actions', () => {
    const errors = [quotaRow('turn-1'), quotaRow('turn-2')]
    expect(transcript(errors)).toEqual([shown('turn-1-quota'), shown('turn-2-quota')])
  })
})
