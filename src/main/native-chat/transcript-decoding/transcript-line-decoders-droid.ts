import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'

export function decodeDroidTranscriptLine(
  _line: string
): { recordId: string; message: NativeChatMessage } | null {
  return null
}
