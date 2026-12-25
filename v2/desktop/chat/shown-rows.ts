import { nativeChatShowsCiResultLines } from '../../../src/shared/native-chat/settings/native-chat-appearance-settings'
import { withoutPullRequestEventRows } from '../../../src/shared/native-chat/transcript/notices/native-chat-pull-request-event'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'

export function shownRows(
  messages: readonly NativeChatMessage[],
  keys: readonly (string | undefined)[],
  ciResultLines: unknown
) {
  const rows = { messages, turnKeys: keys }
  const { messages: conversation, turnKeys } = nativeChatShowsCiResultLines({
    nativeChatCiResultLines: ciResultLines
  })
    ? rows
    : withoutPullRequestEventRows(rows)
  return {
    conversation,
    byId: new Map(conversation.map((row, index) => [row.id, turnKeys[index]])),
    last: turnKeys.findLast((key) => key !== undefined)
  }
}
