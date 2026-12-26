import { tr } from '../i18n/language'
import {
  SkillRefLimitError,
  structuredAgentSessionSendBody
} from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  MAX_BLOCKS,
  MAX_PROMPT_BYTES,
  structuredAgentSessionBlocksTooLarge
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { measureUtf8ByteLength } from '../../shared/text/utf8-byte-limits'

export function messageSizeNotice() {
  return tr('This message exceeds 256 KiB. Shorten it or split it into smaller messages.')
}

export function oversizedDraft(text: string) {
  if (text.length < MAX_PROMPT_BYTES / 8 || /^\/(?:compact|side|btw)(?:\s|$)/u.test(text)) {
    return false
  }
  return structuredAgentSessionBlocksTooLarge([{ type: 'text', text: text.trimEnd() }])
}

export function checkInstructions(text: string) {
  if (measureUtf8ByteLength(text, { stopAfterBytes: MAX_PROMPT_BYTES }).exceededLimit) {
    throw new Error(messageSizeNotice())
  }
}

export function checkBlocks(blocks: readonly unknown[]) {
  if (blocks.length > MAX_BLOCKS) {
    throw new Error(tr('A message can contain up to 64 text or image blocks.'))
  }
  if (structuredAgentSessionBlocksTooLarge(blocks)) {
    throw new Error(messageSizeNotice())
  }
}

export function checkedMessage(...args: Parameters<typeof structuredAgentSessionSendBody>) {
  try {
    const body = structuredAgentSessionSendBody(...args)
    checkBlocks(body.blocks)
    return body
  } catch (error) {
    if (error instanceof SkillRefLimitError) {
      throw new Error(tr('Choose up to 16 skills per message.'))
    }
    throw error
  }
}
