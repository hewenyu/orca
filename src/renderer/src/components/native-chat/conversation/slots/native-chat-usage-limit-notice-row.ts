import type {
  NativeChatMessage,
  NativeChatTextBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatNoticeBlock } from '../../../../../../shared/native-chat/transcript/notices/native-chat-notice'
import { readWholeAgentSessionFailureFact } from '../../../../../../shared/agent-session/failures/agent-session-failure'

/** Returns the sole usage-limit notice block when `message` is a pure usage-limit notice row
 *  (no other blocks); null for mixed-content rows or non-usage-limit notices. */
export function nativeChatUsageLimitNoticeBlock(
  message: NativeChatMessage
): NativeChatTextBlock | null {
  if (message.role !== 'system' || message.blocks.length !== 1) {
    return null
  }
  const block = nativeChatNoticeBlock(message.blocks)
  if (
    block === undefined ||
    block !== message.blocks[0] ||
    block.orcaStop !== undefined ||
    readWholeAgentSessionFailureFact(block.failure)?.kind !== 'usageLimitReached'
  ) {
    return null
  }
  return block
}
