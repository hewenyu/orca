import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'

export function readHermesChatTranscript(_args: {
  dbPath: string
  sessionId: string
}): NativeChatMessage[] | null {
  return null
}

export function hasHermesSession(_args: { dbPath: string; sessionId: string }): boolean {
  return false
}
